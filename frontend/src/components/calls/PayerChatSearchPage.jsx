import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getSocket } from '../../utils/socketManager';
import UserAvatar from '../shared/UserAvatar';
import { PAYER_RATES } from '../../config/callConfig';
import CoinIcon from '../shared/CoinIcon';
import { useTheme } from '../../context/ThemeContext';
import { buildMatchmakingPayload, getStoredPrefs, pushLivePrefs, PrefsChipsRow, PreferencesModal } from '../../config/matchPrefs';

function fmtElapsed(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m > 0 ? `${m}m ${String(s).padStart(2, '0')}s` : `${s}s`;
}

/* ── Animated chat bubbles shown while searching ────────────────────────────── */
function ChatBubbleLoader({ color }) {
  const bubbles = [
    { delay: '0s',   wide: true },
    { delay: '0.9s', wide: false },
    { delay: '1.8s', wide: true },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: 180 }}>
      {bubbles.map((b, i) => (
        <div
          key={i}
          style={{
            height: 14, borderRadius: 8,
            width: b.wide ? '100%' : '60%',
            alignSelf: i % 2 === 0 ? 'flex-start' : 'flex-end',
            background: `${color}22`,
            border: `1.5px solid ${color}44`,
            animation: `chatBubbleIn 2.4s ease-in-out ${b.delay} infinite`,
          }}
        />
      ))}
    </div>
  );
}

export default function PayerChatSearchPage() {
  const { darkMode } = useTheme();
  const navigate = useNavigate();

  const [phase, setPhase] = useState('searching'); // 'searching' | 'matched' | 'timeout' | 'error'
  const [elapsed, setElapsed] = useState(0);
  const [errMsg, setErrMsg] = useState('');
  const [errKind, setErrKind] = useState(null); // 'low_balance' | null
  const [safeWarning, setSafeWarning] = useState(null); // { callId, earnerName, earnerPic }
  const [prefs, setPrefs] = useState(() => getStoredPrefs());
  const [showPrefsModal, setShowPrefsModal] = useState(false);
  const [prefsNote, setPrefsNote] = useState('');

  // What the server is matching on, so a rejected live update can roll the chips back.
  const appliedPrefsRef = useRef(null);

  const timerRef = useRef(null);
  const socketRef = useRef(null);
  const navTimerRef = useRef(null);
  const joinedRef = useRef(false);

  const user = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, []);

  /* ── Join matchmaking on mount ─────────────────────────────────────────────── */
  useEffect(() => {
    const sock = getSocket();
    if (!sock) { setPhase('error'); setErrMsg('No connection'); return; }
    socketRef.current = sock;
    sock.emit('matchmaking:join', buildMatchmakingPayload('chat'));

    const fail = (msg, kind = null) => {
      setPhase('error'); setErrMsg(msg); setErrKind(kind); setSafeWarning(null);
      clearInterval(timerRef.current);
    };

    const onQueued = () => { joinedRef.current = true; appliedPrefsRef.current = getStoredPrefs(); setElapsed(0); setPhase('searching'); };
    const onMatched = (data) => {
      setSafeWarning(null);
      if (!data?.threadId) { fail("We found someone but couldn't open the chat. Please try again."); return; }
      setPhase('matched');
      clearInterval(timerRef.current);
      navTimerRef.current = setTimeout(() => navigate(`/chat/thread/${data.threadId}`), 1200);
    };
    const onStill = () => { setSafeWarning(null); setPhase('searching'); };
    const onTimeout = () => { setSafeWarning(null); setPhase('timeout'); clearInterval(timerRef.current); };
    const onCancelled = () => { if (joinedRef.current) navigate(-1); };
    const onError = ({ code, message } = {}) => {
      if (code === 'ALREADY_QUEUED') { setPhase('searching'); return; }
      if (code === 'INSUFFICIENT_COINS') { fail(message || 'You need more coins to start a chat.', 'low_balance'); return; }
      fail(message || 'Something went wrong');
    };
    const onLowBalance = ({ required } = {}) =>
      fail(required ? `You need at least ${required} coins to start a chat.` : 'You need more coins to start a chat.', 'low_balance');
    const onSafetyBlocked = () =>
      fail('Search paused — your safety score needs to improve before you can connect.');
    const onSafeWarning = ({ callId, earnerName, earnerPic } = {}) =>
      setSafeWarning({ callId, earnerName: earnerName || 'This host', earnerPic });
    const onPrefsUpdated = ({ status, poolChanged } = {}) => {
      if (status === 'applied') {
        appliedPrefsRef.current = getStoredPrefs();
        setPrefsNote(poolChanged ? 'Filters updated · search restarted' : '');
      } else if (status === 'deferred') {
        setPrefsNote('New filters apply if this match falls through');
      } else if (status !== 'not_searching' && appliedPrefsRef.current) {
        const prev = appliedPrefsRef.current;
        localStorage.setItem('matchPrefs', JSON.stringify(prev));
        setPrefs(prev);
        setPrefsNote(status === 'queue_full'
          ? 'That language is busy right now — kept your previous filters'
          : "Couldn't update filters — kept your previous ones");
      }
    };

    sock.on('matchmaking:queued', onQueued);
    sock.on('matchmaking:prefs_updated', onPrefsUpdated);
    sock.on('matchmaking:matched', onMatched);
    sock.on('matchmaking:still_searching', onStill);
    sock.on('matchmaking:timeout', onTimeout);
    sock.on('matchmaking:cancelled', onCancelled);
    sock.on('matchmaking:error', onError);
    sock.on('matchmaking:insufficient_balance', onLowBalance);
    sock.on('matchmaking:safety_blocked', onSafetyBlocked);
    sock.on('matchmaking:safe_mode_warning', onSafeWarning);

    timerRef.current = setInterval(() => setElapsed(p => p + 1), 1000);

    return () => {
      clearInterval(timerRef.current);
      clearTimeout(navTimerRef.current);
      sock.off('matchmaking:queued', onQueued);
      sock.off('matchmaking:prefs_updated', onPrefsUpdated);
      sock.off('matchmaking:matched', onMatched);
      sock.off('matchmaking:still_searching', onStill);
      sock.off('matchmaking:timeout', onTimeout);
      sock.off('matchmaking:cancelled', onCancelled);
      sock.off('matchmaking:error', onError);
      sock.off('matchmaking:insufficient_balance', onLowBalance);
      sock.off('matchmaking:safety_blocked', onSafetyBlocked);
      sock.off('matchmaking:safe_mode_warning', onSafeWarning);
      sock.emit('matchmaking:leave');
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCancel = () => {
    clearInterval(timerRef.current);
    if (socketRef.current) socketRef.current.emit('matchmaking:leave');
    navigate(-1);
  };

  const savePrefs = (np) => {
    localStorage.setItem('matchPrefs', JSON.stringify(np));
    setPrefs(np);
    setPrefsNote('');
    if (phase === 'searching') pushLivePrefs('chat');
  };

  const handleSafeAck = (accepted) => {
    if (!safeWarning) return;
    socketRef.current?.emit('matchmaking:safe_mode_ack', { callId: safeWarning.callId, accepted });
    setSafeWarning(null);
  };

  const handleRetry = () => {
    joinedRef.current = false;
    setPhase('searching');
    setErrKind(null);
    setElapsed(0);
    const sock = getSocket();
    if (!sock) { setPhase('error'); setErrMsg('No connection'); return; }
    socketRef.current = sock;
    sock.emit('matchmaking:join', buildMatchmakingPayload('chat'));
    timerRef.current = setInterval(() => setElapsed(p => p + 1), 1000);
  };

  const COLOR = '#10b981';
  const COLOR_DIM = 'rgba(16,185,129,0.18)';
  const isSearching = phase === 'searching';

  const phaseGrad = phase === 'matched'
    ? 'linear-gradient(135deg, #22c55e, #16a34a)'
    : isSearching
      ? `linear-gradient(135deg, ${COLOR}, #059669)`
      : 'linear-gradient(135deg, #94a3b8, #64748b)';

  const phaseGlow = isSearching
    ? '0 0 46px rgba(16,185,129,0.45)'
    : phase === 'matched'
      ? '0 0 46px rgba(34,197,94,0.5)'
      : '0 10px 30px rgba(0,0,0,0.2)';

  return (
    <div style={{
      minHeight: '100dvh',
      background: 'var(--bg-page, #f8f9ff)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      padding: '32px 24px 100px',
      position: 'relative', overflow: 'hidden',
    }}>
      {/* Keyframes */}
      <style>{`
        @keyframes csRing {
          0% { transform: scale(1); opacity: 0.55; }
          100% { transform: scale(2.6); opacity: 0; }
        }
        @keyframes chatBubbleIn {
          0%, 80%, 100% { opacity: 0.25; transform: scaleX(1); }
          40% { opacity: 0.9; transform: scaleX(1.04); }
        }
        @keyframes csPulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.65; }
        }
        .csRing {
          position: absolute; inset: 0; border-radius: 50%;
          border: 2px solid rgba(16,185,129,0.4);
          animation: csRing 2.8s ease-out infinite;
          pointer-events: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .csRing { animation: none; opacity: 0.2; }
        }
      `}</style>

      {/* Ambient glow */}
      <div aria-hidden style={{
        position: 'absolute', top: '14%', left: '50%', transform: 'translateX(-50%)',
        width: 460, height: 460, borderRadius: '50%', pointerEvents: 'none',
        background: isSearching
          ? 'radial-gradient(circle, rgba(16,185,129,0.18), transparent 66%)'
          : phase === 'matched'
            ? 'radial-gradient(circle, rgba(34,197,94,0.2), transparent 66%)'
            : 'radial-gradient(circle, rgba(100,116,139,0.12), transparent 66%)',
        filter: 'blur(28px)', transition: 'background 0.5s',
      }} />

      {/* Avatar ring */}
      <div style={{
        position: 'relative', width: 132, height: 132,
        marginBottom: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1,
      }}>
        {isSearching && [0, 1, 2].map(i => (
          <span key={i} className="csRing" style={{ animationDelay: `${i * 0.93}s` }} />
        ))}
        <div style={{
          position: 'relative', width: 132, height: 132, borderRadius: '50%', padding: 4,
          background: phaseGrad, boxShadow: phaseGlow,
          transition: 'background 0.45s, box-shadow 0.45s',
        }}>
          <div style={{
            width: '100%', height: '100%', borderRadius: '50%', overflow: 'hidden',
            background: 'var(--bg-card)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <UserAvatar user={user} size={124} />
          </div>

          {/* Chat icon badge */}
          {phase !== 'timeout' && phase !== 'error' && (
            <span style={{
              position: 'absolute', bottom: 4, right: 4,
              width: 36, height: 36, borderRadius: '50%',
              background: phase === 'matched' ? '#22c55e' : COLOR,
              border: '3px solid var(--bg-page, #f8f9ff)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: `0 2px 8px ${phase === 'matched' ? 'rgba(34,197,94,0.5)' : 'rgba(16,185,129,0.5)'}`,
              transition: 'background 0.3s',
            }}>
              {phase === 'matched' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff"
                  strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff"
                  strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
              )}
            </span>
          )}

          {/* Error/timeout badge */}
          {(phase === 'timeout' || phase === 'error') && (
            <span style={{
              position: 'absolute', bottom: 4, right: 4,
              width: 36, height: 36, borderRadius: '50%',
              background: '#64748b',
              border: '3px solid var(--bg-page, #f8f9ff)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff"
                strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="8" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </span>
          )}
        </div>
      </div>

      {/* Status text */}
      <div style={{ textAlign: 'center', marginBottom: 18, maxWidth: 300, zIndex: 1 }}>
        <div style={{
          fontSize: 23, fontWeight: 800, color: 'var(--text-primary)',
          fontFamily: 'var(--font-heading)', lineHeight: 1.2, marginBottom: 7,
        }}>
          {isSearching && 'Finding your chat match'}
          {phase === 'matched' && 'Match found!'}
          {phase === 'timeout' && 'No one available right now'}
          {phase === 'error' && (errKind === 'low_balance' ? 'Not enough coins' : "Couldn't start the search")}
        </div>
        <div style={{ fontSize: 14, color: 'var(--text-muted)', fontWeight: 500, lineHeight: 1.5 }}>
          {isSearching && "Hang tight — we're finding your best match."}
          {phase === 'matched' && 'Opening your chat...'}
          {phase === 'timeout' && (errMsg || 'All hosts are busy. Try again in a moment.')}
          {phase === 'error' && (errMsg || 'Please check your connection and try again.')}
        </div>
      </div>

      {/* Animated bubbles — searching only */}
      {isSearching && (
        <div style={{ marginBottom: 30, zIndex: 1, opacity: 0.35 }}>
          <ChatBubbleLoader color={COLOR} />
        </div>
      )}

      {/* Rate info — searching only */}
      {isSearching && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6,
          padding: '8px 16px', borderRadius: 12, marginBottom: 28, zIndex: 1,
          background: COLOR_DIM, border: '1px solid rgba(16,185,129,0.25)',
          fontSize: 12, fontWeight: 600, color: COLOR,
        }}>
          <CoinIcon size={13} darkMode={darkMode} />
          {PAYER_RATES.CHAT_PER_4_MSGS} coins per 4 messages · replies are free
        </div>
      )}

      {/* Filters — editable mid-search */}
      {isSearching && (
        <div style={{ width: '100%', maxWidth: 420, zIndex: 1, marginBottom: 20 }}>
          <PrefsChipsRow
            prefs={prefs}
            onChangePrefs={savePrefs}
            onOpenModal={() => setShowPrefsModal(true)}
            darkMode={darkMode}
            liveEdit
          />
          {prefsNote && (
            <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)', textAlign: 'center', marginTop: 4 }}>
              {prefsNote}
            </div>
          )}
        </div>
      )}

      <PreferencesModal
        open={showPrefsModal}
        prefs={prefs}
        onChange={savePrefs}
        onClose={() => setShowPrefsModal(false)}
        darkMode={darkMode}
        centered
      />

      {/* Safe-mode consent — searching only */}
      {isSearching && safeWarning && (
        <div style={{
          width: '100%', maxWidth: 340, zIndex: 1, marginBottom: 20,
          padding: '12px 14px', borderRadius: 16,
          background: darkMode ? 'rgba(251,191,36,0.1)' : 'rgba(251,191,36,0.12)',
          border: '1px solid rgba(251,191,36,0.35)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            {safeWarning.earnerPic
              ? <UserAvatar user={{ name: safeWarning.earnerName, profile_picture: safeWarning.earnerPic }} size={38} style={{ flexShrink: 0 }} />
              : <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'rgba(251,191,36,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 17, fontWeight: 700, color: '#f59e0b' }}>{safeWarning.earnerName.charAt(0).toUpperCase()}</div>}
            <div style={{ minWidth: 0, textAlign: 'left' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{safeWarning.earnerName} is in Romantic Mode</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 1 }}>They prefer sweet, genuine conversations. Connect?</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => handleSafeAck(true)}
              style={{ flex: 1, height: 34, borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit', background: '#f59e0b', color: '#fff', fontSize: 12.5, fontWeight: 700 }}>
              Send request
            </button>
            <button onClick={() => handleSafeAck(false)}
              style={{ height: 34, padding: '0 14px', borderRadius: 999, border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-muted)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
              Skip
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      <div style={{ width: '100%', maxWidth: 320, zIndex: 1 }}>
        {!isSearching && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {errKind === 'low_balance' && (
              <button
                onClick={() => navigate('/buy-coins')}
                style={{
                  width: '100%', padding: '14px', borderRadius: 50, border: 'none',
                  background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                  color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer',
                  fontFamily: 'inherit', WebkitTapHighlightColor: 'transparent',
                  boxShadow: '0 4px 16px rgba(245,158,11,0.4)',
                }}
              >
                Buy coins
              </button>
            )}
            {(phase === 'timeout' || phase === 'error') && errKind !== 'low_balance' && (
              <button
                onClick={handleRetry}
                style={{
                  width: '100%', padding: '14px', borderRadius: 50, border: 'none',
                  background: `linear-gradient(135deg, ${COLOR}, #059669)`,
                  color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer',
                  fontFamily: 'inherit', WebkitTapHighlightColor: 'transparent',
                  boxShadow: '0 4px 16px rgba(16,185,129,0.4)',
                }}
              >
                Try again
              </button>
            )}
            <button
              onClick={handleCancel}
              style={{
                width: '100%', padding: '14px', borderRadius: 50,
                border: '1.5px solid var(--border-color)',
                background: 'var(--bg-card)', color: 'var(--text-muted)',
                fontSize: 15, fontWeight: 700, cursor: 'pointer',
                fontFamily: 'inherit', WebkitTapHighlightColor: 'transparent',
              }}
            >
              Go back
            </button>
          </div>
        )}
      </div>

      {/* Bottom status bar (searching only) */}
      {isSearching && (
        <div style={{
          position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 900,
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 64px)',
        }}>
          <div style={{
            margin: '0 12px 8px',
            borderRadius: 20,
            background: darkMode ? 'rgba(15,10,30,0.88)' : 'rgba(255,255,255,0.92)',
            backdropFilter: 'blur(18px)',
            WebkitBackdropFilter: 'blur(18px)',
            border: '1px solid rgba(16,185,129,0.28)',
            boxShadow: darkMode
              ? '0 -4px 32px rgba(16,185,129,0.18), 0 2px 16px rgba(0,0,0,0.4)'
              : '0 -4px 32px rgba(16,185,129,0.12), 0 2px 16px rgba(0,0,0,0.08)',
            padding: '12px 18px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{
                width: 8, height: 8, borderRadius: '50%', flexShrink: 0,
                background: COLOR, animation: 'sbDotPulse 1.6s ease-in-out infinite',
              }} />
              <span style={{
                fontSize: 13, fontWeight: 800, color: COLOR,
                background: COLOR_DIM, padding: '4px 11px', borderRadius: 99,
                animation: 'csPulse 1.8s ease-in-out infinite',
                fontVariantNumeric: 'tabular-nums',
              }}>
                {fmtElapsed(elapsed)}
              </span>
            </div>
            <button
              onClick={handleCancel}
              style={{
                padding: '8px 20px', borderRadius: 99,
                border: '1.5px solid var(--border-color)',
                background: 'transparent', color: 'var(--text-muted)',
                fontSize: 13, fontWeight: 700, cursor: 'pointer',
                fontFamily: 'inherit', WebkitTapHighlightColor: 'transparent',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes sbDotPulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(16,185,129,0.55); }
          50% { box-shadow: 0 0 0 6px rgba(16,185,129,0); }
        }
      `}</style>
    </div>
  );
}
