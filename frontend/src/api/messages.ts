import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from './client';
import type { Conversation, Message, Page } from './types';

/** Everything about private messages is cached under this key. */
export const CONVERSATIONS_KEY = ['conversations'] as const;
export const inboxKey = [...CONVERSATIONS_KEY, 'inbox'] as const;
export const unreadKey = [...CONVERSATIONS_KEY, 'unread'] as const;
export const conversationKey = (id: string) => [...CONVERSATIONS_KEY, 'detail', id] as const;
export const messagesKey = (id: string) => [...CONVERSATIONS_KEY, 'messages', id] as const;

const INBOX_PAGE_SIZE = 20;
const MESSAGE_PAGE_SIZE = 30;

// There is no live connection: the page asks again every few seconds while it is on screen.
// (React Query pauses these timers while the browser tab is in the background.)
const CHAT_POLL_MS = 4_000;
const INBOX_POLL_MS = 10_000;
const UNREAD_POLL_MS = 15_000;

type MessageData = InfiniteData<Page<Message>, string | null>;

/** The number on the "Messages" link in the header. */
export function useUnreadCount() {
  return useQuery({
    queryKey: unreadKey,
    queryFn: () => api.get<{ unreadCount: number }>('/api/conversations/unread-count'),
    select: (data) => data.unreadCount,
    refetchInterval: UNREAD_POLL_MS,
  });
}

/** Your chats with messages, most recent first. */
export function useInbox() {
  return useInfiniteQuery({
    queryKey: inboxKey,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: String(INBOX_PAGE_SIZE) });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<Page<Conversation>>(`/api/conversations?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    refetchInterval: INBOX_POLL_MS,
  });
}

/** One chat: who it is with. A chat that is not yours fails with a 404 ApiError. */
export function useConversation(id: string) {
  return useQuery({
    queryKey: conversationKey(id),
    queryFn: () => api.get<{ conversation: Conversation }>(`/api/conversations/${id}`),
    select: (data) => data.conversation,
  });
}

/** Start (or find) your chat with someone, from their profile. */
export function useOpenConversation() {
  return useMutation({
    mutationFn: (username: string) =>
      api.put<{ conversation: Conversation }>(
        `/api/users/${encodeURIComponent(username)}/conversation`,
      ),
  });
}

function fetchMessages(id: string, cursor: string | null) {
  const query = new URLSearchParams({ limit: String(MESSAGE_PAGE_SIZE) });
  if (cursor) query.set('cursor', cursor);
  return api.get<Page<Message>>(`/api/conversations/${id}/messages?${query.toString()}`);
}

/**
 * Put messages we have not seen yet at the front of the cache (the API sends
 * newest first). Returns quietly when there is nothing new.
 *
 * `detectGap` is for polling: if a whole page of new messages arrived and none of
 * them is one we already have, some in between are missing, so start over instead.
 */
function addMessages(
  queryClient: QueryClient,
  id: string,
  incoming: Message[],
  detectGap: boolean,
) {
  const cached = queryClient.getQueryData<MessageData>(messagesKey(id));
  const first = cached?.pages[0];
  if (!cached || !first) return;

  const known = new Set(cached.pages.flatMap((page) => page.items.map((m) => m.id)));
  const added = incoming.filter((message) => !known.has(message.id));
  if (added.length === 0) return;

  if (detectGap && known.size > 0 && !incoming.some((message) => known.has(message.id))) {
    void queryClient.resetQueries({ queryKey: messagesKey(id), exact: true });
  } else {
    queryClient.setQueryData<MessageData>(messagesKey(id), {
      ...cached,
      pages: [{ ...first, items: [...added, ...first.items] }, ...cached.pages.slice(1)],
    });
  }

  // The inbox preview and the unread badge are out of date now.
  void queryClient.invalidateQueries({ queryKey: inboxKey });
  void queryClient.invalidateQueries({ queryKey: unreadKey });
}

/**
 * A chat's messages, newest first, with older ones loaded on request. New messages
 * are picked up by a small poll that only asks for the newest page.
 */
export function useMessages(id: string) {
  const queryClient = useQueryClient();

  const messages = useInfiniteQuery({
    queryKey: messagesKey(id),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => fetchMessages(id, pageParam),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    // The poll below keeps it current, so there is no need to refetch every page.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

  useQuery({
    queryKey: [...messagesKey(id), 'latest'],
    enabled: messages.isSuccess,
    refetchInterval: CHAT_POLL_MS,
    refetchOnMount: 'always',
    staleTime: 0,
    queryFn: async () => {
      const latest = await fetchMessages(id, null);
      addMessages(queryClient, id, latest.items, true);
      return latest.items.length;
    },
  });

  return messages;
}

/** Send a message. It joins the chat at once and the inbox is refreshed. */
export function useSendMessage(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (text: string) =>
      api.post<{ message: Message }>(`/api/conversations/${id}/messages`, { text }),
    onSuccess: ({ message }) => {
      addMessages(queryClient, id, [message], false);
      void queryClient.invalidateQueries({ queryKey: conversationKey(id) });
    },
  });
}

/** Tell the server you have read this chat, so the badge and the inbox clear. */
export function useMarkRead(id: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.post<void>(`/api/conversations/${id}/read`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: unreadKey });
      void queryClient.invalidateQueries({ queryKey: inboxKey });
      void queryClient.invalidateQueries({ queryKey: conversationKey(id) });
    },
  });
}
