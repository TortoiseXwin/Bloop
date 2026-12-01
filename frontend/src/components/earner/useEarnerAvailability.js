import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { profileAPI } from '../../api';
import { getSocket } from '../../utils/socketManager';
import { ensureMedia, ensureForSurface } from '../../utils/mediaPermissions';
import { unlockAudio } from '../../utils/audioUnlock';
import { subscribeToPush } from '../../utils/webPush';
import { useProfileQuery, PROFILE_QUERY_KEY } from '../../hooks/useProfileQuery';
import { useMatchmaking } from '../../context/MatchmakingContext';
import { useToast } from '../../context/ToastContext';

/* __________________________________________________________________________
   useEarnerAvailability - the ONE availability controller for every earner
   surface. Being online IS searching. "Go online" opens the full-page search
   status in setup mode; startMatching() takes the earner live (live clock,
   global-queue join); the last mode switched off stops it. Writes go
   optimistically into the shared profile query cache so every mounted
   instance (pill, page, Home, Calls) agrees immediately.
   __________________________________________________________________________ */

export const EARNER_SEARCH_PATH = '/earner-standby';

const LIVE_KEY = 'bloop:liveStart';
const LIVE_MAX_MS = 12 * 60 * 60 * 1000;
const LIVE_EVENT = 'bloop:live-change';

// Set by goOnline(): the search page opens in setup mode and auto-starts after its countdown.
// Module-level (not route state) so a page reload never auto-starts without a fresh tap.
let setupRequest = null;
export function peekSetupRequest() { return setupRequest; }
export function clearSetupRequest() { setupRequest = null; }

function readLiveSince() {
  try {
    const v = parseInt(localStorage.getItem(LIVE_KEY) || '0', 10);
    return v && Date.now() - v < LIVE_MAX_MS ? v : null;
  } catch { return null; }
}

function writeLiveSince(v) {
  try {
    if (v) localStorage.setItem(LIVE_KEY, String(v));
    else localStorage.removeItem(LIVE_KEY);
  } catch { /* ignore */ }
  window.dispatchEvent(new Event(LIVE_EVENT));
}

function broadcastOnline(next) {
  try {
    localStorage.setItem('earner_online', next ? '1' : '0');
    window.dispatchEvent(new CustomEvent('earner:online', { detail: next }));
  } catch { /* ignore */ }
}

function readVerifiedFromStorage() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || '{}');
    return !!u?.gender_verified;
  } catch { return false; }
}

const isAnyOn = a => !!(a.audio || a.video || a.chat);

let heartbeatUsers = 0;
let heartbeatTimer = null;

/* Seconds since the earner went live, ticking once a second. */
export function useLiveSeconds(liveSince) {
  const [now, setNow] = useState(Date.now());
  
  useEffect(() => {
    if (!liveSince) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [liveSince]);
  
  return liveSince ? Math.max(0, Math.floor((now - liveSince) / 1000)) : 0;
}

export function useEarnerAvailability({ enabled = true, gateOnVerify = false } = {}) {
  const [avail, setAvail] = useState({ audio: false, video: false, chat: false });
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [genderVerified, setGenderVerified] = useState(readVerifiedFromStorage);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [liveSince, setLiveSince] = useState(readLiveSince);

  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const mm = useMatchmaking();
  const toast = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  
  const { data: profileData, isError: profileFailed } = useProfileQuery({ enabled });

  useEffect(() => {
    if (!enabled) { setLoading(false); return; }
    // A failed profile request must not leave every earner screen stuck "loading" (blank).
    if (!profileData) { if (profileFailed) setLoading(false); return; }
    
    setAvail({
      audio: !!profileData.audio_available,
      video: !!profileData.video_available,
      chat: !!profileData.chat_available,
    });
    
    if (typeof profileData.gender_verified !== 'undefined') setGenderVerified(!!profileData.gender_verified);
    setLoading(false);
  }, [enabled, profileData, profileFailed]);

  const anyOn = isAnyOn(avail);

  useEffect(() => {
    const sync = () => setLiveSince(readLiveSince());
    window.addEventListener(LIVE_EVENT, sync);
    return () => window.removeEventListener(LIVE_EVENT, sync);
  }, []);

  // Keep the live clock in step with the saved availability (e.g. live from a previous visit).
  useEffect(() => {
    if (enabled || loading) return;
    if (anyOn && !readLiveSince()) writeLiveSince(Date.now());
    else if (!anyOn && readLiveSince()) writeLiveSince(null);
  }, [enabled, loading, anyOn]);

  const activeModesStr = useMemo(
    () => [avail.audio && 'Audio', avail.video && 'Video', avail.chat && 'Chat'].filter(Boolean).join(', '),
    [avail]
  );

  const writeCache = useCallback((a) => {
    queryClient.setQueryData(PROFILE_QUERY_KEY, old => old && {
      ...old, audio_available: a.audio, video_available: a.video, chat_available: a.chat,
    });
  }, [queryClient]);

  // Persist 'target' for the surfaces in 'changed', then start/stop the search on the on/off edge.
  // 'open: false' keeps the earner where they are instead of opening the full-page search status.
  const apply = useCallback(async (target, changed, { open = true } = {}) => {
    const prev = { ...avail };
    const wasOn = isAnyOn(prev);
    const nowOn = isAnyOn(target);
    setAvail(target);
    writeCache(target);
    broadcastOnline(nowOn);
    setSaving(true);
    try {
      await profileAPI.updateAvailability(Object.fromEntries(changed.map(k => [`${k}_available`, target[k]])));
      queryClient.invalidateQueries({ queryKey: PROFILE_QUERY_KEY });
      const sock = getSocket();
      if (sock) changed.forEach(k => sock.emit(target[k] ? 'stranger:join' : 'stranger:leave', { surface: k }));
      
      if (!wasOn && nowOn) {
        writeLiveSince(Date.now());
        if (mm.featureEnabled) mm.joinQueue({ video: target.video }).catch(() => {});
        subscribeToPush().catch(() => {});
        if (open && pathname !== EARNER_SEARCH_PATH) navigate(EARNER_SEARCH_PATH, { state: { from: pathname } });
      } else if (wasOn && !nowOn) {
        writeLiveSince(null);
        if (mm.featureEnabled) mm.leaveQueue();
      }
      return true;
    } catch (err) {
      setAvail(prev);
      writeCache(prev);
      broadcastOnline(wasOn);
      // Never fail silently: the earner must know why the toggle bounced back.
      if (err?.response?.data?.code === 'GENDER_VERIFICATION_REQUIRED') setVerifyOpen(true);
      toastRef.current.error(
        err?.response?.data?.code === 'GENDER_VERIFICATION_REQUIRED'
          ? 'One quick step - verify your profile to start taking calls.'
          : "We're having a moment - try going live again in a bit."
      );
      return false;
    } finally {
      setSaving(false);
    }
  }, [avail, writeCache, queryClient, mm, pathname, navigate]);

  const toggleMode = useCallback(async (key) => {
    const next = !avail[key];
    if (gateOnVerify && !genderVerified && next) { setVerifyOpen(true); return; }
    if (next) {
      unlockAudio();
      if (!(await ensureForSurface(key))) return;
    }
    await apply({ ...avail, [key]: next }, [key]);
  }, [avail, genderVerified, gateOnVerify, apply]);

  // Go live with the chosen modes - audio/video only where the device was granted.
  // 'silent' re-checks devices without showing the permission sheet again (goOnline already showed it).
  const startMatching = useCallback(async (modes, { inline = false, silent = false } = {}) => {
    if (gateOnVerify && !genderVerified) { setVerifyOpen(true); return false; }
    unlockAudio();
    const needsMedia = modes.audio || modes.video;
    const media = needsMedia
      ? await ensureMedia({ audio: true, video: !!modes.video, reason: 'online', silent })
      : { audio: false, video: false };
    const target = { audio: !!modes.audio && media.audio, video: !!modes.video && media.audio && media.video, chat: !!modes.chat };
    if (!isAnyOn(target)) return false;
    return apply(target, ['audio', 'video', 'chat'], { open: !inline });
  }, [genderVerified, gateOnVerify, apply]);

  // "Go online": audio, video and chat are always pre-selected, whatever was granted or denied before.
  // Ask for mic + camera while we still have the tap; startMatching() then only takes live the modes
  // whose devices are actually available, so a denied camera never leaves a mode on that cannot ring.
  // 'inline: true' leaves navigation to the caller (the Calls page shows the search status in place).
  const goOnline = useCallback(async ({ inline = false } = {}) => {
    if (gateOnVerify && !genderVerified) { setVerifyOpen(true); return false; }
    unlockAudio();
    await ensureMedia({ audio: true, video: true, reason: 'online' });
    setupRequest = { modes: { audio: true, video: true, chat: true } };
    if (!inline && pathname !== EARNER_SEARCH_PATH) navigate(EARNER_SEARCH_PATH, { state: { from: pathname } });
    return true;
  }, [genderVerified, gateOnVerify, pathname, navigate]);

  const goOffline = useCallback(() => apply({ audio: false, video: false, chat: false }, ['audio', 'video', 'chat'], [apply]), [apply]);
  const toggleAll = useCallback(() => (anyOn ? goOffline() : goOnline()), [anyOn, goOffline, goOnline]);

  // Keep Redis session alive while any surface is available - one shared timer however many instances mount.
  useEffect(() => {
    if (!anyOn) return;
    heartbeatUsers += 1;
    if (!heartbeatTimer) heartbeatTimer = setInterval(() => getSocket()?.emit('stranger:heartbeat'), 60_000);
    return () => {
      heartbeatUsers -= 1;
      if (heartbeatUsers === 0) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
    };
  }, [anyOn]);

  const markVerified = useCallback(() => {
    setGenderVerified(true);
    setVerifyOpen(false);
  }, []);

  const closeVerify = useCallback(() => setVerifyOpen(false), []);

  return {
    avail, anyOn, activeModesStr, loading, saving, liveSince,
    toggleMode, toggleAll, goOnline, goOffline, startMatching,
    genderVerified, verifyOpen, closeVerify, markVerified,
  };
}