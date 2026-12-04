"use client";

import React from "react";
import { Check, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { Section, SectionTitle } from "./ui";

/** Benefits, not features: the usual livestock bazaar next to Zotdor, point by point. */
export const CompareSection: React.FC = () => {
  const { t } = useLanguage();

  return (
    <Section labelledBy="compare-title">
      <SectionTitle id="compare-title" subtitle={t.compare.subtitle}>
        {t.compare.title}
      </SectionTitle>
      <ul className="grid gap-4 md:grid-cols-2">
        {t.compare.items.map((item) => (
          <li key={item.title} className="rounded-2xl border border-line bg-surface p-6">
            <h3 className="text-[20px] font-semibold leading-snug">{item.title}</h3>
            <dl className="mt-4 space-y-3">
              <div className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-danger-soft">
                  <X className="h-4 w-4 text-danger" aria-hidden="true" />
                </span>
                <div>
                  <dt className="text-[13px] font-semibold uppercase tracking-wide text-ink-muted">{t.compare.bazaar}</dt>
                  <dd className="mt-0.5 text-[15px] leading-relaxed text-ink-muted">{item.bazaar}</dd>
                </div>
              </div>
              <div className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft">
                  <Check className="h-4 w-4 text-brand" aria-hidden="true" />
                </span>
                <div>
                  <dt className="text-[13px] font-semibold uppercase tracking-wide text-brand">{t.compare.zotdor}</dt>
                  <dd className="mt-0.5 text-[15px] font-medium leading-relaxed">{item.zotdor}</dd>
                </div>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </Section>
  );
};
