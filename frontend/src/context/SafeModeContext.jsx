import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { profileAPI } from '../api';
import { useProfileQuery } from '../hooks/useProfileQuery';

const SafeModeContext = createContext({ safeMode: false, toggleSafeMode: () => {}, loading: false });

// Complexity is 6.3 It's time to do something...
export function SafeModeProvider({ children }) {
  const { data: profile } = useProfileQuery();
  const [safeMode, setSafeMode] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (profile) setSafeMode(!!profile.safe_mode);
  }, [profile]);

  const toggleSafeMode = useCallback(async () => {
    const next = !safeMode;
    setSafeMode(next);
    setLoading(true);
    try {
      await profileAPI.updateProfile({ safe_mode: next });
    } catch {
      setSafeMode(!next);
    } finally {
      setLoading(false);
    }
  }, [safeMode]);

  return (
    <SafeModeContext.Provider value={{ safeMode, toggleSafeMode, loading }}>
      {children}
    </SafeModeContext.Provider>
  );
}

export function useSafeMode() {
  return useContext(SafeModeContext);
}

export default SafeModeContext;