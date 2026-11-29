import React, { useEffect, useRef, useState } from 'react';
import { GripVertical, Play, RotateCcw, Trash2 } from 'lucide-react';
import { Alert } from '../../components/ui/Field';
import { Skeleton } from '../../components/ui/Skeleton';
import type { AuctionDetail } from '../auctions/api';
import { MediaLightbox, Thumb } from '../media/MediaLightbox';
import { useDeleteMedia, useReorderMedia } from './api';
import {
  clearLocalOrder,
  localFileOf,
  previewOf,
  readLocalOrder,
  removeUpload,
  resolvedId,
  retryUpload,
  writeLocalOrder,
  type PendingUpload,
} from './uploads';

type Item = AuctionDetail['media'][number];

/** One tile: a file on the server, or one still on the phone. Both can be moved. */
interface Tile {
  key: string;
  kind: 'photo' | 'video';
  media?: Item;
  upload?: PendingUpload;
}

const LONG_PRESS_MS = 250;
const MOVE_TOLERANCE = 8;

interface Gesture {
  id: string;
  pointerId: number;
  x: number;
  y: number;
  timer: number | undefined;
  /** Mouse and the grip start at once; a finger on the tile has to hold still first. */
  immediate: boolean;
}

/**
 * Taken photos and videos (F2 step 3). Drag to reorder: grab the handle, or hold a tile for a
 * moment on a phone, then slide it (BR-12a). The first photo is the cover. A tap opens the
 * viewer; the handle also moves a tile with the arrow keys.
 *
 * Files still on the phone are in the same grid and move like the others (D-14: nothing waits
 * for the upload). Their order is kept on the device and sent to the server once every file in
 * it has arrived (upload id → media id).
 */
export const MediaGrid: React.FC<{ auction: AuctionDetail; pending?: PendingUpload[] }> = ({
  auction,
  pending = [],
}) => {
  const remove = useDeleteMedia(auction.id);
  const reorder = useReorderMedia(auction.id);
  const [viewerAt, setViewerAt] = useState<number | null>(null);
  const [dragOrder, setDragOrder] = useState<string[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [, setLocalVersion] = useState(0); // re-render after the local order changes
  const gesture = useRef<Gesture | null>(null);
  const dragging = useRef(false);
  const suppressClick = useRef(false);
  const grid = useRef<HTMLUListElement>(null);

  const serverOrder = auction.media.map((m) => m.id);
  const tiles = new Map<string, Tile>();
  for (const m of auction.media) tiles.set(m.id, { key: m.id, kind: m.kind, media: m });
  for (const u of pending) tiles.set(u.id, { key: u.id, kind: u.kind, upload: u });
  const defaultOrder = [...serverOrder, ...pending.map((u) => u.id)];

  // The seller's own order (kept on the device), then anything new in the usual order.
  const saved = (readLocalOrder(auction.id) ?? []).map(resolvedId).filter((id) => tiles.has(id));
  const baseOrder = [...new Set([...saved, ...defaultOrder])];
  const order = (dragOrder ?? baseOrder).filter((id) => tiles.has(id));
  const list = order.map((id) => tiles.get(id)).filter((t): t is Tile => Boolean(t));

  // What this phone took is shown from the phone (no download back from the server), and can be
  // opened even while the server is still processing it or it is not uploaded yet.
  const viewable: Item[] = list.flatMap((t): Item[] => {
    const file = localFileOf(t.key);
    if (t.media) {
      if (t.media.status === 'ready' || (t.media.status === 'processing' && file)) {
        return [file ? { ...t.media, url: file, thumb_url: previewOf(t.key) ?? t.media.thumb_url } : t.media];
      }
      return [];
    }
    if (!file) return [];
    return [{ id: t.key, kind: t.kind, status: 'ready', url: file, thumb_url: previewOf(t.key) ?? '' }];
  });
  const coverKey = list.find((t) => t.kind === 'photo' && t.media?.status !== 'failed' && t.upload?.state !== 'failed')?.key;
  const label = (t: Tile, i: number) => `${t.kind === 'video' ? 'Video' : 'Rasm'} ${i + 1}`;

  // While a tile is dragged with a finger, the page must not scroll.
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const block = (e: TouchEvent) => {
      if (dragging.current) e.preventDefault();
    };
    el.addEventListener('touchmove', block, { passive: false });
    return () => el.removeEventListener('touchmove', block);
  }, []);

  // A local order waits until every file in it is on the server, then goes there once.
  const pendingKey = pending.map((u) => u.id).join();
  const serverKey = serverOrder.join();
  useEffect(() => {
    const local = readLocalOrder(auction.id);
    if (!local || reorder.isPending) return;
    const ids = local.map(resolvedId);
    const stillOnPhone = new Set(pendingKey ? pendingKey.split(',') : []);
    if (ids.some((id) => stillOnPhone.has(id))) return;
    const onServer = serverKey ? serverKey.split(',') : [];
    const known = new Set(onServer);
    const next = [...new Set([...ids.filter((id) => known.has(id)), ...onServer])];
    clearLocalOrder(auction.id);
    if (next.join() !== serverKey) reorder.mutate(next);
  }, [auction.id, pendingKey, serverKey, reorder]);

  const commit = (next: string[]) => {
    const allOnServer = next.every((id) => tiles.get(id)?.media);
    if (allOnServer && pending.length === 0) {
      clearLocalOrder(auction.id);
      if (next.join() !== serverOrder.join()) reorder.mutate(next);
      return;
    }
    writeLocalOrder(auction.id, next);
    setLocalVersion((v) => v + 1);
  };

  const startDrag = (id: string) => {
    dragging.current = true;
    suppressClick.current = true;
    setDragId(id);
    setDragOrder(order);
    navigator.vibrate?.(10);
  };

  const endGesture = (save: boolean) => {
    const g = gesture.current;
    if (g?.timer) window.clearTimeout(g.timer);
    gesture.current = null;
    if (dragging.current && dragOrder && save) commit(dragOrder);
    dragging.current = false;
    setDragId(null);
    setDragOrder(null);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>, id: string, fromHandle: boolean) => {
    if (e.button !== 0 || reorder.isPending) return;
    suppressClick.current = false;
    const immediate = fromHandle || e.pointerType === 'mouse';
    const g: Gesture = { id, pointerId: e.pointerId, x: e.clientX, y: e.clientY, timer: undefined, immediate };
    gesture.current = g;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (fromHandle) startDrag(id);
    else if (!immediate) g.timer = window.setTimeout(() => startDrag(id), LONG_PRESS_MS);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const g = gesture.current;
    if (!g || g.pointerId !== e.pointerId) return;
    if (!dragging.current) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) <= MOVE_TOLERANCE) return;
      if (!g.immediate) {
        endGesture(false); // a finger that moves before the hold is a scroll, not a drag
        return;
      }
      startDrag(g.id);
    }
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-media-id]');
    const target = over?.dataset.mediaId;
    if (!target || target === g.id) return;
    setDragOrder((prev) => {
      const base = prev ?? order;
      const from = base.indexOf(g.id);
      const to = base.indexOf(target);
      if (from < 0 || to < 0) return base;
      const next = [...base];
      next.splice(from, 1);
      next.splice(to, 0, g.id);
      return next;
    });
  };

  const moveBy = (id: string, delta: number) => {
    const from = order.indexOf(id);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= order.length) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, id);
    commit(next);
  };

  const gestureHandlers = (id: string, fromHandle: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => onPointerDown(e, id, fromHandle),
    onPointerMove,
    onPointerUp: () => endGesture(true),
    onPointerCancel: () => endGesture(false),
  });

  if (list.length === 0) return null;

  return (
    <div className="space-y-2">
      <p className="text-[13px] text-ink-muted">
        Tartibni oʻzgartirish uchun faylni bosib turing va suring. Birinchi rasm eʼlon muqovasi boʻladi. Koʻrish uchun
        ustiga bosing.
      </p>
      {remove.isError && <Alert>{remove.error.message}</Alert>}
      {reorder.isError && <Alert>{reorder.error.message}</Alert>}
      <ul ref={grid} className="grid grid-cols-3 sm:grid-cols-4 gap-2" aria-label="Olingan fayllar">
        {list.map((t, i) => {
          const m = t.media;
          const u = t.upload;
          const src = previewOf(t.key);
          const failed = m?.status === 'failed' || u?.state === 'failed';
          const busy = m?.status === 'processing' || (u !== undefined && u.state !== 'failed');
          return (
            <li
              key={t.key}
              data-media-id={t.key}
              className={`relative aspect-square overflow-hidden rounded-xl border bg-page transition-transform ${t.key === dragId ? 'z-10 scale-105 border-brand shadow-lg ring-2 ring-brand' : 'border-line'}`}
            >
              <button
                type="button"
                {...gestureHandlers(t.key, false)}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false;
                    return;
                  }
                  const at = viewable.findIndex((v) => v.id === t.key);
                  if (at >= 0) setViewerAt(at);
                }}
                aria-label={`${label(t, i)}ni koʻrish`}
                style={{ WebkitTouchCallout: 'none' }}
                className="block h-full w-full select-none"
              >
                {src ? (
                  <img src={src} alt="" draggable={false} className="h-full w-full object-cover" />
                ) : m?.thumb_url ? (
                  <Thumb media={m} />
                ) : (
                  <Skeleton className="h-full w-full rounded-none" />
                )}
                {busy && (
                  <span aria-hidden="true" className="pointer-events-none absolute inset-0 animate-pulse bg-surface/25" />
                )}
                {t.kind === 'video' && (src || m?.thumb_url) && (
                  <Play className="absolute inset-0 m-auto h-7 w-7 fill-surface text-surface drop-shadow" aria-hidden="true" />
                )}
                {u && u.state !== 'failed' && <span className="sr-only">fonda yuborilmoqda</span>}
              </button>
              {t.key === coverKey && (
                <span className="pointer-events-none absolute bottom-1 left-1 rounded-md bg-ink/80 px-1.5 text-[13px] font-semibold text-surface">
                  Muqova
                </span>
              )}
              {failed && m && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-danger px-1 text-[13px] text-surface">
                  Xato
                </span>
              )}
              {failed && u && (
                <div className="absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-ink/70 p-1">
                  <p className="text-[13px] leading-tight text-surface">{u.error || 'Yuborib boʻlmadi.'}</p>
                  <button
                    type="button"
                    onClick={() => void retryUpload(u.id)}
                    aria-label={`${label(t, i)}ni qayta yuborish`}
                    className="flex min-h-touch items-center justify-center rounded-lg bg-surface text-ink"
                  >
                    <RotateCcw className="h-5 w-5" aria-hidden="true" />
                  </button>
                </div>
              )}
              <button
                type="button"
                {...gestureHandlers(t.key, true)}
                onKeyDown={(e) => {
                  const delta = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
                  if (delta) {
                    e.preventDefault();
                    moveBy(t.key, delta);
                  }
                }}
                aria-label={`${label(t, i)}ni koʻchirish. Chap yoki oʻng strelka tugmasini bosing.`}
                className="absolute left-0 top-0 flex min-h-touch min-w-touch cursor-grab touch-none items-start justify-start p-1 active:cursor-grabbing"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface/90 text-ink">
                  <GripVertical className="h-5 w-5" aria-hidden="true" />
                </span>
              </button>
              <button
                type="button"
                onClick={() => (m ? remove.mutate(m.id) : u && void removeUpload(u.id))}
                aria-label={`${label(t, i)}ni oʻchirish`}
                className="absolute right-0 top-0 flex min-h-touch min-w-touch items-start justify-end p-1"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface/90 text-danger">
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <MediaLightbox
        items={viewable}
        alt={auction.title || 'Eʼlon'}
        openAt={viewerAt}
        onClose={() => setViewerAt(null)}
      />
    </div>
  );
};
