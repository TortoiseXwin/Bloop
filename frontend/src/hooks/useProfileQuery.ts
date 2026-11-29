import { useQuery, UseQueryOptions } from '@tanstack/react-query';
import { profileAPI } from '../api';
import type { UserProfile } from '../types/api';

export const PROFILE_QUERY_KEY = ['profile', 'me'] as const;

export function useProfileQuery(options: Partial<UseQueryOptions<UserProfile>> = {}) {
  return useQuery<UserProfile>({
    queryKey: PROFILE_QUERY_KEY,
    queryFn: () =>
      profileAPI.getProfile().then((r: { data: { profile?: UserProfile } & UserProfile }) =>
        r.data?.profile ?? r.data
      ),
    staleTime: 2 * 60_000,
    enabled: !!localStorage.getItem('user'),
    ...options,
  });
}