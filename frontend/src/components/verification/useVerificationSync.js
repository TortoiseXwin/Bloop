import { useEffect, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authAPI } from '../../api';
import { refreshUser } from '../../utils/user';

export const VERIFICATION_QUERY_KEY = ['verification'];

// Single source of truth for verification status. The server decides (it recomputes from the DB on every read);
// this hook only caches it. Every component using it shares one query, so there is one request, not one per component.
//   - fresh for 30 s, then refetched on tab focus (e.g. after tapping the email link in another tab or app)
//   - 'bloop:verification-changed' (email page, OTP success) invalidates it immediately
//   - keyed per user so signing in as someone else never shows the previous account's status
//   - a failed refetch keeps the last known value instead of flipping the UI
export default function useVerificationSync(user, onUserUpdate) {
  const queryClient = useQueryClient();
  const userRef = useRef(user);
  const updateRef = useRef(onUserUpdate);
  userRef.current = user;
  updateRef.current = onUserUpdate;

  const isGuest = user?.is_guest || user?.account_type === 'guest';
  const userKey = user?.uuid || user?.id;

  const { data, refetch } = useQuery({
    queryKey: [...VERIFICATION_QUERY_KEY, userKey],
    queryFn: async () => (await authAPI.getVerificationStatus()).data,
    enabled: !!userKey && !isGuest,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  useEffect(() => {
    const invalidate = () => { void queryClient.invalidateQueries({ queryKey: VERIFICATION_QUERY_KEY }); };
    window.addEventListener('bloop:verification-changed', invalidate);
    return () => window.removeEventListener('bloop:verification-changed', invalidate);
  }, [queryClient]);

  // Mirror server truth into the app's user object so the rest of the UI (badges, gates) stays consistent
  useEffect(() => {
    const u = userRef.current;
    if (!data || !u) return;
    const genderVerified = !!data.gender_verified;
    if (!!u.email_verified !== data.email_verified || !!u.phone_verified !== data.phone_verified
      || u.verification_status !== data.status || !!u.gender_verified !== genderVerified) {
      // Re-read the whole user (state + storage) rather than patching these flags into the cached copy.
      void refreshUser();
    }
  }, [data]);

  const refresh = useCallback(async () => (await refetch()).data ?? null, [refetch]);

  return { verification: data ?? null, refresh };
}
