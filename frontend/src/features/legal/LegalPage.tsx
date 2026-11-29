import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/http';
import type { components } from '../../api/schema';
import { formatDate } from '../../lib/format';
import { useSeo } from '../../lib/seo';
import { Markdown } from '../../components/ui/Markdown';
import { PageError } from '../../components/ui/PageState';
import { PageSkeleton, Skeleton } from '../../components/ui/Skeleton';
import { usePublicConfig } from '../reference/api';

export type LegalSlug = 'terms' | 'privacy' | 'offer';
type LegalDocument = components['schemas']['LegalDocument'];

/** Same order as the server (LegalDocument.position). */
function useLegalList() {
  return useQuery({
    queryKey: ['legal'],
    queryFn: () => api<LegalDocument[]>('GET', '/legal'),
    staleTime: 10 * 60_000,
  });
}

/**
 * /terms, /privacy, /offer (PRD FR-17). The text is Markdown kept in the database and edited by
 * admins in the panel; `{{telefon}}` / `{{telegram}}` come from the contacts in the settings.
 */
export const LegalPage: React.FC<{ slug: LegalSlug }> = ({ slug }) => {
  const list = useLegalList();
  const config = usePublicConfig();
  const doc = list.data?.find((d) => d.slug === slug);
  useSeo({ title: doc?.title ?? 'Huquqiy hujjatlar', description: doc?.description ?? '', path: `/${slug}` });

  return (
    <div className="lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-10">
      <nav aria-label="Huquqiy hujjatlar" className="mb-6 lg:mb-0">
        <ul className="flex flex-wrap gap-2 lg:flex-col lg:sticky lg:top-24">
          {list.isPending
            ? [0, 1, 2].map((i) => (
                <li key={i}>
                  <Skeleton className="h-11 w-40" />
                </li>
              ))
            : (list.data ?? []).map((d) => (
                <li key={d.slug}>
                  <Link
                    to={`/${d.slug}`}
                    aria-current={d.slug === slug ? 'page' : undefined}
                    className={`inline-flex min-h-touch items-center rounded-xl px-3 text-[15px] font-medium ${
                      d.slug === slug ? 'bg-brand-soft text-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {d.title}
                  </Link>
                </li>
              ))}
        </ul>
      </nav>

      <article className="max-w-3xl">
        {list.isPending && <PageSkeleton label="Hujjat yuklanmoqda" />}
        {list.isError && <PageError message={list.error.message} onRetry={() => void list.refetch()} />}
        {list.isSuccess && !doc && <PageError message="Hujjat topilmadi." />}
        {doc && (
          <>
            <h1 className="font-display text-[32px] leading-tight text-ink">{doc.title}</h1>
            <p className="mt-2 text-[13px] text-ink-muted">Tahrir sanasi: {formatDate(doc.updated_at)}</p>
            <Markdown
              className="mt-6"
              text={doc.body}
              contacts={{ phone: config.data?.contact_phone, telegram: config.data?.contact_telegram }}
            />
          </>
        )}
      </article>
    </div>
  );
};
