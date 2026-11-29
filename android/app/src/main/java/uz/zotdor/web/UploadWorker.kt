package uz.zotdor.web

import android.content.Context
import android.content.pm.ServiceInfo
import android.os.Build
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/**
 * Sends the sell wizard's files in the background (UploadStore) and keeps going after the app is
 * closed (docs/ARCHITECTURE.md D-14). It opens the capture session itself right before sending,
 * so the camera never waited for one. A requested "Eʼlon qilish" is passed on to the server
 * (POST /submit-request), which submits once every file has arrived and been processed.
 *
 * Requests carry the WebView's cookies and the site's CSRF token, exactly like the page would.
 * Network or server trouble: Result.retry() (WorkManager backs off). A 4xx answer is final: the
 * file is marked failed with the server's Uzbek message and the page offers retry or delete.
 */
class UploadWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    private sealed interface Outcome {
        data class Ok(val body: JSONObject) : Outcome
        data class Final(val code: String, val message: String, val status: Int) : Outcome
        data object Retry : Outcome
    }

    /** Capture session per auction for this run (the server keeps them 20 minutes). */
    private val sessions = mutableMapOf<String, String>()

    // What the progress notification shows (docs/ANDROID.md, "Fonda yuklash").
    private var done = 0
    private var total = 0
    private var current: UploadStore.Item? = null
    private var lastShown = 0L

    override suspend fun getForegroundInfo(): ForegroundInfo = foregroundInfo(progressNotification(0, 0))

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val context = applicationContext
        UploadStore.resetInterrupted(context)
        total = UploadStore.all(context).count { it.state == UploadStore.QUEUED }
        try {
            setForeground(foregroundInfo(progressNotification(0, 0)))
        } catch (_: Exception) {
            // Not allowed from the background on newer Android: the same notification is still
            // posted below (showProgress), the work just is not a foreground service.
        }
        showProgress(0, 0, force = true)

        // "Eʼlon qilish" first: it is tiny, and the server then waits for the files by itself.
        var again = false
        for (request in UploadStore.submits(context)) {
            if (!sendSubmitRequest(request)) again = true
        }

        var failed = 0
        while (true) {
            val item = UploadStore.next(context) ?: break
            current = item
            total = maxOf(total, done + UploadStore.all(context).count { it.state == UploadStore.QUEUED })
            UploadStore.setState(context, item.id, UploadStore.UPLOADING)
            UploadEvents.changed(item.auctionId)
            showProgress(0, UploadStore.data(context, item.id).length(), force = true)
            when (val outcome = upload(item)) {
                is Outcome.Ok -> {
                    done += 1
                    UploadStore.remove(context, item.id)
                    UploadEvents.uploaded(item.auctionId, item.id, outcome.body.optString("id"))
                }
                is Outcome.Final -> {
                    done += 1
                    failed += 1
                    UploadStore.setState(context, item.id, UploadStore.FAILED, outcome.message)
                    UploadEvents.changed(item.auctionId)
                }
                Outcome.Retry -> {
                    UploadStore.setState(context, item.id, UploadStore.QUEUED)
                    UploadEvents.changed(item.auctionId)
                    showWaiting()
                    return@withContext Result.retry()
                }
            }
        }
        current = null
        showFinished(failed)
        if (again) Result.retry() else Result.success()
    }

    // --- files ------------------------------------------------------------------------------------

    private fun upload(item: UploadStore.Item): Outcome {
        val first = uploadOnce(item)
        // A session can run out between files: open a new one and try once more.
        if (first is Outcome.Final && first.code == "capture_session_expired") {
            sessions.remove(item.auctionId)
            return uploadOnce(item)
        }
        // The draft is created by the page in the background; until then the server says 404.
        if (first is Outcome.Final && first.status == 404 && !tooOld(item.json.optLong("createdAt"))) {
            return Outcome.Retry
        }
        return first
    }

    private fun tooOld(since: Long) = System.currentTimeMillis() - since > 3L * 24 * 60 * 60_000

    private fun session(item: UploadStore.Item): Outcome {
        sessions[item.auctionId]?.let { return Outcome.Ok(JSONObject().put("id", it)) }
        val json = item.json
        val body = JSONObject().put("auction_id", item.auctionId).toString().toByteArray()
        val result = request(
            "POST",
            "${json.getString("apiOrigin")}/api/v1/media/capture-sessions",
            json.getString("origin"),
            "application/json",
        ) { conn ->
            conn.setFixedLengthStreamingMode(body.size)
            conn.outputStream.use { it.write(body) }
        }
        if (result is Outcome.Ok) sessions[item.auctionId] = result.body.optString("id")
        return result
    }

    private fun uploadOnce(item: UploadStore.Item): Outcome {
        val json = item.json
        val file = UploadStore.data(applicationContext, item.id)
        if (!file.exists()) return Outcome.Final("missing", "Fayl telefonda topilmadi. Qaytadan oling.", 0)
        val sessionId = when (val s = session(item)) {
            is Outcome.Ok -> s.body.optString("id")
            else -> return s
        }
        val boundary = "zotdor-" + UUID.randomUUID()
        fun field(name: String, value: String) =
            "--$boundary\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n$value\r\n".toByteArray()
        val head = field("kind", json.getString("kind")) +
            field("capture_session_id", sessionId) +
            field("client_meta", json.optString("meta").ifBlank { "{}" }) +
            (
                "--$boundary\r\nContent-Disposition: form-data; name=\"file\"; filename=\"${json.optString("fileName")}\"\r\n" +
                    "Content-Type: ${json.optString("mime").ifBlank { "application/octet-stream" }}\r\n\r\n"
                ).toByteArray()
        val tail = "\r\n--$boundary--\r\n".toByteArray()
        val url = "${json.getString("apiOrigin")}/api/v1/auctions/${item.auctionId}/media"
        return request("POST", url, json.getString("origin"), "multipart/form-data; boundary=$boundary") { conn ->
            conn.setFixedLengthStreamingMode(head.size + file.length() + tail.size)
            val size = file.length()
            conn.outputStream.use { out ->
                out.write(head)
                file.inputStream().use { input ->
                    val buffer = ByteArray(64 * 1024)
                    var sent = 0L
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                        sent += n
                        showProgress(sent, size)
                    }
                }
                out.write(tail)
            }
        }
    }

    // --- "Eʼlon qilish" -----------------------------------------------------------------------------

    /** True when finished (sent or given up); false = try again later. */
    private fun sendSubmitRequest(submit: JSONObject): Boolean {
        val context = applicationContext
        val auctionId = submit.getString("auctionId")
        val body = JSONObject()
            .put("photos", submit.optInt("photos"))
            .put("videos", submit.optInt("videos"))
            .put("order", submit.optJSONArray("order") ?: org.json.JSONArray())
            .toString()
            .toByteArray()
        val url = "${submit.getString("apiOrigin")}/api/v1/auctions/$auctionId/submit-request"
        val result = request("POST", url, submit.getString("origin"), "application/json") { conn ->
            conn.setFixedLengthStreamingMode(body.size)
            conn.outputStream.use { it.write(body) }
        }
        return when (result) {
            is Outcome.Ok -> {
                UploadStore.dropSubmit(context, auctionId)
                UploadEvents.submitted(auctionId, "queued")
                true
            }
            is Outcome.Final -> {
                // Draft not created yet (404): the page creates it in the background; wait for it.
                if (result.status == 404 && !tooOld(submit.optLong("requestedAt"))) return false
                UploadStore.dropSubmit(context, auctionId)
                Notifier.show(
                    context,
                    mapOf(
                        "title" to "Eʼlon yuborilmadi",
                        "body" to result.message,
                        "url" to "/sell/$auctionId?step=review",
                        "tag" to "submit-$auctionId",
                        "channel" to "auctions",
                    ),
                )
                true
            }
            Outcome.Retry -> false
        }
    }

    // --- http -------------------------------------------------------------------------------------

    private fun request(
        method: String,
        url: String,
        origin: String,
        contentType: String?,
        body: ((HttpURLConnection) -> Unit)?,
    ): Outcome {
        val conn = try {
            URL(url).openConnection() as HttpURLConnection
        } catch (_: Exception) {
            return Outcome.Final("bad_url", "Notoʻgʻri manzil.", 0)
        }
        return try {
            conn.requestMethod = method
            conn.connectTimeout = 20_000
            conn.readTimeout = 120_000
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Accept", "application/json")
            conn.setRequestProperty("User-Agent", "ZotdorApp/${BuildConfig.VERSION_NAME} (Android uploader)")
            CookieManager.getInstance().getCookie(url)?.let { conn.setRequestProperty("Cookie", it) }
            if (method != "GET") {
                conn.setRequestProperty("X-CSRFToken", UploadStore.csrf(applicationContext))
                conn.setRequestProperty("Origin", origin)
                conn.setRequestProperty("Referer", "$origin/")
            }
            if (contentType != null) conn.setRequestProperty("Content-Type", contentType)
            if (body != null) {
                conn.doOutput = true
                body(conn)
            }
            val code = conn.responseCode
            val text = (if (code < 400) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            when {
                code in 200..299 -> Outcome.Ok(if (text.isBlank()) JSONObject() else JSONObject(text))
                code == 408 || code == 429 || code >= 500 -> Outcome.Retry
                code == 401 || (code == 403 && text.contains("CSRF", ignoreCase = true)) ->
                    Outcome.Final("auth", "Hisobga qayta kiring va faylni qayta yuboring.", code)
                else -> {
                    val error = errorOf(text)
                    val message = error.optString("message").ifBlank { "Server faylni qabul qilmadi." }
                    Outcome.Final(error.optString("code"), message, code)
                }
            }
        } catch (_: IOException) {
            Outcome.Retry
        } catch (_: org.json.JSONException) {
            Outcome.Retry
        } finally {
            conn.disconnect()
        }
    }

    private fun errorOf(text: String): JSONObject =
        try {
            JSONObject(text).optJSONObject("error") ?: JSONObject()
        } catch (_: Exception) {
            JSONObject()
        }

    // --- notification -----------------------------------------------------------------------------

    /*
     * One notification tells the seller what is going on, the whole time:
     *   "Video yuborilmoqda (2/5)" · "45% · 3 ta fayl qoldi" with a progress bar;
     *   "Internet kutilmoqda" when it has to wait; at the end "Fayllar yuborildi" (or how many
     *   failed). A tap opens the wizard of that auction. Silent: the "uploads" channel is LOW.
     */

    private fun base(title: String, text: String): NotificationCompat.Builder {
        val context = applicationContext
        val auctionId = current?.auctionId
        val open = android.content.Intent(context, MainActivity::class.java)
            .putExtra(MainActivity.EXTRA_URL, if (auctionId != null) "/sell/$auctionId?step=media" else "/sell")
            .addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP or android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val tap = android.app.PendingIntent.getActivity(
            context,
            FOREGROUND_ID,
            open,
            android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(context, Notifier.UPLOADS_CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setColor(ContextCompat.getColor(context, R.color.brand))
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(tap)
            .setSilent(true)
            .setOnlyAlertOnce(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
    }

    private fun progressNotification(sent: Long, size: Long): android.app.Notification {
        val item = current
        val what = if (item?.json?.optString("kind") == "video") "Video" else if (item != null) "Rasm" else "Eʼlon fayllari"
        val position = if (item != null && total > 0) " (${minOf(done + 1, total)}/$total)" else ""
        val left = (total - done).coerceAtLeast(0)
        val percent = if (size > 0) (sent * 100 / size).toInt() else 0
        val text = buildString {
            if (size > 0) append("$percent%")
            if (left > 1) append(if (isEmpty()) "" else " · ").append("$left ta fayl qoldi")
            if (isEmpty()) append("Tayyorlanmoqda")
        }
        return base("$what yuborilmoqda$position", text)
            .setOngoing(true)
            .setProgress(100, percent, size <= 0)
            .build()
    }

    private fun foregroundInfo(notification: android.app.Notification): ForegroundInfo =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ForegroundInfo(FOREGROUND_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            ForegroundInfo(FOREGROUND_ID, notification)
        }

    private fun post(notification: android.app.Notification) {
        try {
            androidx.core.app.NotificationManagerCompat.from(applicationContext).notify(FOREGROUND_ID, notification)
        } catch (_: SecurityException) {
            // Notifications not allowed: the upload still goes on.
        }
    }

    /** Updated at most twice a second while bytes go out. */
    private fun showProgress(sent: Long, size: Long, force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastShown < 500) return
        lastShown = now
        post(progressNotification(sent, size))
    }

    private fun showWaiting() {
        val left = UploadStore.all(applicationContext).count { it.state == UploadStore.QUEUED }
        post(
            base("Internet kutilmoqda", "$left ta fayl navbatda. Aloqa tiklanishi bilan yuborish davom etadi.")
                .setOngoing(false)
                .build(),
        )
    }

    private fun showFinished(failed: Int) {
        if (done == 0) {
            androidx.core.app.NotificationManagerCompat.from(applicationContext).cancel(FOREGROUND_ID)
            return
        }
        val notification = if (failed == 0) {
            base("Fayllar yuborildi", "Eʼlon tekshirilgach natija haqida xabar beramiz.")
        } else {
            base("$failed ta fayl yuborilmadi", "Ilovani oching va ularni qayta yuboring yoki oʻchiring.")
        }
        // A new id: the progress notification belongs to the foreground service and goes with it.
        try {
            androidx.core.app.NotificationManagerCompat.from(applicationContext)
                .notify(FINISHED_ID, notification.setAutoCancel(true).setOngoing(false).build())
        } catch (_: SecurityException) {
            // Notifications not allowed.
        }
        androidx.core.app.NotificationManagerCompat.from(applicationContext).cancel(FOREGROUND_ID)
    }

    private companion object {
        const val FOREGROUND_ID = 7301
        const val FINISHED_ID = 7302
    }
}
