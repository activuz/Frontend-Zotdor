import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/http';
import type { components } from '../../api/schema';
import type { AuctionDetail } from '../auctions/api';

export type DraftPatch = components['schemas']['PatchedDraftRequest'];
export type CaptureSession = components['schemas']['CaptureSessionOut'];
export type Media = components['schemas']['Media'];

/** Every step saves to the server, so the draft survives closing the page (F2). */
export function useSaveDraft(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (data: DraftPatch) => api<AuctionDetail>('PATCH', `/auctions/${id}`, data),
    onSuccess: (a) => client.setQueryData(['auction', id], a),
  });
}

export function useDeleteDraft(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('DELETE', `/auctions/${id}`),
    onSuccess: () => void client.invalidateQueries({ queryKey: ['me', 'auctions'] }),
  });
}

export function useDeleteMedia(auctionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (mediaId: string) => api<void>('DELETE', `/auctions/${auctionId}/media/${mediaId}`),
    // Optimistic: the tile goes at once; on error the server list comes back.
    onMutate: async (mediaId) => {
      const key = ['auction', auctionId];
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<AuctionDetail>(key);
      if (before) client.setQueryData<AuctionDetail>(key, { ...before, media: before.media.filter((m) => m.id !== mediaId) });
      return { before };
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.before) client.setQueryData(['auction', auctionId], ctx.before);
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['auction', auctionId] }),
  });
}

/**
 * Gallery order (BR-12a): the first photo is the cover. Optimistic, so a drag lands at once;
 * on error the server order comes back.
 */
export function useReorderMedia(auctionId: string) {
  const client = useQueryClient();
  const key = ['auction', auctionId];
  return useMutation({
    mutationFn: (ids: string[]) => api<AuctionDetail>('PUT', `/auctions/${auctionId}/media/order`, { ids }),
    onMutate: async (ids) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<AuctionDetail>(key);
      if (before) {
        const byId = new Map(before.media.map((m) => [m.id, m]));
        const media = ids.map((id) => byId.get(id)).filter((m): m is Media => Boolean(m));
        client.setQueryData<AuctionDetail>(key, { ...before, media });
      }
      return { before };
    },
    onError: (_e, _ids, ctx) => {
      if (ctx?.before) client.setQueryData(key, ctx.before);
      void client.invalidateQueries({ queryKey: key });
    },
    onSuccess: (a) => client.setQueryData(key, a),
  });
}
