import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, apiOrigin, ApiError, currentCsrfToken } from '../../api/http';
import { nativeBridge, onNativeEvent } from '../notifications/native';
import type { CaptureSession, Media } from './api';
import { flushDraft } from './draftSync';

/**
 * Upload queue for the sell wizard (F2 step 3, docs/ARCHITECTURE.md D-14).
 *
 * A photo or video is kept on the device the moment it is taken and sent in the background,
 * so the camera never waits for the network. Two backends:
 * - the Android app: the file is handed to the app, which uploads it with WorkManager and keeps
 *   going after the app is closed (android/.../UploadWorker.kt);
 * - a browser: IndexedDB, uploaded while the page is open and resumed when it is opened again.
 * The camera does not wait for a capture session either: the uploader opens one right before it
 * sends a file, so the server still checks that every file arrived within a live session (BR-14).
 * A file waits until its draft exists on the server (draftSync creates it in the background).
 */

export type UploadKind = 'photo' | 'video';
export type UploadState = 'queued' | 'uploading' | 'failed';

export interface PendingUpload {
  id: string;
  auctionId: string;
  kind: UploadKind;
  state: UploadState;
  error: string;
  createdAt: number;
}

export interface NewUpload {
  auctionId: string;
  kind: UploadKind;
  blob: Blob;
  fileName: string;
  meta: Record<string, string | number>;
  /** A frame of a video taken on the phone, shown until the server's poster exists. */
  poster?: Blob;
}

interface StoredUpload extends PendingUpload {
  blob: Blob;
  fileName: string;
  meta: Record<string, string | number>;
  poster?: Blob;
}

interface Backend {
  enqueue(item: StoredUpload): Promise<void>;
  list(auctionId: string): Promise<PendingUpload[]>;
  retry(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  start(): void;
}

/* ------------------------------------------------------------------ store */

const byAuction = new Map<string, PendingUpload[]>();
// Object URLs of what the phone took (this page only), by upload id and later by media id:
// the picture for tiles and the whole file for the viewer, so nothing is downloaded back.
const previews = new Map<string, string>();
const files = new Map<string, string>();
const listeners = new Set<() => void>();
const EMPTY: PendingUpload[] = [];
let client: QueryClient | null = null;

function emit() {
  listeners.forEach((l) => l());
}

/**
 * Files shown the moment they are taken, while they are still being written to the device
 * (IndexedDB, or handed to the app in chunks): the tile must not wait for that, or the seller
 * thinks nothing happened and shoots again.
 */
const storing = new Map<string, PendingUpload>();

function setList(auctionId: string, items: PendingUpload[]) {
  const extra = [...storing.values()].filter((u) => u.auctionId === auctionId && !items.some((i) => i.id === u.id));
  byAuction.set(auctionId, [...items, ...extra].sort((a, b) => a.createdAt - b.createdAt));
  emit();
}

function uploaded(auctionId: string) {
  void client?.invalidateQueries({ queryKey: ['auction', auctionId] });
}

async function refresh(auctionId: string) {
  setList(auctionId, await backend().list(auctionId));
}

/** Local picture of a file: by upload id while it is on the device, then by the server's media
 * id until the server's own thumbnail is ready, so the tile never goes blank in between. */
export function previewOf(id: string): string | undefined {
  return previews.get(id);
}

/** The whole photo or video as taken, for the viewer (by upload id or the server's media id). */
export function localFileOf(id: string): string | undefined {
  return files.get(id);
}

function keepLocal(id: string, kind: UploadKind, blob: Blob, poster?: Blob) {
  if (files.has(id)) return;
  const full = URL.createObjectURL(blob);
  files.set(id, full);
  if (kind === 'photo') previews.set(id, full);
  else if (poster) previews.set(id, URL.createObjectURL(poster));
}

/** The gallery order chosen on this phone, for "Eʼlon qilish" (ids the server can match). */
export function chosenOrder(auctionId: string): string[] | undefined {
  return readLocalOrder(auctionId)?.map(resolvedId);
}

/** Upload id → the server's media id, once the file has arrived (for the local order). */
const mediaIdOf = new Map<string, string>();

/** The id a tile has now: the server's media id if the upload has arrived, else the upload id. */
export function resolvedId(id: string): string {
  return mediaIdOf.get(id) ?? id;
}

/*
 * Gallery order chosen while some files were still on the phone (MediaGrid). Kept on the device
 * until every file in it is on the server, then sent with PUT /media/order and cleared.
 */
const ORDER_KEY = (auctionId: string) => `zotdor-media-order-${auctionId}`;

export function readLocalOrder(auctionId: string): string[] | null {
  try {
    const raw = localStorage.getItem(ORDER_KEY(auctionId));
    return raw ? (JSON.parse(raw) as string[]) : null;
  } catch {
    return null;
  }
}

export function writeLocalOrder(auctionId: string, ids: string[]): void {
  try {
    localStorage.setItem(ORDER_KEY(auctionId), JSON.stringify(ids));
  } catch {
    // Storage full or disabled: the order lasts for this page only.
  }
}

export function clearLocalOrder(auctionId: string): void {
  try {
    localStorage.removeItem(ORDER_KEY(auctionId));
  } catch {
    // Nothing kept.
  }
}

function handOverPreview(uploadId: string, mediaId: string) {
  if (mediaId) mediaIdOf.set(uploadId, mediaId);
  for (const map of [previews, files]) {
    const url = map.get(uploadId);
    if (!url) continue;
    map.delete(uploadId);
    map.set(mediaId, url);
  }
}

/* ------------------------------------------------------------------ capture sessions */

const sessions = new Map<string, CaptureSession>();

async function sessionFor(auctionId: string): Promise<string> {
  const known = sessions.get(auctionId);
  if (known && new Date(known.expires_at).getTime() - Date.now() > 60_000) return known.id;
  const fresh = await api<CaptureSession>('POST', '/media/capture-sessions', { auction_id: auctionId });
  sessions.set(auctionId, fresh);
  return fresh.id;
}

function dropPreview(id: string) {
  const urls = new Set([previews.get(id), files.get(id)]);
  urls.forEach((url) => url && URL.revokeObjectURL(url));
  previews.delete(id);
  files.delete(id);
}

/* ------------------------------------------------------------------ browser backend */

// public/sw.js opens the same database (Background Sync): keep name, version and upgrade in step.
const DB_NAME = 'zotdor-uploads';
const DB_VERSION = 2;
const STORE = 'items';
const CONFIG = 'config'; // {key: 'api', apiBase, csrf} for the service worker
const SYNC_TAG = 'zotdor-uploads';
const LOCK = 'zotdor-upload-pump';
let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) {
        d.createObjectStore(STORE, { keyPath: 'id' }).createIndex('auctionId', 'auctionId');
      }
      if (!d.objectStoreNames.contains(CONFIG)) d.createObjectStore(CONFIG, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
  return dbPromise;
}

function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
  storeName: string = STORE,
): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = run(d.transaction(storeName, mode).objectStore(storeName));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
      }),
  );
}

/** What the service worker needs to send files after the page is closed. */
async function rememberApi(): Promise<void> {
  const csrf = await currentCsrfToken();
  await tx('readwrite', (s) => s.put({ key: 'api', apiBase: apiOrigin(), csrf }), CONFIG);
}

type SyncRegistration = ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };

/**
 * Ask the browser to finish the queue even if the page is closed (Background Sync: Chrome,
 * Edge, Samsung Internet). Elsewhere nothing happens; the page says "do not close" either way,
 * because a browser that is closed completely may not run it.
 */
function askBackgroundSync(): void {
  if (!('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.ready
    .then((reg) => (reg as SyncRegistration).sync?.register(SYNC_TAG))
    .catch(() => undefined);
}

/** One uploader at a time across tabs and the service worker (Web Locks). */
function exclusive(run: () => Promise<void>): Promise<void> {
  return 'locks' in navigator ? navigator.locks.request(LOCK, () => run()).then(() => undefined) : run();
}

/** While files are only on this device, leaving the site asks first (beforeunload). */
let guarding = false;
function onBeforeUnload(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = '';
}
async function updateLeaveGuard(): Promise<void> {
  const busy = (await getAll()).some((i) => i.state !== 'failed');
  if (busy && !guarding) window.addEventListener('beforeunload', onBeforeUnload);
  if (!busy && guarding) window.removeEventListener('beforeunload', onBeforeUnload);
  guarding = busy;
}

const getAll = () => tx<StoredUpload[]>('readonly', (s) => s.getAll());
const getOne = (id: string) => tx<StoredUpload | undefined>('readonly', (s) => s.get(id));
const put = (item: StoredUpload) => tx('readwrite', (s) => s.put(item));
const del = (id: string) => tx('readwrite', (s) => s.delete(id));

const strip = ({ id, auctionId, kind, state, error, createdAt }: StoredUpload): PendingUpload => ({
  id,
  auctionId,
  kind,
  state,
  error,
  createdAt,
});

/** A server answer that will not change on retry: the file is marked failed instead. */
function isFinal(e: unknown): e is ApiError {
  return e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
}

let pumping = false;
let backoff = 5_000;

async function pump(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    await exclusive(pumpLocked);
  } finally {
    pumping = false;
  }
}

async function pumpLocked(): Promise<void> {
  {
    for (;;) {
      // Under the lock nobody else is sending, so "uploading" means an uploader that died.
      const next = (await getAll())
        .filter((i) => i.state === 'queued' || i.state === 'uploading')
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!next) return;
      await put({ ...next, state: 'uploading' });
      await refresh(next.auctionId);
      try {
        await flushDraft(next.auctionId); // the draft must exist on the server first
        const send = async () => {
          const form = new FormData();
          form.append('file', new File([next.blob], next.fileName, { type: next.blob.type }));
          form.append('kind', next.kind);
          form.append('capture_session_id', await sessionFor(next.auctionId));
          form.append('client_meta', JSON.stringify(next.meta));
          return api<Media>('POST', `/auctions/${next.auctionId}/media`, form);
        };
        let media: Media;
        try {
          media = await send();
        } catch (e) {
          if (!(e instanceof ApiError && e.code === 'capture_session_expired')) throw e;
          sessions.delete(next.auctionId);
          media = await send();
        }
        await del(next.id);
        handOverPreview(next.id, media.id);
        await refresh(next.auctionId);
        uploaded(next.auctionId);
        backoff = 5_000;
      } catch (e) {
        if (isFinal(e)) {
          await put({ ...next, state: 'failed', error: e.message });
          await refresh(next.auctionId);
          continue;
        }
        // Network or server trouble: keep it queued and try again later.
        await put({ ...next, state: 'queued' });
        await refresh(next.auctionId);
        window.setTimeout(() => void pump(), backoff);
        backoff = Math.min(backoff * 2, 60_000);
        askBackgroundSync(); // and the browser retries even if the page is closed meanwhile
        return;
      }
    }
  }
}

const browserBackend: Backend = {
  async enqueue(item) {
    await put(item);
    await refresh(item.auctionId);
    await rememberApi().catch(() => undefined);
    askBackgroundSync();
    void pump();
  },
  async list(auctionId) {
    const all = await tx<StoredUpload[]>('readonly', (s) => s.index('auctionId').getAll(auctionId));
    for (const item of all) keepLocal(item.id, item.kind, item.blob, item.poster);
    void updateLeaveGuard().catch(() => undefined);
    return all.map(strip);
  },
  async retry(id) {
    const item = await getOne(id);
    if (!item) return;
    await put({ ...item, state: 'queued', error: '' });
    await refresh(item.auctionId);
    await rememberApi().catch(() => undefined);
    askBackgroundSync();
    void pump();
  },
  async remove(id) {
    const item = await getOne(id);
    await del(id);
    dropPreview(id);
    if (item) await refresh(item.auctionId);
  },
  start() {
    void updateLeaveGuard().catch(() => undefined);
    void pump();
    window.addEventListener('online', () => void pump());
    // The service worker sent something while this page was in the background or closed.
    const refreshKnown = () => {
      void updateLeaveGuard().catch(() => undefined);
      for (const auctionId of byAuction.keys()) {
        void refresh(auctionId).catch(() => undefined);
        uploaded(auctionId);
      }
    };
    navigator.serviceWorker?.addEventListener('message', (e: MessageEvent<{ type?: string }>) => {
      if (e.data?.type === 'uploads') refreshKnown();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refreshKnown();
    });
  },
};

/* ------------------------------------------------------------------ Android backend */

const CHUNK = 384 * 1024; // bytes per bridge call; base64 makes it ~512 KB of text

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('read'));
    reader.readAsDataURL(blob);
  });
}

const nativeBackend: Backend = {
  async enqueue(item) {
    const app = nativeBridge();
    if (!app?.uploadBegin || !app.uploadAppend || !app.uploadCommit) throw new Error('Ilova eskirgan. Uni yangilang.');
    const header = {
      id: item.id,
      auctionId: item.auctionId,
      kind: item.kind,
      fileName: item.fileName,
      mime: item.blob.type || 'application/octet-stream',
      meta: JSON.stringify(item.meta),
      apiOrigin: apiOrigin(),
      csrf: await currentCsrfToken(),
      origin: window.location.origin,
      createdAt: item.createdAt,
    };
    if (!app.uploadBegin(JSON.stringify(header))) throw new Error('Faylni saqlab boʻlmadi.');
    for (let at = 0; at < item.blob.size; at += CHUNK) {
      if (!app.uploadAppend(item.id, await toBase64(item.blob.slice(at, at + CHUNK)))) {
        app.uploadRemove?.(item.id);
        throw new Error('Faylni saqlab boʻlmadi. Telefonda joy yetarlimi?');
      }
    }
    app.uploadCommit(item.id);
    await refresh(item.auctionId);
  },
  async list(auctionId) {
    try {
      return JSON.parse(nativeBridge()?.uploads?.(auctionId) ?? '[]') as PendingUpload[];
    } catch {
      return [];
    }
  },
  async retry(id) {
    // A fresh token: a "log in again" failure is fixed by logging in, then retrying.
    nativeBridge()?.uploadRetry?.(id, await currentCsrfToken());
  },
  async remove(id) {
    nativeBridge()?.uploadRemove?.(id);
    dropPreview(id);
  },
  start() {
    onNativeEvent((event) => {
      if (event.type === 'uploads') {
        if (event.uploadId && event.mediaId) handOverPreview(event.uploadId, event.mediaId);
        void refresh(event.auctionId);
        uploaded(event.auctionId);
      }
      if (event.type === 'submit-done') {
        uploaded(event.auctionId);
        void client?.invalidateQueries({ queryKey: ['me', 'auctions'] });
        void client?.invalidateQueries({ queryKey: ['wallet'] });
      }
    });
  },
};

/* ------------------------------------------------------------------ public API */

export function inAppUploads(): boolean {
  return Boolean(nativeBridge()?.uploadBegin);
}

let chosen: Backend | null = null;
function backend(): Backend {
  if (!chosen) {
    chosen = inAppUploads() ? nativeBackend : browserBackend;
    chosen.start();
  }
  return chosen;
}

function newId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Keep the file on the device and send it in the background. Resolves once it is stored. */
export async function enqueueUpload(input: NewUpload): Promise<void> {
  const id = newId();
  const item: StoredUpload = {
    ...input,
    // client_id: lets the server match a gallery order chosen before this file arrived.
    meta: { ...input.meta, client_id: id },
    id,
    state: 'queued',
    error: '',
    createdAt: Date.now(),
  };
  keepLocal(item.id, input.kind, input.blob, input.poster);
  // On screen now; stored below.
  storing.set(item.id, strip(item));
  setList(item.auctionId, byAuction.get(item.auctionId) ?? []);
  try {
    await backend().enqueue(item);
  } catch (e) {
    dropPreview(item.id);
    throw e;
  } finally {
    storing.delete(item.id);
    void refresh(item.auctionId).catch(() => undefined);
  }
}

export const retryUpload = (id: string) => backend().retry(id);
export const removeUpload = (id: string) => backend().remove(id);

/** Files of this auction still on the device (queued, being sent or failed). */
export function useUploads(auctionId: string): PendingUpload[] {
  const queryClient = useQueryClient();
  useEffect(() => {
    client = queryClient;
    void refresh(auctionId).catch(() => undefined);
  }, [auctionId, queryClient]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => byAuction.get(auctionId) ?? EMPTY,
  );
}

/**
 * Android app: also hand "Eʼlon qilish" to the app, which sends it with the files even if the
 * app is closed before the page could (offline). The server ignores a repeated request.
 */
export async function submitInBackground(
  auctionId: string,
  photos: number,
  videos: number,
  order?: string[],
): Promise<boolean> {
  const app = nativeBridge();
  if (!app?.submitWhenReady) return false;
  return app.submitWhenReady(
    JSON.stringify({
      auctionId,
      photos,
      videos,
      order: order ?? [],
      apiOrigin: apiOrigin(),
      csrf: await currentCsrfToken(),
      origin: window.location.origin,
    }),
  );
}

/** Start sending files left from an earlier visit (called once when the app starts). */
export function resumeUploads(): void {
  try {
    backend();
  } catch {
    // IndexedDB unavailable: nothing to resume.
  }
}
