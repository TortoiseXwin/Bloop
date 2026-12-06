import React, { useEffect, useRef, useState, Suspense, lazy } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import BloopLogo from './BloopLogo';
import { authAPI } from '../../api';

const SignIn = lazy(() => import('../auth/SignIn'));

// Complexity is 47.7 Bloody hell...
export default function GuestSignupModal() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState('prompt'); // 'prompt' | 'signin' | 'login'
  const navigate = useNavigate();
  const primaryRef = useRef(null);
  const guestIdRef = useRef(null); // guest UUID captured at open time
  const restoreViewRef = useRef(null); // app view to restore after conversion

  // Complexity is 8.1 It's time to do something...
  useEffect(() => {
    // Complexity is 6 It's time to do something...
    const handler = () => {
      // Capture guest identity and the current app view before opening the modal
      try {
        const u = JSON.parse(localStorage.getItem('user') || '{}');
        guestIdRef.current = u.id || null;
      } catch { guestIdRef.current = null; }
      // The app stores currentView in a data attribute we can read, or fall back to null
      restoreViewRef.current = document.documentElement.dataset.appView || null;
      setView('prompt');
      setOpen(true);
    };
    window.addEventListener('bloop:guest-upgrade-required', handler);
    return () => window.removeEventListener('bloop:guest-upgrade-required', handler);
  }, []);

  // Complexity is 7.2 It's time to do something...
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') handleClose(); };
    document.addEventListener('keydown', onKey);
    if (view === 'prompt') setTimeout(() => primaryRef.current?.focus(), 60);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, view]);

  const handleClose = () => { setOpen(false); setView('prompt'); };

  // Called by SignIn on successful auth — migrates guest data then promotes session
  // Complexity is 6 It's time to do something...
  const handleAuth = async (userData, _category, opts = {}) => {
    const guestId = guestIdRef.current;
    if (guestId && guestId !== userData.id) {
      try {
        await authAPI.convertGuest(guestId);
      } catch (e) {
        console.warn('Guest conversion failed (non-fatal):', e.response?.data?.error || e.message);
      }
    }
    handleClose();
    window.dispatchEvent(new CustomEvent('bloop:guest-converted', {
      detail: { user: userData, opts: { ...opts, restoreView: restoreViewRef.current } },
    }));
  };

  return (
    <>
      <style>{`
        @keyframes gsmIconPulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.10); }
        }
        @keyframes gsmShimmer {
          0% { transform: translateX(-100%) skewX(-15deg); }
          100% { transform: translateX(260%) skewX(-15deg); }
        }
      `}</style>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Sign up to continue"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={view === 'prompt' ? handleClose : undefined}
            style={{
              position: 'fixed', inset: 0, zIndex: 99999,
              background: 'rgba(0,0,0,0.70)',
              backdropFilter: 'blur(14px)',
              WebkitBackdropFilter: 'blur(14px)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: 20,
            }}
          >
            <AnimatePresence mode="wait">
              
              {/* Prompt card */}
              {view === 'prompt' && (
                <motion.div
                  key="prompt"
                  onClick={e => e.stopPropagation()}
                  initial={{ opacity: 0, scale: 0.88, y: 24 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.90, y: 16 }}
                  transition={{ type: 'spring', stiffness: 340, damping: 26 }}
                  style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', maxWidth: 360 }}
                >
                  <div style={{
                    background: 'var(--bg-modal, #1c1c30)',
                    borderRadius: 24,
                    padding: '32px 28px 28px',
                    maxWidth: 360, width: '100%',
                    textAlign: 'center',
                    border: '1px solid rgba(99,102,241,0.30)',
                    boxShadow: '0 20px 60px rgba(99,102,241,0.30), 0 0 1px rgba(99,102,241,0.18)',
                    position: 'relative',
                  }}>
                    {/* Top glow */}
                    <div style={{
                      position: 'absolute', top: 0, left: 0, right: 0, height: 120,
                      background: 'radial-gradient(ellipse 80% 60% at 50% 0%, rgba(99,102,241,0.18) 0%, transparent 100%)',
                      pointerEvents: 'none',
                    }} />

                    {/* Logo badge */}
                    <div style={{
                      width: 72, height: 72, borderRadius: '50%',
                      background: 'rgba(99,102,241,0.12)',
                      border: '2px solid rgba(99,102,241,0.35)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      margin: '0 auto 20px',
                      animation: 'gsmIconPulse 2.6s ease-in-out infinite',
                    }}>
                      <BloopLogo size={36} darkMode />
                    </div>

                    <h2 style={{
                      fontFamily: 'var(--font-heading)',
                      fontSize: 21, fontWeight: 800, letterSpacing: '-0.3px',
                      color: 'var(--text-primary, #fff)',
                      margin: '0 0 8px',
                    }}>
                      Join Bloop to continue
                    </h2>
                    <p style={{
                      fontFamily: 'var(--font-body)',
                      fontSize: 13.5, lineHeight: 1.65,
                      color: 'var(--text-secondary, rgba(255,255,255,0.52))',
                      margin: '0 0 26px',
                    }}>
                      Free account · takes 10 seconds
                    </p>

                    {/* Primary */}
                    <button
                      ref={primaryRef}
                      onClick={() => setView('signin')}
                      style={{
                        position: 'relative', overflow: 'hidden',
                        width: '100%', padding: '16px 18px',
                        borderRadius: 16, border: '1px solid rgba(255,255,255,0.22)',
                        background: 'linear-gradient(135deg, #6d28d9 0%, #8b5cf6 45%, #d946ef 100%)',
                        color: '#fff', fontSize: 15.5, fontWeight: 800,
                        cursor: 'pointer', fontFamily: 'var(--font-heading)',
                        letterSpacing: '0.01em',
                        boxShadow: '0 10px 28px rgba(139,92,246,0.45), 0 2px 0 rgba(255,255,255,0.0), inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -2px 0 rgba(0,0,0,0.15)',
                        marginBottom: 12,
                        transition: 'transform 0.15s, box-shadow 0.15s',
                      }}
                      onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 14px 36px rgba(139,92,246,0.6), inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -2px 0 rgba(0,0,0,0.15)'; }}
                      onMouseLeave={e => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 10px 28px rgba(139,92,246,0.45), inset 0 1px 0 rgba(255,255,255,0.35), inset 0 -2px 0 rgba(0,0,0,0.15)'; }}
                    >
                      <span style={{
                        position: 'absolute', inset: 0, pointerEvents: 'none',
                        background: 'linear-gradient(105deg, transparent 30%, rgba(255,255,255,0.13) 50%, transparent 70%)',
                        animation: 'gsmShimmer 2.6s ease-in-out 0.8s infinite',
                      }} />
                      <span style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                          <line x1="19" y1="8" x2="19" y2="14" />
                          <line x1="22" y1="11" x2="16" y2="11" />
                        </svg>
                        <span>Create free account</span>
                      </span>
                    </button>

                    {/* Secondary - chat with strangers */}
                    <button
                      onClick={() => { handleClose(); navigate('/chat-with-strangers'); }}
                      style={{
                        width: '100%', padding: '11px 14px',
                        borderRadius: 16,
                        border: '1px solid rgba(52,211,153,0.35)',
                        background: 'linear-gradient(135deg, rgba(16,185,129,0.20) 0%, rgba(5,150,105,0.08) 100%), #14241f',
                        color: '#fff',
                        cursor: 'pointer', fontFamily: 'var(--font-heading)',
                        display: 'flex', alignItems: 'center', gap: 12,
                        textAlign: 'left',
                        boxShadow: '0 6px 18px rgba(16,185,129,0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
                        transition: 'transform 0.15s, box-shadow 0.15s, border-color 0.15s',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.transform = 'translateY(-1px)';
                        e.currentTarget.style.borderColor = 'rgba(52,211,153,0.65)';
                        e.currentTarget.style.boxShadow = '0 10px 26px rgba(16,185,129,0.32), inset 0 1px 0 rgba(255,255,255,0.08)';
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.transform = 'translateY(0)';
                        e.currentTarget.style.borderColor = 'rgba(52,211,153,0.35)';
                        e.currentTarget.style.boxShadow = '0 6px 18px rgba(16,185,129,0.18), inset 0 1px 0 rgba(255,255,255,0.08)';
                      }}
                    >
                      <span style={{
                        width: 38, height: 38, borderRadius: 11, flexShrink: 0,
                        background: 'linear-gradient(135deg, #34d399 0%, #059669 100%)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        boxShadow: '0 4px 12px rgba(16,185,129,0.40), inset 0 1px 0 rgba(255,255,255,0.35)',
                      }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.6-.8L3 21l1.9-5.4A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5z" />
                        </svg>
                      </span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14.5, fontWeight: 700, letterSpacing: '0.005em' }}>
                          Chat with strangers
                          <span style={{
                            padding: '2px 7px', borderRadius: 6,
                            background: 'linear-gradient(135deg, #34d399, #10b981)',
                            color: '#04281c', fontSize: 10, fontWeight: 900, letterSpacing: '0.08em',
                            boxShadow: '0 2px 8px rgba(16,185,129,0.45)',
                          }}>FREE</span>
                        </span>
                        <span style={{ display: 'block', fontSize: 12, fontWeight: 500, color: 'rgba(167,243,208,0.75)', fontFamily: 'var(--font-body)', marginTop: 2 }}>
                          100% free · no sign-up needed
                        </span>
                      </span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6ee7b7" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                        <path d="M9 6l6 6-6 6" />
                      </svg>
                    </button>
                  </div>

                  {/* Close - X icon */}
                  <button
                    onClick={handleClose}
                    aria-label="Close"
                    style={{
                      position: 'absolute', top: 14, right: 14,
                      width: 30, height: 30, borderRadius: '50%',
                      background: 'rgba(99,102,241,0.12)',
                      border: '1px solid rgba(99,102,241,0.30)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', padding: 0,
                    }}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                      <path d="M1 1l10 10M11 1L1 11" stroke="#818cf8" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </button>

                  <p style={{
                    margin: '16px 0 0', textAlign: 'center',
                    fontSize: 13.5, color: 'rgba(255,255,255,0.70)',
                    fontFamily: 'var(--font-body)',
                  }}>
                    Already have an account?{' '}
                    <button
                      onClick={() => setView('login')}
                      style={{
                        background: 'none', border: 'none', padding: 0,
                        color: '#c4b5fd', fontWeight: 700, fontSize: 13.5,
                        cursor: 'pointer', fontFamily: 'inherit',
                        textDecoration: 'underline',
                        textDecorationColor: 'rgba(196,181,253,0.45)',
                        textUnderlineOffset: 3,
                      }}
                    >
                      Log in
                    </button>
                  </p>
                </motion.div>
              )}

              {/* Embedded SignIn (signup or login mode) */}
              {(view === 'signin' || view === 'login') && (
                <motion.div
                  key="signin"
                  onClick={e => e.stopPropagation()}
                  initial={{ opacity: 0, x: 40 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ type: 'spring', stiffness: 340, damping: 30 }}
                  style={{
                    width: '100%', maxWidth: 440,
                    maxHeight: '90vh', overflowY: 'auto',
                    borderRadius: 24,
                    position: 'relative',
                  }}
                >
                  {/* Back to prompt */}
                  <button
                    onClick={() => setView('prompt')}
                    aria-label="Back"
                    style={{
                      position: 'absolute', top: 14, left: 14, zIndex: 10,
                      width: 32, height: 32, borderRadius: '50%',
                      background: 'rgba(255,255,255,0.08)',
                      border: '1px solid rgba(255,255,255,0.12)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', color: 'rgba(255,255,255,0.6)',
                      fontSize: 18, lineHeight: 1,
                    }}
                  >
                    &#8592;
                  </button>

                  <Suspense fallback={
                    <div style={{
                      background: 'var(--bg-modal, #1c1c30)', borderRadius: 24,
                      padding: '80px 28px', textAlign: 'center',
                      color: 'rgba(255,255,255,0.4)', fontSize: 14,
                    }}>
                      Loading...
                    </div>
                  }>
                    <SignIn
                      onAuth={handleAuth}
                      onBack={() => setView('prompt')}
                      initialMode={view === 'login' ? 'login' : 'signup'}
                      selectedCategory={null}
                    />
                  </Suspense>
                </motion.div>
              )}

            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}