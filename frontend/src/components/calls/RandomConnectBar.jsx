import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Target, Smile, Languages, Building2, MapPin } from 'lucide-react';
import { PreferencesModal, getStoredPrefs, DEFAULT_PREFS, PREF_PURPOSE_OPTS, PREF_MOOD_OPTS, localitiesForCity } from '../../config/matchPrefs';
import usePayerPricing, { rateLabelFor } from '../../hooks/usePayerPricing';
import NotificationBellButton from '../shared/NotificationBellButton';
import SearchingPanel from './SearchingPanel';
import { PeakPricingNotice } from './CoinRate';
import ModeIcon from './ModeIcon';
import CoinIcon from '../shared/CoinIcon';
import { PAYER_RATE_LABELS } from '../../config/callConfig';
import { EP_LANGUAGES, EP_CITIES } from './callConnectUtils';

export default function RandomConnectBar({ onConnect, onCancel, mmState, mmSurface, darkMode, prefs, onChangePrefs, onOpenPrefsModal,
currentUser, mmProgress, mmRinging, mmMatchedEarner, mmSafeWarning, onSafeAck }) {
  const pricing = usePayerPricing();
  const [openDrop, setOpenDrop] = useState(null);
  const [dropSearch, setDropSearch] = useState('');
  const searching = mmState === 'searching' || mmState === 'pending_accept';

  const [panelH, setPanelH] = useState(0);
  const [kbOffset, setKbOffset] = useState(0);
  const barRef = useRef(null);
  const panelRef = useRef(null);
  const chipsRef = useRef(null);
  const chipsAnim = useRef(null);
  const chipsPaused = useRef(false);

  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const step = () => {
      if (!chipsPaused.current && el.scrollWidth > el.clientWidth) {
        el.scrollLeft += 0.6;
        if (el.scrollLeft >= el.scrollWidth - el.clientWidth) el.scrollLeft = 0;
      }
      chipsAnim.current = requestAnimationFrame(step);
    };
    chipsAnim.current = requestAnimationFrame(step);
    const pause = () => {
      chipsPaused.current = true;
      clearTimeout(chipsPaused.resumeT);
      chipsPaused.resumeT = setTimeout(() => { chipsPaused.current = false; }, 2500);
    };
    el.addEventListener('touchstart', pause, { passive: true });
    el.addEventListener('touchmove', pause, { passive: true });
    el.addEventListener('mouseenter', pause);
    el.addEventListener('mouseleave', () => { chipsPaused.current = false; });
    return () => {
      cancelAnimationFrame(chipsAnim.current);
      el.removeEventListener('touchstart', pause);
      el.removeEventListener('touchmove', pause);
      el.removeEventListener('mouseenter', pause);
    };
  }, []);

  const chipBg = darkMode ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.06)';
  const chipColor = darkMode ? 'rgba(255,255,255,0.65)' : 'rgba(0,0,0,0.55)';
  const chipOpenBg = darkMode ? 'rgba(244,63,94,0.18)' : 'rgba(244,63,94,0.10)';
  const dropBg = darkMode ? '#1a1a2e' : '#ffffff';
  const dropBorder = darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
  const dropText = darkMode ? '#fefefa' : '#0f172a';
  const dropMuted = darkMode ? '#94a3b8' : '#64748b';

  const chipIco = { size: 11, strokeWidth: 2.2, 'aria-hidden': true };
  const FIELDS = prefs ? [
    { key: 'purpose', icon: <Target {...chipIco} />, label: prefs.purpose || DEFAULT_PREFS.purpose, opts: PREF_PURPOSE_OPTS.map(o => o.value) },
    { key: 'mood', icon: <Smile {...chipIco} />, label: prefs.mood || DEFAULT_PREFS.mood, opts: PREF_MOOD_OPTS.map(o => o.value) },
    { key: 'language', icon: <Languages {...chipIco} />, label: prefs.language || 'Any', opts: EP_LANGUAGES },
    { key: 'city', icon: <Building2 {...chipIco} />, label: prefs.city || 'Anywhere', opts: EP_CITIES },
    { key: 'locality', icon: <MapPin {...chipIco} />, label: Array.isArray(prefs.localities) && prefs.localities.length ? prefs.localities.join(', ') : 'Anywhere', opts: prefs.city && prefs.city !== 'Anywhere' ? localitiesForCity(prefs.city) : [] },
  ] : [];

  const pick = (key, value) => {
    if (key === 'city') {
      const valid = localitiesForCity(value);
      const localities = (Array.isArray(prefs.localities) ? prefs.localities : []).filter(l => valid.includes(l));
      onChangePrefs({ ...prefs, city: value, localities });
      setOpenDrop(null);
      setDropSearch('');
    } else if (key === 'locality') {
      const cur = Array.isArray(prefs.localities) ? prefs.localities : [];
      const next = value === 'Anywhere' ? [] : cur.includes(value) ? cur.filter(l => l !== value) : [...cur, value];
      onChangePrefs({ ...prefs, localities: next });
      setDropSearch('');
    } else {
      onChangePrefs({ ...prefs, [key]: value });
      setOpenDrop(null);
      setDropSearch('');
    }
  };

  useEffect(() => {
    if (!openDrop) return;
    const handler = (e) => { if (barRef.current && !barRef.current.contains(e.target)) { setOpenDrop(null); setDropSearch(''); } };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [openDrop]);

  useEffect(() => {
    if (!barRef.current) return;
    const measure = () => {
      if (barRef.current) setPanelH(barRef.current.getBoundingClientRect().height);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(barRef.current);
    measure();
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const update = () => {
      const vvHeight = window.visualViewport?.height ?? window.innerHeight;
      const vvOffset = window.visualViewport?.offsetTop ?? 0;
      setKbOffset(Math.max(0, window.innerHeight - vvHeight - vvOffset));
    };
    update();
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, []);

  const BTNS = [
    { surface: 'audio', label: 'Audio', color: '#6366f1' },
    { surface: 'video', label: 'Video', color: '#8b5cf6' },
    { surface: 'chat', label: 'Chat', color: '#10b981' },
  ];
  const activeColor = BTNS.find(b => b.surface === mmSurface)?.color || '#6366f1';

  return (
    <div ref={barRef} className="desktop-random-call-bar" style={{
      position: 'fixed', left: 0, right: 0, zIndex: 1001, isolation: 'isolate',
      bottom: window.innerWidth < 860 ? 0 : 'env(safe-area-inset-bottom, 0px)',
      transition: 'bottom 0.35s cubic-bezier(0.4,0,0.2,1)',
    }}>
      <style>{`
        @keyframes rcbPulse {
          0%, 100% { opacity: 1; transform: scale(1) } 50% { opacity: .55; transform: scale(1.35) }
        }
        @keyframes rcbRadar {
          0% { transform: scale(1); opacity: 0.55 } 100% { transform: scale(3); opacity: 0 }
        }
        @keyframes rcbArrow {
          0%, 80%, 100% { opacity: 0.2; transform: translateX(0) } 40% { opacity: 1; transform: translateX(3px) }
        }
        @keyframes rcbDot {
          0%, 80%, 100% { opacity: 0.2; transform: scale(0.8) } 40% { opacity: 1; transform: scale(1) }
        }
        @keyframes rcbMsgIn {
          from { opacity: 0; transform: translateY(4px) } to { opacity: 1; transform: translateY(0) }
        }
        @keyframes rcbBar {
          0%, 100% { height: 4px } 50% { height: 12px }
        }
        @keyframes rcbSpin {
          to { transform: rotate(360deg) }
        }
        @keyframes rcbTravel {
          0% { left: 0; opacity: 0 } 15% { opacity: 1 } 85% { opacity: 1 } 100% { left: calc(100% - 6px); opacity: 0 }
        }
        @keyframes rcbShimmer {
          0% { transform: translateX(-100%) } 100% { transform: translateX(250%) }
        }
        @keyframes rcbPop {
          0% { transform: scale(.6); opacity: 0 } 60% { transform: scale(1.08); opacity: 1 } 100% { transform: scale(1) }
        }
        @keyframes rcbRise {
          from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: translateY(0) }
        }
        .rcb-act { transition: transform .12s ease, box-shadow .2s ease; -webkit-tap-highlight-color: transparent }
        .rcb-act:active { transform: scale(.96) }
      `}</style>

      {!searching && prefs && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', padding: '4px 16px 2px' }}>
          <NotificationBellButton size={26} color="#f59e0b" />
        </div>
      )}

      {!searching && prefs && openDrop && (() => {
        const field = FIELDS.find(f => f.key === openDrop);
        const hasSearch = openDrop === 'language' || openDrop === 'city' || openDrop === 'locality';
        const opts = hasSearch
          ? field.opts.filter(o => o.toLowerCase().includes(dropSearch.toLowerCase()))
          : field.opts;
        const selectedLocs = Array.isArray(prefs.localities) ? prefs.localities : [];
        const isLocality = openDrop === 'locality';
        return (
          <div style={{
            position: 'fixed', bottom: (panelH || 80) + kbOffset, left: 16, right: 16, marginBottom: 6,
            background: dropBg, border: `1px solid ${dropBorder}`, borderRadius: 16,
            boxShadow: '0 -8px 32px rgba(0,0,0,0.22)', zIndex: 1002, overflow: 'hidden',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px 8px', borderBottom: `1px solid ${dropBorder}` }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#f43f5e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  {field.key.charAt(0).toUpperCase() + field.key.slice(1)}
                </span>
                {isLocality && selectedLocs.length > 0 && (
                  <span style={{ fontSize: 9.5, fontWeight: 800, background: 'linear-gradient(135deg, #f43f5e, #fbbf24)', color: '#fff', borderRadius: 20, padding: '1px 6px' }}>
                    {selectedLocs.length}
                  </span>
                )}
              </div>
              {isLocality && selectedLocs.length > 0 && (
                <button onClick={() => { onChangePrefs({ ...prefs, localities: [] }); setDropSearch(''); }}
                  style={{ fontSize: 10, fontWeight: 700, color: '#ef4444', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 6, padding: '2px 8px', cursor: 'pointer', fontFamily: 'inherit' }}>
                  Clear all
                </button>
              )}
            </div>

            {isLocality && selectedLocs.length > 0 && (
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', padding: '8px 10px 4px', borderBottom: `1px solid ${dropBorder}` }}>
                {selectedLocs.map(l => (
                  <span key={l} style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 6px 3px 8px', borderRadius: 20,
                    background: 'linear-gradient(135deg, #f43f5e, #fbbf24)', color: '#fff', fontSize: 10.5, fontWeight: 700,
                  }}>
                    {l}
                    <button onClick={() => pick('locality', l)} style={{
                      display: 'flex', alignItems: 'center', background: 'rgba(255,255,255,0.25)', border: 'none', borderRadius: '50%',
                      width: 14, height: 14, cursor: 'pointer', color: '#fff', padding: 0, justifyContent: 'center',
                    }}>
                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                        <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                    </button>
                  </span>
                ))}
              </div>
            )}

            {hasSearch && (
              <div style={{ padding: '8px 10px 4px' }}>
                <div style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, border: `1px solid ${dropBorder}`,
                  background: darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)',
                }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={dropMuted} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                  <input autoFocus value={dropSearch} onChange={e => setDropSearch(e.target.value)}
                    placeholder={`Search ${openDrop}...`}
                    style={{ flex: 1, border: 'none', background: 'transparent', color: dropText, fontSize: 12, fontFamily: 'inherit', outline: 'none' }} />
                  {dropSearch && <button onClick={() => setDropSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: dropMuted, display: 'flex', padding: 0 }}>
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button>}
                </div>
              </div>
            )}

            <div style={{
              maxHeight: Math.min(200, (window.visualViewport?.height ?? window.innerHeight) - (panelH || 80) - 120), overflowY: 'auto',
              padding: '4px 6px', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain',
            }}>
              {isLocality && opts.length === 0 ? (
                <div style={{ padding: '16px 10px', textAlign: 'center' }}>
                  <div style={{ fontSize: 11.5, color: dropMuted, marginBottom: 10 }}>Pick a city first to browse localities.</div>
                  <button onClick={() => setOpenDrop('city')} style={{
                    fontSize: 12, fontWeight: 700, color: '#f43f5e', background: 'rgba(244,63,94,0.10)',
                    border: '1px solid rgba(244,63,94,0.25)', borderRadius: 8, padding: '7px 14px', cursor: 'pointer', fontFamily: 'inherit',
                  }}>
                    Choose a city →
                  </button>
                </div>
              ) : opts.filter(o => {
                const v = typeof o === 'string' ? o : o.value;
                return !dropSearch || v.toLowerCase().includes(dropSearch.toLowerCase());
              }).map(opt => {
                const val = typeof opt === 'string' ? opt : opt.value;
                const cur = prefs[openDrop];
                const isActive = isLocality
                  ? selectedLocs.includes(val)
                  : cur === val || (!cur && val === (openDrop === 'language' ? 'Any' : openDrop === 'city' ? 'Anywhere' : openDrop === 'mood' ? 'Happy' : 'Open'));
                return (
                  <button key={val} onClick={() => pick(openDrop, val)} style={{
                    display: 'flex', alignItems: 'center', gap: 8, width: '100%', padding: '8px 10px',
                    borderRadius: 8, border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                    background: isActive ? 'rgba(244,63,94,0.12)' : 'transparent',
                    color: isActive ? '#f43f5e' : dropText, fontSize: 12, fontWeight: isActive ? 700 : 500,
                  }}>
                    {isLocality && (
                      <span style={{
                        width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${isActive ? '#f43f5e' : dropBorder}`,
                        background: isActive ? '#f43f5e' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                      }}>
                        {isActive && <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"
                          strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
                      </span>
                    )}
                    {typeof opt !== 'string' && opt.icon && <span style={{ flexShrink: 0 }}>{opt.icon(13, isActive ? '#f43f5e' : dropMuted)}</span>}
                    {val}
                    {!isLocality && isActive && <svg style={{ marginLeft: 'auto', flexShrink: 0 }} width="12" height="12"
                      viewBox="0 0 24 24" fill="none" stroke="#f43f5e" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" /></svg>}
                  </button>
                );
              })}
            </div>

            {isLocality && (
              <div style={{ padding: '8px 10px 10px', borderTop: `1px solid ${dropBorder}` }}>
                <button onClick={() => setOpenDrop(null)} style={{
                  width: '100%', padding: '8px', borderRadius: 10, border: 'none', cursor: 'pointer',
                  background: 'linear-gradient(135deg, #f43f5e, #fbbf24)', color: '#fff', fontSize: 12, fontWeight: 700, fontFamily: 'inherit',
                }}>
                  {selectedLocs.length > 0 ? `Save (${selectedLocs.length} selected)` : 'Done'}
                </button>
              </div>
            )}
          </div>
        );
      })()}

      <div ref={panelRef} style={searching ? { padding: '8px 12px 10px' } : {
        background: darkMode ? 'rgba(15,15,26,0.95)' : 'rgba(255,255,255,0.96)',
        borderTop: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.07)'}`,
        backdropFilter: 'blur(16px)',
        padding: '10px 16px',
      }}>
        {searching ? (
          <SearchingPanel mmState={mmState} mmSurface={mmSurface} darkMode={darkMode} currentUser={currentUser} prefs={prefs}
            onCancel={onCancel} onEditPrefs={mmState === 'searching' ? onOpenPrefsModal : undefined} mmProgress={mmProgress} mmRinging={mmRinging} mmMatchedEarner={mmMatchedEarner}
            mmSafeWarning={mmSafeWarning} onSafeAck={onSafeAck} />
        ) : (
          <>
            {prefs && (
              <div style={{ padding: '0 0 8px' }}>
                <style>{`.rcb-chips::-webkit-scrollbar { display: none }`}</style>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <button
                    onClick={onOpenPrefsModal}
                    aria-label="Match preferences"
                    style={{
                      flexShrink: 0, width: 26, height: 26, borderRadius: 8,
                      border: '1px solid rgba(244,63,94,0.35)',
                      background: 'rgba(244,63,94,0.10)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      cursor: 'pointer', color: '#f43f5e',
                    }}
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="4" y1="6" x2="20" y2="6" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="18" x2="20" y2="18" />
                      <circle cx="8" cy="6" r="2" fill="currentColor" stroke="none" /><circle cx="16" cy="12" r="2" fill="currentColor" stroke="none" />
                      <circle cx="10" cy="18" r="2" fill="currentColor" stroke="none" />
                    </svg>
                  </button>

                  <div ref={chipsRef} className="rcb-chips" style={{
                    flex: 1, minWidth: 0, overflowX: 'auto', display: 'flex', gap: 8,
                    scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch',
                  }}>
                    <div style={{ display: 'flex', gap: 8, width: 'max-content' }}>
                      {FIELDS.map(({ key, icon, label }) => {
                        const isOpen = openDrop === key;
                        return (
                          <button key={key} onClick={() => { setOpenDrop(isOpen ? null : key); setDropSearch(''); }} style={{
                            display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700,
                            background: isOpen ? chipOpenBg : chipBg,
                            border: isOpen ? '1px solid rgba(244,63,94,0.4)' : '1px solid transparent',
                            borderRadius: 20, padding: '3px 8px', whiteSpace: 'nowrap', flexShrink: 0,
                            cursor: 'pointer', fontFamily: 'inherit',
                            transition: 'background 0.15s, color 0.15s',
                          }}>
                            <span style={{ display: 'flex', alignItems: 'center', color: isOpen ? '#f43f5e' : chipColor }}>{icon}</span>
                            <span style={{ color: isOpen ? '#f43f5e' : chipColor }}>{label}</span>
                            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.6, color: isOpen ? '#f43f5e' : chipColor }}>
                              {isOpen ? <polyline points="18 15 12 9 6 15" /> : <polyline points="6 9 12 15 18 9" />}
                            </svg>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              {BTNS.map(({ surface, label, color }, i) => (
                <motion.button
                  key={surface}
                  onClick={() => onConnect(surface)}
                  animate={{
                    boxShadow: [
                      `0 4px 14px ${color}44`,
                      `0 6px 22px ${color}70`,
                      `0 4px 14px ${color}44`,
                    ],
                  }}
                  transition={{
                    boxShadow: { duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: i * 0.5 },
                  }}
                  whileTap={{ scale: 0.9 }}
                  style={{
                    flex: 1, maxWidth: 130, padding: '11px 10px', borderRadius: 14,
                    border: 'none', cursor: 'pointer',
                    background: `linear-gradient(135deg, ${color}cc, ${color})`,
                    color: '#fff', fontSize: 13, fontWeight: 700,
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <ModeIcon mode={surface} size={14} />
                    <span>{label}</span>
                  </span>
                  <span style={{
                    display: 'flex', alignItems: 'center', gap: 3,
                    background: '#fff', borderRadius: 7, color,
                    padding: '2px 7px 2px 5px', fontSize: 10, fontWeight: 800,
                    whiteSpace: 'nowrap',
                  }}>
                    <CoinIcon size={10} darkMode={darkMode} />
                    {rateLabelFor(pricing, surface, PAYER_RATE_LABELS[surface])}
                    {pricing?.boosted && pricing?.[surface] && <span aria-hidden="true"> </span>}
                  </span>
                </motion.button>
              ))}
            </div>
          </>
        )}
      </div>

      <PeakPricingNotice pricing={pricing} darkMode={darkMode} />
    </div>
  );
}
