"use client";

import React from "react";
import { useLanguage } from "@/context/LanguageContext";
import { SITE_URL, siteUrl } from "@/api/http";
import { fill } from "@/lib/i18n";
import type { Contacts } from "@/lib/contacts";
import { Container } from "./ui";

/** Contacts come from the panel settings (/config); an empty one is simply not listed. */
export const Footer: React.FC<{ contacts: Contacts }> = ({ contacts }) => {
  const { t } = useLanguage();
  const links = [
    { href: SITE_URL, label: `${t.footer.site}: ${SITE_URL.replace(/^https?:\/\//, "")}` },
    contacts.channel && { href: contacts.channel, label: t.footer.channel, external: true },
    contacts.bot && { href: contacts.bot, label: t.footer.bot, external: true },
    contacts.phone && { href: `tel:${contacts.phone}`, label: `${t.footer.phone}: ${contacts.phoneLabel}` },
  ].filter((l): l is { href: string; label: string; external?: boolean } => Boolean(l));

  return (
    <footer className="border-t border-line bg-page py-10">
      <Container className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="font-display text-[24px]">
            Zotdor<span className="text-brand">.uz</span>
          </p>
          <p className="mt-1 max-w-sm text-[15px] text-ink-muted">{t.footer.tagline}</p>
          <p className="mt-3 text-[13px] text-ink-muted">{fill(t.footer.rights, { year: new Date().getFullYear() })}</p>
        </div>
        <div className="flex flex-col gap-2 md:items-end">
          <ul className="flex flex-wrap gap-x-6 md:justify-end">
            {links.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className="inline-flex min-h-touch items-center text-[15px] font-medium text-ink hover:text-brand"
                  {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <nav aria-label={t.footer.legal}>
            <ul className="flex flex-wrap gap-x-5 md:justify-end">
              {(["terms", "privacy", "offer"] as const).map((slug) => (
                <li key={slug}>
                  <a
                    href={siteUrl(`/${slug}`)}
                    className="inline-flex min-h-touch items-center text-[13px] font-medium text-ink-muted hover:text-ink"
                  >
                    {t.footer[slug]}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href="/yuklab-olish"
                  className="inline-flex min-h-touch items-center text-[13px] font-medium text-ink-muted hover:text-ink"
                >
                  {t.footer.downloads}
                </a>
              </li>
            </ul>
          </nav>
        </div>
      </Container>
    </footer>
  );
};
