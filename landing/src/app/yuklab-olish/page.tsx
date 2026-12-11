import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import { load, type PublicConfig } from "@/api/http";
import { contactsFrom } from "@/lib/contacts";
import { DownloadsPage, type DownloadFile } from "@/components/DownloadsPage";

// Quiet page: reachable from a footer link, kept out of search results and the sitemap.
export const metadata: Metadata = {
  title: "Yuklab olish — Zotdor ilovasi va taqdimotlar",
  description: "Zotdor Android ilovasi (APK) va loyiha taqdimotlarini yuklab oling.",
  alternates: { canonical: "/yuklab-olish" },
  robots: { index: false, follow: true },
};

// Built once per deploy: file sizes are read from public/ at build time, where the files exist.
export const dynamic = "force-static";

/** Matches versionName in android/app/build.gradle.kts. Update both when the APK is replaced. */
const APP_VERSION = "1.0.0";

const DIR = "yuklab-olish";

/** A file that is missing from public/ is not listed (no dead download buttons). */
function file(name: string): DownloadFile | null {
  try {
    const { size } = fs.statSync(path.join(process.cwd(), "public", DIR, name));
    return { href: `/${DIR}/${name}`, size };
  } catch {
    return null;
  }
}

export default async function Page() {
  const config = await load<PublicConfig>("/config", 300);
  return (
    <DownloadsPage
      contacts={contactsFrom(config.ok ? config.data : null)}
      appVersion={APP_VERSION}
      apk={file("zotdor-android.apk")}
      decks={{
        users: file("zotdor-taqdimot-foydalanuvchilar.pptx"),
        investors: file("zotdor-taqdimot-investorlar.pptx"),
        gov: file("zotdor-taqdimot-davlat.pptx"),
      }}
    />
  );
}
