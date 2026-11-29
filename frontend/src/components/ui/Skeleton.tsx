import React from 'react';
import { SearchX } from 'lucide-react';

/**
 * Placeholders shaped like the content that is coming (like YouTube or Instagram), so the page
 * keeps its layout while loading instead of jumping from a text line to the real content.
 */
export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span aria-hidden="true" className={`block animate-pulse rounded-lg bg-line ${className}`} />
);

const Status: React.FC<{ label: string }> = ({ label }) => (
  <span role="status" className="sr-only">
    {label}
  </span>
);

/** Same box as AuctionCard: 4:3 cover, title, two lines of facts, price. */
export const CardSkeleton: React.FC = () => (
  <div aria-hidden="true" className="flex w-full flex-col overflow-hidden rounded-2xl border border-line bg-surface">
    <Skeleton className="aspect-[4/3] w-full rounded-none" />
    <div className="space-y-2 p-3">
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="mt-1 h-6 w-1/2" />
    </div>
  </div>
);

const GRID = 'grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3';

/**
 * One row of placeholder cards for every screen width: 1 on a phone, 2 on a wide phone,
 * 3 on a tablet, 4 on a computer (the columns of AuctionGrid). Extra cards only on wide screens.
 */
const ROW_VISIBILITY = ['flex', 'hidden min-[420px]:flex', 'hidden md:flex', 'hidden lg:flex'];
const visibility = (i: number) => ROW_VISIBILITY[i] ?? 'hidden lg:flex';

/** Same grid as AuctionGrid, one row on every screen. */
export const CardGridSkeleton: React.FC<{ count?: number; label?: string }> = ({ count = 4, label = 'Yuklanmoqda' }) => (
  <div>
    <Status label={label} />
    <ul className={GRID}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className={visibility(i)}>
          <CardSkeleton />
        </li>
      ))}
    </ul>
  </div>
);

/**
 * "Nothing found" in exactly the space the loading skeleton took (same grid, same row of cards,
 * kept invisible underneath), so the page does not jump when an empty answer arrives.
 */
export const CardGridEmpty: React.FC<{ count?: number; title: string; text?: string }> = ({ count = 4, title, text }) => (
  <div className="relative">
    <ul aria-hidden="true" className={`invisible ${GRID}`}>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className={visibility(i)}>
          <CardSkeleton />
        </li>
      ))}
    </ul>
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-surface p-6 text-center">
      <SearchX className="h-16 w-16 text-ink-muted" aria-hidden="true" />
      <p className="text-[17px] font-semibold text-ink">{title}</p>
      {text && <p className="text-[15px] text-ink-muted">{text}</p>}
    </div>
  </div>
);

/** Rows of a list (bids, notifications, wallet entries, my auctions). */
export const ListSkeleton: React.FC<{ rows?: number; label?: string }> = ({ rows = 5, label = 'Yuklanmoqda' }) => (
  <div>
    <Status label={label} />
    <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-center gap-3 p-3">
          <Skeleton className="h-12 w-12 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
          </div>
        </li>
      ))}
    </ul>
  </div>
);

/** The auction page: gallery, title and facts, the bid panel beside it on wide screens. */
export const AuctionSkeleton: React.FC = () => (
  <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
    <Status label="Auksion yuklanmoqda" />
    <div className="space-y-5 min-w-0">
      <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
      <div className="space-y-3">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-5 w-1/2" />
        <div className="grid grid-cols-2 gap-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      </div>
    </div>
    <div className="mt-5 lg:mt-0 space-y-3 rounded-2xl border border-line bg-surface p-4">
      <Skeleton className="h-6 w-1/2" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-12 w-full rounded-xl" />
    </div>
  </div>
);

/** Any other page: a heading and a few blocks of text. */
export const PageSkeleton: React.FC<{ label?: string }> = ({ label = 'Yuklanmoqda' }) => (
  <div className="mx-auto max-w-xl space-y-4 py-4">
    <Status label={label} />
    <Skeleton className="h-8 w-2/3" />
    <Skeleton className="h-4 w-full" />
    <Skeleton className="h-4 w-5/6" />
    <Skeleton className="h-28 w-full rounded-2xl" />
    <Skeleton className="h-12 w-full rounded-xl" />
  </div>
);
