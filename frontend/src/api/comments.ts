import {
  type InfiniteData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { ApiError, api } from './client';
import { patchPost } from './posts';
import type { Comment, Page } from './types';

export const commentsKey = (postId: string) => ['comments', postId] as const;

const COMMENT_PAGE_SIZE = 20;

type CommentData = InfiniteData<Page<Comment>, string | null>;

/** R5: a post's comments, oldest first, one page at a time. */
export function useComments(postId: string) {
  return useInfiniteQuery({
    queryKey: commentsKey(postId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: String(COMMENT_PAGE_SIZE) });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<Page<Comment>>(`/api/posts/${postId}/comments?${query.toString()}`);
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** R5: add a comment. It joins the end of the list once the last page is loaded. */
export function useAddComment(postId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (text: string) =>
      api.post<{ comment: Comment }>(`/api/posts/${postId}/comments`, { text }),
    onSuccess: ({ comment }) => {
      const cached = queryClient.getQueryData<CommentData>(commentsKey(postId));
      const last = cached?.pages[cached.pages.length - 1];
      // With more pages still to load, the new comment belongs after them, so leave the list alone.
      if (cached && last && last.nextCursor === null) {
        queryClient.setQueryData<CommentData>(commentsKey(postId), {
          ...cached,
          pages: [
            ...cached.pages.slice(0, -1),
            { ...last, items: [...last.items, comment] },
          ],
        });
      }
      patchPost(queryClient, postId, (post) => ({ ...post, commentCount: post.commentCount + 1 }));
    },
  });
}

/** R5: delete your own comment. */
export function useDeleteComment(postId: string) {
  const queryClient = useQueryClient();

  function removeFromList(commentId: string) {
    queryClient.setQueryData<CommentData>(commentsKey(postId), (cached) =>
      cached
        ? {
            ...cached,
            pages: cached.pages.map((page) => ({
              ...page,
              items: page.items.filter((comment) => comment.id !== commentId),
            })),
          }
        : cached,
    );
  }

  return useMutation({
    mutationFn: (commentId: string) => api.delete<void>(`/api/comments/${commentId}`),
    onSuccess: (_result, commentId) => {
      removeFromList(commentId);
      patchPost(queryClient, postId, (post) => ({
        ...post,
        commentCount: Math.max(0, post.commentCount - 1),
      }));
    },
    onError: (error, commentId) => {
      // Already deleted elsewhere: it should not stay on screen.
      if (error instanceof ApiError && error.status === 404) removeFromList(commentId);
    },
  });
}
