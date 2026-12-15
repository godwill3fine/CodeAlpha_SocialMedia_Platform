import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './client';

/** Cache key for the signed-in user. `null` means "known to be signed out". */
export const ME_KEY = ['me'] as const;

/** Every cached profile lives under this key. */
export const PROFILES_KEY = ['profiles'] as const;

/**
 * Any request answered with 401 means the session ended (for example it
 * expired). Mark the user as signed out and the route guard sends them to log in.
 */
function handleUnauthorized(error: unknown) {
  if (error instanceof ApiError && error.status === 401) {
    queryClient.setQueryData(ME_KEY, null);
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleUnauthorized }),
  mutationCache: new MutationCache({ onError: handleUnauthorized }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Retrying a 4xx would only repeat the same refusal.
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) &&
        failureCount < 2,
    },
  },
});
