import { useState } from 'react';
import { authAPI } from '../api';
import { connectSocket, disconnectSocket } from '../utils/socketManager';
import { refreshUser, invalidateUserRefreshes, replaceStoredUser } from '../utils/user';

// Follow state now lives server-side (FollowContext). One-time cleanup of the old
// per-device cache so stale hearts can't resurface; also cleared on logout.
const LEGACY_FOLLOWED_KEY = 'bloop:followed';
try { localStorage.removeItem(LEGACY_FOLLOWED_KEY); } catch { /* storage unavailable */ }

// Complexity is 19.2 You must be kidding
export function useAuthFlow(setUser) {
  const [currentView, setCurrentView] = useState('welcome');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [initialSignInMode, setInitialSignInMode] = useState('signup');

  const handleSelectCategory = (category) => {
    setSelectedCategory(category);
    setInitialSignInMode('signup');
    setCurrentView('signin');
  };

  const handleSignIn = () => {
    setSelectedCategory(null);
    setInitialSignInMode('login');
    setCurrentView('signin');
  };

  const [needsGuestLocality, setNeedsGuestLocality] = useState(false);

  // Complexity is 6 It's time to do something...
  const handleAuth = (userData, _category, opts = {}) => {
    const isGuest = userData.is_guest || userData.account_type === 'guest';
    sessionStorage.setItem('just_authenticated', isGuest ? 'guest' : '1');
    connectSocket(userData.id);
    setUser(userData);
    // Safety net: if a login response didn't say whether onboarding is done, ask the server now so an
    // unfinished wizard opens immediately instead of after the next reload.
    if (!isGuest && typeof userData.onboarding_complete !== 'boolean') {
      void refreshUser();
    }
    if (opts.needsGuestLocality) {
      setNeedsGuestLocality(true);
    }
    // If converting from a guest session, stay on whatever view the user was on
    // (opts.restoreView was set by GuestSignupModal before conversion)
    setCurrentView(opts.restoreView ?? null);
  };

  // Complexity is 4.1 Everything is cool!
  const handleOnboardingComplete = (updatedUser) => {
    if (!updatedUser) return;
    setUser(updatedUser);
    // Gender (and with it payer vs earner) is first set here. Re-read the whole user from the server
    // (replaces state and storage) instead of patching fields into the pre-onboarding copy.
    refreshUser().then((fresh) => { if (!fresh) replaceStoredUser(updatedUser); }); // Promises must be awaited, end with a call to .catch, end with a call to .then
  };

  const handleGuestLocalityComplete = () => {
    setNeedsGuestLocality(false);
  };

  const handleBackToWelcome = () => {
    setCurrentView('welcome');
    setSelectedCategory(null);
  };

    // Complexity is 4 Everything is cool!
  const handleLogout = async () => {
    disconnectSocket();
    invalidateUserRefreshes();
    try { await authAPI.logout(); } catch (e) { console.error('[logout] server logout failed (local session cleared anyway):', e?.message || e); }
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('loginTime');
    localStorage.removeItem('bloop:liveStart');
    localStorage.removeItem('earner_online');
    localStorage.removeItem(LEGACY_FOLLOWED_KEY);
    setUser(null);
    setCurrentView('welcome');
    setSelectedCategory(null);
  };

  return {
    currentView,
    selectedCategory,
    initialSignInMode,
    handleSelectCategory,
    handleSignIn,
    handleAuth,
    handleBackToWelcome,
    handleLogout,
    handleOnboardingComplete,
    needsGuestLocality,
    handleGuestLocalityComplete,
  };
}