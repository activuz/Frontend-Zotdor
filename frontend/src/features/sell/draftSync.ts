import { useEffect, useSyncExternalStore } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../api/http';
import type { AuctionDetail } from '../auctions/api';
import type { DraftPatch } from './api';

/**
 * The sell wizard never waits for the server (F2, docs/ARCHITECTURE.md D-14).
 *
 * Everything the seller does is kept on the device first (localStorage) and shown at once;
 * the server gets it in the background, in order:
 *   1. create the draft (the id is chosen here, so the wizard opens immediately),
 *   2. the steps' values (PATCH),
 *   3. "Eʼlon qilish" (POST /submit-request): the server submits once the files are in.
 * A rejected request stays on the device with the server's message, so nothing is lost.
 * Pending work is resumed whenever the app starts (useDraftResume) or comes back online.
 */

export type DraftStep = 'details' | 'time' | 'review';

interface Pending {
  create: DraftPatch | null;
  patch: DraftPatch;
  /** order: the gallery order chosen on the phone (media ids or upload ids = client_id). */
  submit: { photos: number; videos: number; order?: string[] } | null;
  step: DraftStep;
  error: string;
  version: number;
}

export interface DraftSyncState {
  /** A request is in flight right now. */
  saving: boolean;
  creating: boolean;
  submitting: boolean;
  error: string;
  step: DraftStep | null;
}

const PREFIX = 'zotdor-draft-';
const KEY = (id: string) => `${PREFIX}${id}`;
const IDLE: DraftSyncState = { saving: false, creating: false, submitting: false, error: '', step: null };
const states = new Map<string, DraftSyncState>();
const listeners = new Set<() => void>();
const flights = new Map<string, Promise<void>>();
let client: QueryClient | null = null;

function read(id: string): Pending | null {
  try {
    const raw = localStorage.getItem(KEY(id));
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<Pending>;
    return {
      create: p.create ?? null,
      patch: p.patch ?? {},
      submit: p.submit ?? null,
      step: p.step ?? 'details',
      error: p.error ?? '',
      version: p.version ?? 0,
    };
  } catch {
    return null;
  }
}

const hasPatch = (p: Pending) => Object.keys(p.patch).length > 0;

function write(id: string, value: Pending | null) {
  try {
    if (value && (value.create || value.submit || hasPatch(value))) {
      localStorage.setItem(KEY(id), JSON.stringify(value));
    } else {
      localStorage.removeItem(KEY(id));
    }
  } catch {
    // Storage full or disabled: the request in flight still carries the values.
  }
  publish(id);
}

function stateOf(p: Pending | null, saving: boolean): DraftSyncState {
  if (!p) return { ...IDLE, saving };
  return {
    saving,
    creating: Boolean(p.create),
    submitting: Boolean(p.submit),
    error: p.error,
    step: p.error ? p.step : null,
  };
}

function publish(id: string, saving = flights.has(id)) {
  states.set(id, stateOf(read(id), saving));
  listeners.forEach((l) => l());
}

function isFinal(e: unknown): e is ApiError {
  return e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;
}

function update(id: string, change: (p: Pending) => Pending) {
  const p = read(id);
  if (p) write(id, change(p));
}

async function send(id: string): Promise<void> {
  for (;;) {
    const p = read(id);
    if (!p || p.error) return;
    try {
      if (p.create) {
        const saved = await api<AuctionDetail>('POST', '/auctions', { ...p.create, ...p.patch, id });
        update(id, (now) => ({ ...now, create: null, patch: now.version === p.version ? {} : now.patch }));
        client?.setQueryData(['auction', id], saved);
      } else if (hasPatch(p)) {
        const saved = await api<AuctionDetail>('PATCH', `/auctions/${id}`, p.patch);
        update(id, (now) => (now.version === p.version ? { ...now, patch: {} } : now));
        if (read(id)?.version === p.version || !read(id)) client?.setQueryData(['auction', id], saved);
      } else if (p.submit) {
        const saved = await api<AuctionDetail>('POST', `/auctions/${id}/submit-request`, p.submit);
        update(id, (now) => ({ ...now, submit: null }));
        client?.setQueryData(['auction', id], saved);
        void client?.invalidateQueries({ queryKey: ['me', 'auctions'] });
      } else {
        return;
      }
    } catch (e) {
      if (isFinal(e)) {
        const stepOfError: DraftStep = p.create || hasPatch(p) ? p.step : 'review';
        update(id, (now) => ({ ...now, error: e.message, step: stepOfError }));
        return;
      }
      // Offline or server trouble: try again soon; everything stays on the device meanwhile.
      window.setTimeout(() => void flushDraft(id).catch(() => undefined), 10_000);
      throw e;
    }
  }
}

/** Send what is still on the device; resolves when the server has all of it. */
export function flushDraft(id: string): Promise<void> {
  let flight = flights.get(id);
  if (!flight) {
    flight = send(id).finally(() => {
      flights.delete(id);
      publish(id, false);
    });
    flights.set(id, flight);
    publish(id, true);
  }
  return flight;
}

/** A new draft: usable at once, created on the server in the background. */
export function startDraft(queryClient: QueryClient, id: string, initial: DraftPatch, placeholder: AuctionDetail) {
  client = queryClient;
  queryClient.setQueryData(['auction', id], placeholder);
  write(id, { create: initial, patch: {}, submit: null, step: 'details', error: '', version: 1 });
  void flushDraft(id).catch(() => undefined);
}

/**
 * Save a step: show `optimistic` at once, keep `patch` on the device, send it in the background.
 * A fresh save of a step clears that step's earlier error.
 */
export function saveDraftLater(
  queryClient: QueryClient,
  id: string,
  step: DraftStep,
  patch: DraftPatch,
  optimistic: Partial<AuctionDetail>,
) {
  client = queryClient;
  const before = read(id);
  queryClient.setQueryData<AuctionDetail>(['auction', id], (a) => (a ? { ...a, ...optimistic } : a));
  write(id, {
    create: before?.create ?? null,
    patch: { ...(before?.patch ?? {}), ...patch },
    submit: before?.submit ?? null,
    step,
    error: before && before.step !== step ? before.error : '',
    version: (before?.version ?? 0) + 1,
  });
  void flushDraft(id).catch(() => undefined);
}

/** "Eʼlon qilish": queued like everything else; the server submits when the files are in. */
export function submitLater(
  queryClient: QueryClient,
  id: string,
  photos: number,
  videos: number,
  order?: string[],
) {
  client = queryClient;
  const before = read(id);
  queryClient.setQueryData<AuctionDetail>(['auction', id], (a) =>
    a && a.owner ? { ...a, owner: { ...a.owner, submit_requested_at: new Date().toISOString() } } : a,
  );
  write(id, {
    create: before?.create ?? null,
    patch: before?.patch ?? {},
    submit: order?.length ? { photos, videos, order } : { photos, videos },
    step: before?.step ?? 'review',
    error: '',
    version: (before?.version ?? 0) + 1,
  });
  void flushDraft(id).catch(() => undefined);
}

/** Take back a queued "Eʼlon qilish" (on the device and on the server). */
export async function cancelSubmit(queryClient: QueryClient, id: string): Promise<void> {
  const local = read(id);
  update(id, (now) => ({ ...now, submit: null, error: '' }));
  queryClient.setQueryData<AuctionDetail>(['auction', id], (a) =>
    a && a.owner ? { ...a, owner: { ...a.owner, submit_requested_at: null } } : a,
  );
  if (local?.create) return; // never reached the server
  const saved = await api<AuctionDetail>('DELETE', `/auctions/${id}/submit-request`);
  queryClient.setQueryData(['auction', id], saved);
}

/** Forget a draft that never reached the server. False if the server has it (delete there). */
export function discardLocalDraft(id: string): boolean {
  const p = read(id);
  if (!p?.create) return false;
  write(id, null);
  client?.removeQueries({ queryKey: ['auction', id] });
  return true;
}

/** Values not yet accepted by the server (kept after a reload or a rejected save). */
export function pendingPatch(id: string): DraftPatch | null {
  const p = read(id);
  return p ? { ...(p.create ?? {}), ...p.patch } : null;
}

export function useDraftSync(id: string): DraftSyncState {
  const queryClient = useQueryClient();
  useEffect(() => {
    client = queryClient;
    if (read(id)) void flushDraft(id).catch(() => undefined);
  }, [id, queryClient]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => {
      let s = states.get(id);
      if (!s) {
        s = stateOf(read(id), false);
        states.set(id, s);
      }
      return s;
    },
  );
}

/** App start and back online: send every draft still waiting on this device. */
export function useDraftResume() {
  const queryClient = useQueryClient();
  useEffect(() => {
    client = queryClient;
    const resume = () => {
      try {
        const ids: string[] = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (key?.startsWith(PREFIX)) ids.push(key.slice(PREFIX.length));
        }
        ids.forEach((id) => void flushDraft(id).catch(() => undefined));
      } catch {
        // Storage disabled: nothing was kept.
      }
    };
    resume();
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, [queryClient]);
}
