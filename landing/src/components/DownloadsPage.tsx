"use client";

import React from "react";
import { ArrowLeft, Download, Languages, Presentation, Smartphone } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { fill } from "@/lib/i18n";
import type { Contacts } from "@/lib/contacts";
import { Footer } from "./Footer";
import { Container, buttonClass } from "./ui";

export interface DownloadFile {
  href: string;
  size: number;
}

type DeckKey = "users" | "investors" | "gov";

/** 4050133 → "3,9 MB" (Uzbek decimal comma). */
function formatSize(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1).replace(".", ",")} MB`;
}

export const DownloadsPage: React.FC<{
  contacts: Contacts;
  appVersion: string;
  apk: DownloadFile | null;
  decks: Record<DeckKey, DownloadFile | null>;
}> = ({ contacts, appVersion, apk, decks }) => {
  const { t, toggle } = useLanguage();
  const d = t.downloads;
  const deckList: { key: DeckKey; title: string; text: string }[] = [
    { key: "users", title: d.deckUsers, text: d.deckUsersText },
    { key: "investors", title: d.deckInvestors, text: d.deckInvestorsText },
    { key: "gov", title: d.deckGov, text: d.deckGovText },
  ];
  const availableDecks = deckList.filter((deck) => decks[deck.key]);

  return (
    <>
      <header className="border-b border-line bg-page">
        <Container className="flex h-16 items-center justify-between gap-4">
          <a href="/" className="flex items-center gap-2.5 shrink-0" aria-label="Zotdor.uz">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/favicon.webp" alt="" width={36} height={36} className="h-9 w-9 rounded-full" />
            <span className="font-display text-[24px] leading-none">
              Zotdor<span className="text-brand">.uz</span>
            </span>
          </a>
          <button
            type="button"
            onClick={toggle}
            aria-label={t.nav.switchLabel}
            className="inline-flex min-h-touch items-center gap-1.5 rounded-full px-3 text-[15px] font-semibold text-ink hover:bg-brand-soft"
          >
            <Languages className="h-4 w-4" aria-hidden="true" />
            {t.nav.switchTo}
          </button>
        </Container>
      </header>

      <main id="main" className="bg-page py-10 sm:py-14">
        <Container>
          <a
            href="/"
            className="inline-flex min-h-touch items-center gap-2 text-[15px] font-medium text-brand hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {d.home}
          </a>
          <h1 className="mt-2 font-display text-[32px] leading-tight text-ink sm:text-[40px]">{d.title}</h1>
          <p className="mt-2 max-w-2xl text-[17px] text-ink-muted">{d.subtitle}</p>

          {apk && (
            <section
              aria-labelledby="app-title"
              className="mt-8 grid gap-8 rounded-2xl border border-line bg-surface p-6 sm:p-8 lg:grid-cols-[1.2fr_1fr]"
            >
              <div>
                <span className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <Smartphone className="h-7 w-7" aria-hidden="true" />
                </span>
                <h2 id="app-title" className="mt-4 font-display text-[24px] leading-tight text-ink">
                  {d.appTitle}
                </h2>
                <p className="mt-2 text-[15px] text-ink-muted">{d.appText}</p>
                <p className="mt-3 text-[13px] text-ink-muted tabular-nums">
                  {fill(d.appMeta, { version: appVersion, size: formatSize(apk.size) })}
                </p>
                <a href={apk.href} download className={buttonClass("primary", "mt-5")}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {d.appButton}
                </a>
              </div>
              <div className="rounded-xl bg-page p-5">
                <h3 className="text-[17px] font-semibold text-ink">{d.installTitle}</h3>
                <ol className="mt-3 space-y-3">
                  {d.installSteps.map((step, index) => (
                    <li key={step} className="flex gap-3 text-[15px] text-ink">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink text-[13px] font-semibold text-page">
                        {index + 1}
                      </span>
                      <span className="pt-0.5">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          )}

          {availableDecks.length > 0 && (
            <section aria-labelledby="decks-title" className="mt-12">
              <h2 id="decks-title" className="font-display text-[24px] leading-tight text-ink">
                {d.decksTitle}
              </h2>
              <p className="mt-1 text-[15px] text-ink-muted">{d.decksText}</p>
              <ul className="mt-5 grid gap-4 md:grid-cols-3">
                {availableDecks.map((deck) => {
                  const fileInfo = decks[deck.key] as DownloadFile;
                  return (
                    <li key={deck.key} className="flex flex-col rounded-2xl border border-line bg-surface p-5">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                        <Presentation className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <h3 className="mt-3 text-[17px] font-semibold text-ink">{deck.title}</h3>
                      <p className="mt-1 flex-1 text-[15px] text-ink-muted">{deck.text}</p>
                      <p className="mt-3 text-[13px] text-ink-muted tabular-nums">
                        {fill(d.deckMeta, { size: formatSize(fileInfo.size) })}
                      </p>
                      <a href={fileInfo.href} download className={buttonClass("secondary", "mt-3 self-start")}>
                        <Download className="h-4 w-4" aria-hidden="true" />
                        {d.download}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </Container>
      </main>
      <Footer contacts={contacts} />
    </>
  );
};
