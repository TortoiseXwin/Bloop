import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useState } from 'react';

vi.mock('../api', () => ({ authAPI: { verify: vi.fn(), logout: vi.fn() } }));
vi.mock('../utils/socketManager', () => ({ connectSocket: vi.fn(), disconnectSocket: vi.fn() }));

import { authAPI } from '../api';
import { useAuthFlow } from './useAuthFlow';
import { needsOnboarding } from '../utils/user';

function useHarness() {
  const [user, setUser] = useState(null);
  return { user, flow: useAuthFlow(setUser) };
}

// Complexity is 12 You must be kidding
describe('useAuthFlow.handleAuth', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('opens onboarding right after login when the login response omitted onboarding_complete', async () => {
    authAPI.verify.mockResolvedValue({ data: { user: { id: 'u1', onboarding_complete: false } } });
    const { result } = renderHook(useHarness);

    act(() => { result.current.flow.handleAuth({ id: 'u1', name: 'A' }, null); });
    await waitFor(() => expect(needsOnboarding(result.current.user)).toBe(true));
    expect(result.current.user.name).toBe('A');
  });

  it('does not ask the server when the login response already says', () => {
    const { result } = renderHook(useHarness);
    act(() => { result.current.flow.handleAuth({ id: 'u1', onboarding_complete: false }, null); });
    expect(authAPI.verify).not.toHaveBeenCalled();
    expect(needsOnboarding(result.current.user)).toBe(true);
  });

  it('skips guests', () => {
    const { result } = renderHook(useHarness);
    act(() => { result.current.flow.handleAuth({ id: 'g1', account_type: 'guest' }, null); });
    expect(authAPI.verify).not.toHaveBeenCalled();
  });

  it('ignores a late verify answer for a different account', async () => {
    authAPI.verify.mockResolvedValue({ data: { user: { id: 'someone-else', onboarding_complete: false } } });
    const { result } = renderHook(useHarness);
    act(() => { result.current.flow.handleAuth({ id: 'u1' }, null); });
    await waitFor(() => expect(authAPI.verify).toHaveBeenCalled());
    expect(needsOnboarding(result.current.user)).toBe(false);
  });
});