import React from 'react';

/**
 * A small, safe Markdown renderer for the legal documents edited in the panel (FR-17). No HTML is
 * ever inserted: the text becomes React elements. Supported: # / ## / ### headings, paragraphs,
 * "- " and "1. " lists, **bold**, *italic* and [text](https://… | tel:… | mailto:… | /path).
 * Copy of frontend/src/components/ui/Markdown.tsx (the editor's preview shows what the site shows).
 *
 * `{{telefon}}` and `{{telegram}}` are filled from the contacts in the settings (/config).
 */

export interface MarkdownContacts {
  phone?: string;
  telegram?: string;
}

function phoneLabel(phone: string): string {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : phone;
}

function fillContacts(text: string, contacts: MarkdownContacts): string {
  const phone = contacts.phone ? `[${phoneLabel(contacts.phone)}](tel:${contacts.phone})` : '';
  const telegram = contacts.telegram ? `[${contacts.telegram.replace(/^https:\/\//, '')}](${contacts.telegram})` : '';
  return text.replace(/\{\{\s*telefon\s*\}\}/g, phone).replace(/\{\{\s*telegram\s*\}\}/g, telegram);
}

const SAFE_HREF = /^(https?:\/\/|tel:|mailto:|\/)/i;
const INLINE = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)\s]+\))/g;

function inline(text: string, key: string): React.ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    const k = `${key}-${i}`;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={k}>{part.slice(2, -2)}</strong>;
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={k}>{part.slice(1, -1)}</em>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
    if (link) {
      const [, label, href] = link;
      if (!SAFE_HREF.test(href)) return <React.Fragment key={k}>{label}</React.Fragment>;
      const external = /^https?:\/\//i.test(href);
      return (
        <a
          key={k}
          href={href}
          className="font-medium text-brand underline"
          {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        >
          {label}
        </a>
      );
    }
    return <React.Fragment key={k}>{part}</React.Fragment>;
  });
}

type Block =
  | { type: 'h'; level: 1 | 2 | 3; text: string }
  | { type: 'p'; text: string }
  | { type: 'ul' | 'ol'; items: string[] };

function parse(source: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null;
  const flush = () => {
    if (para.length) blocks.push({ type: 'p', text: para.join(' ') });
    if (list) blocks.push(list);
    para = [];
    list = null;
  };
  for (const raw of source.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'h', level: heading[1].length as 1 | 2 | 3, text: heading[2] });
    } else if (bullet || numbered) {
      const type = bullet ? 'ul' : 'ol';
      if (para.length || (list && list.type !== type)) flush();
      list ??= { type, items: [] };
      list.items.push((bullet ?? numbered)![1]);
    } else if (list) {
      list.items[list.items.length - 1] += ` ${line}`; // a wrapped list item
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks;
}

export const Markdown: React.FC<{ text: string; contacts?: MarkdownContacts; className?: string }> = ({
  text,
  contacts = {},
  className = '',
}) => (
  <div className={`space-y-3 text-[15px] leading-relaxed text-ink ${className}`}>
    {parse(fillContacts(text, contacts)).map((b, i) => {
      const key = `b${i}`;
      if (b.type === 'h') {
        if (b.level === 1) return <h2 key={key} className="pt-4 text-[24px] font-semibold text-ink">{inline(b.text, key)}</h2>;
        if (b.level === 2) return <h2 key={key} className="pt-4 text-[20px] font-semibold text-ink">{inline(b.text, key)}</h2>;
        return <h3 key={key} className="pt-2 text-[17px] font-semibold text-ink">{inline(b.text, key)}</h3>;
      }
      if (b.type === 'p') return <p key={key}>{inline(b.text, key)}</p>;
      const Tag = b.type;
      return (
        <Tag key={key} className={`${b.type === 'ul' ? 'list-disc' : 'list-decimal'} space-y-2 pl-5`}>
          {b.items.map((item, j) => (
            <li key={j}>{inline(item, `${key}-${j}`)}</li>
          ))}
        </Tag>
      );
    })}
  </div>
);
