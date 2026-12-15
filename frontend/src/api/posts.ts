import {
  type InfiniteData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from './client';
import { PROFILES_KEY } from './queryClient';
import type { LikeState, Post, PostPage } from './types';

/** Every cached list or page of posts lives under this key, so one call can update them all. */
export const POSTS_KEY = ['posts'] as const;
export const FEED_KEY = [...POSTS_KEY, 'feed'] as const;

export const postKey = (postId: string) => [...POSTS_KEY, 'detail', postId] as const;

const FEED_PAGE_SIZE = 20;

type FeedData = InfiniteData<PostPage, string | null>;

/** The global feed, newest first, loaded one page at a time (R4). */
export function useFeed() {
  return useInfiniteQuery({
    queryKey: FEED_KEY,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: String(FEED_PAGE_SIZE) });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<PostPage>(`/api/posts?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

// ---------------------------------------------------------------------------
// Keeping every cached copy of a post in step
// ---------------------------------------------------------------------------

function isInfiniteData(value: unknown): value is InfiniteData<PostPage, string | null> {
  return typeof value === 'object' && value !== null && 'pages' in value;
}

function isPostResult(value: unknown): value is { post: Post } {
  return typeof value === 'object' && value !== null && 'post' in value;
}

/** Apply a change to one post wherever it is cached: in feed pages and on a post's own page. */
export function patchPost(queryClient: QueryClient, postId: string, change: (post: Post) => Post) {
  queryClient.setQueriesData({ queryKey: POSTS_KEY }, (cached: unknown) => {
    if (isInfiniteData(cached)) {
      return {
        ...cached,
        pages: cached.pages.map((page) => ({
          ...page,
          items: page.items.map((post) => (post.id === postId ? change(post) : post)),
        })),
      };
    }
    if (isPostResult(cached) && cached.post.id === postId) {
      return { ...cached, post: change(cached.post) };
    }
    return cached;
  });
}

// ---------------------------------------------------------------------------
// Creating a post
// ---------------------------------------------------------------------------

/** R3: publish a post, with an optional photo. */
export function useCreatePost() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ text, photo }: { text: string; photo: File | null }) => {
      const form = new FormData();
      form.append('text', text);
      if (photo) form.append('photo', photo);
      return api.post<{ post: Post }>('/api/posts', form);
    },
    onSuccess: ({ post }) => {
      // Put it at the top of the feed straight away. The posts already on screen do not move.
      const cached = queryClient.getQueryData<FeedData>(FEED_KEY);
      const first = cached?.pages[0];
      if (cached && first) {
        queryClient.setQueryData<FeedData>(FEED_KEY, {
          ...cached,
          pages: [{ ...first, items: [post, ...first.items] }, ...cached.pages.slice(1)],
        });
      } else {
        void queryClient.invalidateQueries({ queryKey: FEED_KEY });
      }
      // Profile lists include this post too; refetch them the next time they are shown.
      void queryClient.invalidateQueries({ queryKey: [...POSTS_KEY, 'user'] });
      // Their post count changed too.
      void queryClient.invalidateQueries({ queryKey: PROFILES_KEY });
    },
  });
}

// ---------------------------------------------------------------------------
// Liking
// ---------------------------------------------------------------------------

/** R6: like or unlike. The heart changes at once and is corrected if the server disagrees. */
export function useToggleLike() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ post }: { post: Post }) =>
      post.likedByMe
        ? api.delete<LikeState>(`/api/posts/${post.id}/like`)
        : api.put<LikeState>(`/api/posts/${post.id}/like`),

    onMutate: async ({ post }) => {
      await queryClient.cancelQueries({ queryKey: POSTS_KEY });
      const snapshot = queryClient.getQueriesData<unknown>({ queryKey: POSTS_KEY });
      patchPost(queryClient, post.id, (current) => ({
        ...current,
        likedByMe: !current.likedByMe,
        likeCount: current.likeCount + (current.likedByMe ? -1 : 1),
      }));
      return { snapshot };
    },

    onError: (_error, _variables, context) => {
      for (const [key, data] of context?.snapshot ?? []) queryClient.setQueryData(key, data);
    },

    // Whatever happened, show the server's own numbers.
    onSuccess: (state, { post }) => {
      patchPost(queryClient, post.id, (current) => ({
        ...current,
        likedByMe: state.liked,
        likeCount: state.likeCount,
      }));
    },
  });
}

// ---------------------------------------------------------------------------
// One post: open, edit, delete
// ---------------------------------------------------------------------------

/** R3: open one post. A deleted or unknown post fails with a 404 ApiError. */
export function usePost(postId: string) {
  return useQuery({
    queryKey: postKey(postId),
    queryFn: () => api.get<{ post: Post }>(`/api/posts/${postId}`),
    select: (data) => data.post,
  });
}

/** R3: change the text and keep, replace or remove the photo (author only). */
export function useUpdatePost(postId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      text,
      photo,
      removePhoto,
    }: {
      text: string;
      photo: File | null;
      removePhoto: boolean;
    }) => {
      const form = new FormData();
      form.append('text', text);
      if (photo) form.append('photo', photo);
      else if (removePhoto) form.append('removePhoto', 'true');
      return api.patch<{ post: Post }>(`/api/posts/${postId}`, form);
    },
    // Replace the post everywhere it is cached: the feed, profile lists and its own page.
    onSuccess: ({ post }) => patchPost(queryClient, post.id, () => post),
  });
}

/** R3: delete a post with its comments and likes (author only). */
export function useDeletePost(postId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.delete<void>(`/api/posts/${postId}`),
    onSuccess: () => {
      queryClient.setQueriesData({ queryKey: POSTS_KEY }, (cached: unknown) =>
        isInfiniteData(cached)
          ? {
              ...cached,
              pages: cached.pages.map((page) => ({
                ...page,
                items: page.items.filter((post) => post.id !== postId),
              })),
            }
          : cached,
      );
      void queryClient.invalidateQueries({ queryKey: PROFILES_KEY });
      // Mark the post's own copies out of date without fetching them (the post is gone).
      void queryClient.invalidateQueries({ queryKey: postKey(postId), refetchType: 'none' });
      void queryClient.invalidateQueries({ queryKey: ['comments', postId], refetchType: 'none' });
    },
  });
}
