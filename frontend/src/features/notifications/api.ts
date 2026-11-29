import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { api, paramOf, query } from '../../api/http';
import type { components } from '../../api/schema';

export type Notification = components['schemas']['Notification'];
type Page = components['schemas']['PaginatedNotificationList'];

export function useNotifications() {
  return useInfiniteQuery({
    queryKey: ['notifications'],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => api<Page>('GET', `/notifications${query({ cursor: pageParam })}`),
    getNextPageParam: (last) => paramOf(last.next, 'cursor'),
  });
}

export function useUnreadCount(enabled: boolean) {
  return useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => api<components['schemas']['UnreadCount']>('GET', '/notifications/unread-count'),
    enabled,
    refetchInterval: 60_000,
  });
}

/** Without ids marks everything as read. */
export function useMarkRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids?: number[]) => api<void>('POST', '/notifications/read', ids ? { ids } : {}),
    // Optimistic: items turn read and the badge drops at once; the server state follows.
    onMutate: async (ids) => {
      await client.cancelQueries({ queryKey: ['notifications'] });
      const now = new Date().toISOString();
      const hit = (n: Notification) => !n.read_at && (!ids || ids.includes(n.id));
      let changed = 0;
      client.setQueryData<InfiniteData<Page>>(['notifications'], (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((p) => ({
                ...p,
                results: p.results.map((n) => {
                  if (!hit(n)) return n;
                  changed += 1;
                  return { ...n, read_at: now };
                }),
              })),
            }
          : data,
      );
      client.setQueryData<components['schemas']['UnreadCount']>(['notifications', 'unread'], (c) =>
        c ? { ...c, count: ids ? Math.max(0, c.count - changed) : 0 } : c,
      );
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
