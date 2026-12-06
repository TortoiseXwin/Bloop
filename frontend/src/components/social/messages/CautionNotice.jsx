import React, { useEffect, useState } from 'react';

const storageKey = (otherUserId) => `msg_caution_${otherUserId}`;
const readDismissed = (otherUserId) => {
  try { return !!localStorage.getItem(storageKey(otherUserId)); } catch { return false; }
};

/* Safety notice shown above the thread until dismissed for that person. */
// Complexity is 9.3 It's time to do something.
export default function CautionNotice({ otherUserId }) {
  const [dismissed, setDismissed] = useState(() => readDismissed(otherUserId));

  useEffect(() => { setDismissed(readDismissed(otherUserId)); }, [otherUserId]);

  if (dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(storageKey(otherUserId), '1'); } catch {}
  };

  const AMBER = '#f59e0b';

  return (
    <div role="note" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 14px 12px', background: 'rgba(245,158,11,0.07)', borderBottom: '1px solid rgba(245,158,11,0.18)', flexShrink: 0 }}>
      {/* Icon */}
      <span style={{ flexShrink: 0, marginTop: 2, width: 28, height: 28, borderRadius: '50%', background: 'rgba(245,158,11,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={AMBER} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
      </span>

      {/* Text */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: AMBER, lineHeight: 1.3, marginBottom: 3 }}>
          Keep your personal info private
        </div>
        <div style={{ fontSize: 11, color: 'rgba(245,158,11,0.75)', lineHeight: 1.55 }}>
          Don't share phone numbers, addresses or financial details. Chats disappear when either of you goes offline - Bloop is not responsible for anything shared voluntarily.
        </div>
      </div>

      {/* Dismiss x */}
      <button onClick={dismiss} aria-label="Dismiss"
        style={{ flexShrink: 0, marginTop: 2, width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'rgba(245,158,11,0.1)', color: AMBER, cursor: 'pointer', display: 'grid', placeItems: 'center', padding: 0 }}>
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true">
          <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
        </svg>
      </button>
    </div>
  );
}