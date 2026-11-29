import React, { useState } from 'react';
import { useLegalDocs, useSaveLegalDoc, useSettings, type LegalDoc } from '../api/panel';
import { useMe } from '../auth/api';
import { formatDateTime } from '../lib/format';
import { Markdown } from '../components/Markdown';
import { PageError, PageLoading } from '../components/PageState';
import { Button } from '../components/Button';
import { Alert, inputClass } from '../components/Field';
import { Tabs, Title } from './common';

/**
 * Legal documents (FR-17): Markdown on the left, the page as the site shows it on the right.
 * Moderators read, admins edit; every save goes to the audit log.
 */
export const Legal: React.FC = () => {
  const docs = useLegalDocs();
  const [slug, setSlug] = useState<string | null>(null);

  if (docs.isPending) return <PageLoading />;
  if (docs.isError) return <PageError message={docs.error.message} onRetry={() => void docs.refetch()} />;
  const current = docs.data.find((d) => d.slug === slug) ?? docs.data[0];
  if (!current) return <PageError message="Hujjatlar topilmadi." />;

  return (
    <div>
      <Title>Huquqiy hujjatlar</Title>
      <Tabs
        value={current.slug}
        onChange={setSlug}
        options={docs.data.map((d) => ({ value: d.slug, label: d.title }))}
      />
      <Editor key={`${current.slug}-${current.updated_at}`} doc={current} />
    </div>
  );
};

const Editor: React.FC<{ doc: LegalDoc }> = ({ doc }) => {
  const isAdmin = useMe().data?.role === 'admin';
  const settings = useSettings();
  const save = useSaveLegalDoc(doc.slug);
  const [title, setTitle] = useState(doc.title);
  const [description, setDescription] = useState(doc.description ?? '');
  const [body, setBody] = useState(doc.body);
  const dirty = title !== doc.title || description !== (doc.description ?? '') || body !== doc.body;

  return (
    <form
      className="mt-4 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ title: title.trim(), description: description.trim(), body });
      }}
    >
      <p className="text-[15px] text-ink-muted">Oxirgi oʻzgarish: {formatDateTime(doc.updated_at)}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="legal-title" className="block text-[15px] font-semibold mb-1">
            Sarlavha
          </label>
          <input id="legal-title" disabled={!isAdmin} value={title} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="legal-description" className="block text-[15px] font-semibold mb-1">
            Qisqa tavsif (qidiruv tizimlari uchun)
          </label>
          <input
            id="legal-description"
            disabled={!isAdmin}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <label htmlFor="legal-body" className="block text-[15px] font-semibold mb-1">
            Matn (Markdown)
          </label>
          <textarea
            id="legal-body"
            disabled={!isAdmin}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={28}
            spellCheck={false}
            className={`${inputClass} h-auto min-h-[28rem] py-2 font-mono text-[14px] leading-relaxed`}
          />
          <p className="mt-1 text-[13px] text-ink-muted">
            <code>## Sarlavha</code>, <code>- roʻyxat</code>, <code>1. raqamli roʻyxat</code>, <code>**qalin**</code>,{' '}
            <code>[matn](https://…)</code>. <code>{'{{telefon}}'}</code> va <code>{'{{telegram}}'}</code> “Sozlamalar”dagi
            kontaktlar bilan almashtiriladi.
          </p>
        </div>
        <section aria-label="Saytdagi koʻrinishi" className="rounded-2xl border border-line bg-surface p-4">
          <p className="mb-2 text-[13px] font-semibold text-ink-muted">Saytdagi koʻrinishi</p>
          <h2 className="text-[26px] font-semibold leading-tight text-ink">{title}</h2>
          <Markdown
            className="mt-3"
            text={body}
            contacts={{ phone: settings.data?.contact_phone, telegram: settings.data?.contact_telegram }}
          />
        </section>
      </div>

      {save.isError && <Alert>{save.error.message}</Alert>}
      {save.isSuccess && !dirty && <Alert tone="success">Saqlandi. Saytda darhol koʻrinadi.</Alert>}
      {isAdmin ? (
        <Button type="submit" variant="primary" disabled={!dirty || save.isPending || !title.trim() || !body.trim()}>
          Saqlash
        </Button>
      ) : (
        <p className="text-[15px] text-ink-muted">Hujjatlarni faqat administrator oʻzgartira oladi.</p>
      )}
    </form>
  );
};
