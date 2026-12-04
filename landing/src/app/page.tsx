import React from "react";
import {
  LANDING_URL,
  SITE_URL,
  load,
  type AuctionCard,
  type PublicConfig,
  type Region,
  type Taxonomy,
} from "@/api/http";
import type { components } from "@/api/schema";
import { dictionaries } from "@/lib/i18n";
import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { AuctionsSection } from "@/components/AuctionsSection";
import { CompareSection } from "@/components/CompareSection";
import { AnimalsSection } from "@/components/AnimalsSection";
import { HowItWorks } from "@/components/HowItWorks";
import { TrustSection } from "@/components/TrustSection";
import { Pricing } from "@/components/Pricing";
import { Faq } from "@/components/Faq";
import { faqItems } from "@/lib/faq";
import { contactsFrom } from "@/lib/contacts";
import { SITE_DESCRIPTION } from "@/lib/seo";
import { ContactForm } from "@/components/ContactForm";
import { FinalCta } from "@/components/FinalCta";
import { Footer } from "@/components/Footer";

// Live data from api.zotdor.uz, re-fetched at most once a minute (ISR).
export const revalidate = 60;

type AuctionPage = components["schemas"]["PaginatedAuctionList"];

export default async function HomePage() {
  const [config, regions, auctionPage, taxonomy] = await Promise.all([
    load<PublicConfig>("/config", 300),
    load<Region[]>("/reference/regions", 3600),
    load<AuctionPage>("/auctions?status=all_open&limit=6", 60),
    load<Taxonomy>("/reference/taxonomy", 3600),
  ]);
  const animalTypes = taxonomy.ok ? taxonomy.data.animal_types : [];
  const cfg = config.ok ? config.data : null;
  const contacts = contactsFrom(cfg);
  const auctions = auctionPage.ok
    ? { ok: true as const, data: auctionPage.data.results as AuctionCard[] }
    : { ok: false as const };

  // FAQ rich results for search engines, in the default (Latin) script.
  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems(dictionaries.latn, cfg).map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  // Organization and WebSite: brand name, logo and the user site in search results.
  const orgJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${LANDING_URL}/#org`,
        name: "Zotdor.uz",
        alternateName: ["Zotdor", "Зотдор", "Zotdor mol bozori"],
        description: SITE_DESCRIPTION,
        url: `${LANDING_URL}/`,
        logo: `${LANDING_URL}/favicon.webp`,
        ...(contacts.channel ? { sameAs: [contacts.channel] } : {}),
      },
      {
        "@type": "WebSite",
        name: "Zotdor.uz",
        alternateName: ["Zotdor", "Zotdor mol bozori"],
        description: SITE_DESCRIPTION,
        url: `${LANDING_URL}/`,
        inLanguage: "uz",
        publisher: { "@id": `${LANDING_URL}/#org` },
      },
      // The marketplace itself, with what is traded there: "zotdor qoʻy", "zotdor tovuq"…
      {
        "@type": "WebSite",
        name: "Zotdor — onlayn mol bozori",
        url: `${SITE_URL}/`,
        inLanguage: "uz",
        publisher: { "@id": `${LANDING_URL}/#org` },
        ...(animalTypes.length
          ? { keywords: animalTypes.map((type) => `${type.name} savdosi`).join(", ") }
          : {}),
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }} />
      <Header />
      <main id="main">
        <Hero config={cfg} />
        <CompareSection />
        <AuctionsSection auctions={auctions} />
        <AnimalsSection types={animalTypes} />
        <HowItWorks config={cfg} />
        <TrustSection />
        <Pricing config={cfg} />
        <Faq config={cfg} />
        <ContactForm regions={regions} />
        <FinalCta />
      </main>
      <Footer contacts={contacts} />
    </>
  );
}
