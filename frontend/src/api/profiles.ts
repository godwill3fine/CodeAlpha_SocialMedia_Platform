import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ME_KEY, PROFILES_KEY } from './queryClient';
import { api } from './client';
import { POSTS_KEY } from './posts';
import type { FollowState, PostPage, Profile, User } from './types';

export const profileKey = (username: string) => [...PROFILES_KEY, username] as const;
export const userPostsKey = (username: string) => [...POSTS_KEY, 'user', username] as const;

const PROFILE_POSTS_PAGE_SIZE = 20;

/** R2: someone's profile with counts. An unknown username fails with a 404 ApiError. */
export function useProfile(username: string) {
  return useQuery({
    queryKey: profileKey(username),
    queryFn: () => api.get<{ profile: Profile }>(`/api/users/${encodeURIComponent(username)}`),
    select: (data) => data.profile,
  });
}

/** R2: that person's posts, newest first, one page at a time. */
export function useUserPosts(username: string) {
  return useInfiniteQuery({
    queryKey: userPostsKey(username),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ limit: String(PROFILE_POSTS_PAGE_SIZE) });
      if (pageParam) query.set('cursor', pageParam);
      return api.get<PostPage>(
        `/api/users/${encodeURIComponent(username)}/posts?${query.toString()}`,
      );
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });
}

/** R7: follow or unfollow. The button changes once the server answers, with its own counts. */
export function useToggleFollow(profile: Profile) {
  const queryClient = useQueryClient();
  const path = `/api/users/${encodeURIComponent(profile.username)}/follow`;

  return useMutation({
    mutationFn: () =>
      profile.followedByMe ? api.delete<FollowState>(path) : api.put<FollowState>(path),
    onSuccess: (state) => {
      queryClient.setQueryData<{ profile: Profile }>(profileKey(profile.username), (cached) =>
        cached
          ? {
              profile: {
                ...cached.profile,
                followedByMe: state.following,
                followerCount: state.followerCount,
              },
            }
          : cached,
      );
    },
  });
}

/** R2: change your own display name, bio or photo. Only what changed is sent. */
export function useUpdateProfile(username: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      displayName,
      bio,
      photo,
      removePhoto,
    }: {
      displayName?: string;
      bio?: string;
      photo?: File | null;
      removePhoto?: boolean;
    }) => {
      const form = new FormData();
      if (displayName !== undefined) form.append('displayName', displayName);
      if (bio !== undefined) form.append('bio', bio);
      if (photo) form.append('photo', photo);
      else if (removePhoto) form.append('removePhoto', 'true');
      return api.patch<{ profile: Profile }>('/api/me/profile', form);
    },
    onSuccess: ({ profile }) => {
      queryClient.setQueryData(profileKey(username), { profile });
      // The header shows your name and photo, so keep your own account in step.
      queryClient.setQueryData<User | null>(ME_KEY, (me) =>
        me
          ? {
              ...me,
              displayName: profile.displayName,
              bio: profile.bio,
              photoUrl: profile.photoUrl,
            }
          : me,
      );
      // Posts and comments carry the author's name and photo, so reload them.
      void queryClient.invalidateQueries({ queryKey: POSTS_KEY });
      void queryClient.invalidateQueries({ queryKey: ['comments'] });
    },
  });
}
