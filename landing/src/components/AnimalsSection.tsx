"use client";

import React from "react";
import { ChevronRight } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { siteUrl, type AnimalType } from "@/api/http";
import { fill } from "@/lib/i18n";
import { Section, SectionTitle } from "./ui";

/**
 * "Qoʻy savdosi", "Tovuq savdosi"… one link per animal type into the site search. Gives people a
 * short way in and gives search engines the "<animal> savdosi" phrases next to the brand.
 * Hidden when the taxonomy could not be loaded: names are never invented here.
 */
export const AnimalsSection: React.FC<{ types: AnimalType[] }> = ({ types }) => {
  const { t, tr } = useLanguage();
  if (types.length === 0) return null;

  return (
    <Section labelledBy="animals-title">
      <SectionTitle id="animals-title" subtitle={t.animals.subtitle}>
        {t.animals.title}
      </SectionTitle>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {types.map((type) => (
          <li key={type.id}>
            <a
              href={siteUrl(`/search?animal_type=${type.id}`)}
              className="flex min-h-touch items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-[15px] font-semibold hover:border-brand hover:bg-brand-soft"
            >
              {fill(t.animals.item, { name: tr(type.name) })}
              <ChevronRight className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
};
