import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useProfileQuery } from '../../hooks/useProfileQuery';
import { useCall } from '../../context/CallContext';
import { canNudge, markNudgeShown, snoozeNudge } from '../../utils/voiceNudge';

const QUIET_ROUTES = ['/edit-profile', '/call-connect', '/random-audio', '/random-video', '/chat-queue', '/payer-chat-search'];

/* "Your turn?" - appears right after the user finishes listening to someone else's voice intro. */
export default function VoiceIntroNudge() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { data: profile } = useProfileQuery();
  const { activeCall, incomingCall } = useCall();
  const [open, setOpen] = useState(false);

  const eligible = !!profile && profile.account_type !== 'guest' && !profile.voice_intro_url;

  useEffect(() => {
    if (!eligible) return;
    const onEnded = (e) => {
      const url = e.detail?.url || '';
      if (!url || url.startsWith('blob:')) return;
      if (activeCall || incomingCall) return;
      if (QUIET_ROUTES.some((r) => pathname.startsWith(r))) return;
      if (!canNudge({ popup: true })) return;
      markNudgeShown();
      setOpen(true);
    };
    window.addEventListener('bloop:voice-ended', onEnded);
    return () => window.removeEventListener('bloop:voice-ended', onEnded);
  }, [eligible, activeCall, incomingCall, pathname]);

  useEffect(() => { if (!eligible) setOpen(false); }, [eligible]);

  if (!open) return null;

  const later = () => { snoozeNudge(); setOpen(false); };
  const record = () => { setOpen(false); navigate('/edit-profile', { state: { focus: 'voice' } }); };

  return (
    <div style={{ position: 'fixed', left: 0, right: 0, bottom: 'calc(env(safe-area-inset-bottom, 0px) + 84px)', zIndex: 960, display: 'flex', justifyContent: 'center', padding: '0 16px', pointerEvents: 'none' }}>
      <style>{`@keyframes vinIn{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}`}</style>
      <div role="dialog" aria-label="Add your voice intro" style={{
        pointerEvents: 'auto', width: '100%', maxWidth: 380, display: 'flex', alignItems: 'center', gap: 12,
        padding: '12px 12px 12px 14px', borderRadius: 18, background: 'var(--bg-card)', border: '1px solid var(--border-color)',
        boxShadow: '0 12px 32px rgba(15,23,42,0.18)', animation: 'vinIn .28s cubic-bezier(.2,.8,.3,1) both',
      }}>
        <span style={{ flexShrink: 0, width: 38, height: 38, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'rgba(99,102,241,0.12)', color: 'var(--accent, #6366f1)' }}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M19 10v1a7 7 0 0 1-14 0v-1" /><line x1="12" y1="18" x2="12" y2="22" />
          </svg>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>Your turn?</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>15 seconds is enough. We'll even suggest what to say.</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flexShrink: 0 }}>
          <button type="button" onClick={record} style={{ height: 30, padding: '0 12px', borderRadius: 15, border: 'none', background: 'var(--accent, #6366f1)',
            color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Record</button>
          <button type="button" onClick={later} style={{ height: 24, padding: '0 12px', borderRadius: 12, border: 'none', background: 'transparent',
            color: 'var(--text-muted)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Later</button>
        </div>
      </div>
    </div>
  );
}
