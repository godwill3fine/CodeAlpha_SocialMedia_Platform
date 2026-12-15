import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from './client';
import { ME_KEY } from './queryClient';
import type { User } from './types';

/**
 * The signed-in user. `data` is a User, `null` when signed out, and undefined
 * while the first check is running.
 */
export function useCurrentUser() {
  return useQuery({
    queryKey: ME_KEY,
    staleTime: 60_000,
    queryFn: async (): Promise<User | null> => {
      try {
        const { user } = await api.get<{ user: User }>('/api/me');
        return user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });
}

/** Forget everything cached for the previous user, then remember the new state. */
function setSession(queryClient: QueryClient, user: User | null) {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_KEY[0] });
  queryClient.setQueryData(ME_KEY, user);
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      api.post<{ user: User }>('/api/auth/login', input),
    onSuccess: ({ user }) => setSession(queryClient, user),
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { username: string; email: string; password: string }) =>
      api.post<{ user: User }>('/api/auth/register', input),
    // Registering also signs the user in.
    onSuccess: ({ user }) => setSession(queryClient, user),
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<void>('/api/auth/logout'),
    onSuccess: () => setSession(queryClient, null),
  });
}
