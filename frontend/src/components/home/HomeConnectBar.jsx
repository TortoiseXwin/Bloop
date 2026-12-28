import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import NotificationBellButton from '../shared/NotificationBellButton';
import { Phone, Video, MessageCircle, SlidersVertical, X, Target, Smile, Languages, Building2, MapPin } from 'lucide-react';
import CoinIcon from '../shared/CoinIcon';
import { PAYER_RATE_LABELS, PAYER_RATES } from '../../config/callConfig';
import { useCoins } from '../../context/CoinsContext';
import PaymentModal from '../coins/PaymentModal';
import { PREF_PURPOSE_OPTS, PREF_MOOD_OPTS, PREF_LANGUAGES, PREF_CITIES, PrefsChipsRow, DEFAULT_PREFS, localitiesForCity } from '../../config/matchPrefs';

const MIN_COINS = {
  audio: PAYER_RATES.AUDIO_PER_MIN,
  video: PAYER_RATES.VIDEO_PER_MIN,
  chat: PAYER_RATES.CHAT_PER_4_MSGS,
};

const BTNS = [
  { surface: 'audio', label: 'Audio', color: '#6366f1', glow: 'rgba(99,102,241,0.55)', Icon: Phone },
  { surface: 'video', label: 'Video', color: '#8b5cf6', glow: 'rgba(139,92,246,0.55)', Icon: Video },
  { surface: 'chat', label: 'Chat', color: '#10b981', glow: 'rgba(16,185,129,0.50)', Icon: MessageCircle },
];

const chipIco = { size: 11, strokeWidth: 2.2, 'aria-hidden': true };

function buildFields(prefs) {
  if (!prefs) return [];
  const cityLocs = prefs.city && prefs.city !== 'Anywhere' ? localitiesForCity(prefs.city) : [];
  return [
    { key: 'purpose', icon: <Target {...chipIco} />, label: prefs.purpose || DEFAULT_PREFS.purpose, opts: PREF_PURPOSE_OPTS.map(o => o.value) },
    { key: 'mood', icon: <Smile {...chipIco} />, label: prefs.mood || DEFAULT_PREFS.mood, opts: PREF_MOOD_OPTS.map(o => o.value) },
    { key: 'language', icon: <Languages {...chipIco} />, label: prefs.language || 'Any', opts: PREF_LANGUAGES },
    { key: 'city', icon: <Building2 {...chipIco} />, label: prefs.city || 'Anywhere', opts: PREF_CITIES },
    { key: 'locality', icon: <MapPin {...chipIco} />, label: prefs.locality || 'Anywhere', opts: ['Anywhere', ...cityLocs] },
  ];
}

function ChipDrop({ field, prefs, onPick, onClose, darkMode, barRef }) {
  const [search, setSearch] = useState('');
  const dropRef = useRef(null);
  const hasSearch = field.key === 'language' || field.key === 'city' || field.key === 'locality';

  const dropBg = darkMode ? '#1a1a2e' : '#ffffff';
  const dropBorder = darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
  const dropText = darkMode ? '#f0f0fa' : '#0f172a';
  const dropMuted = darkMode ? '#94a3b8' : '#64748b';

  const [dropBottom, setDropBottom] = useState(74);
  const [maxListH, setMaxListH] = useState(220);
  const updatePosRef = useRef(null);

  useEffect(() => {
    const update = () => {
      if (!barRef.current) return;
      const barH = barRef.current.getBoundingClientRect().height ?? 68;
      const vvHeight = window.visualViewport?.height ?? window.innerHeight;
      const vvOffset = window.visualViewport?.offsetTop ?? 0;
      const kbOffset = window.innerHeight - vvHeight - vvOffset;
      setDropBottom(kbOffset + barH + 6);
      setMaxListH(Math.max(120, vvHeight - barH - 80));
    };
    updatePosRef.current = update;
    update();
    window.addEventListener('resize', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, [barRef]);

  useEffect(() => {
    const handler = (e) => {
      if (dropRef.current && !dropRef.current.contains(e.target) &&
          barRef.current && !barRef.current.contains(e.target)) {
        onClose();
      }
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [onClose, barRef]);

  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const opts = hasSearch
    ? field.opts.filter(o => o.toLowerCase().includes(search.toLowerCase()))
    : field.opts;

  const cur = prefs[field.key];

  return (
    <div
      ref={dropRef}
      className="hcb-drop"
      style={{
        position: 'fixed',
        bottom: dropBottom,
        left: 12,
        right: 12,
        maxHeight: maxListH,
        display: 'flex',
        flexDirection: 'column',
        background: dropBg,
        border: `1px solid ${dropBorder}`,
        borderRadius: 16,
        boxShadow: '0 -8px 32px rgba(0,0,0,0.22)',
        zIndex: 1050,
        overflow: 'hidden',
        animation: 'hcbDropIn 0.18s cubic-bezier(0.34,1.4,0.64,1)',
      }}
    >
      <style>{`@keyframes hcbDropIn { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }`}</style>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px 8px',
          borderBottom: `1px solid ${dropBorder}`,
          flexShrink: 0,
        }}
      >
        <span style={{ fontSize: 11, fontWeight: 700, color: '#6366f1', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
          {field.key.charAt(0).toUpperCase() + field.key.slice(1)}
        </span>
        <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: dropMuted, display: 'flex', padding: 2 }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>

      {hasSearch && (
        <div style={{ padding: '8px 10px 4px', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 8, border: `1px solid ${dropBorder}`, background: darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)' }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={dropMuted} strokeWidth="2.5" strokeLinecap="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              autoFocus
              value={search}
              onChange={e => setSearch(e.target.value)}
              onBlur={() => setTimeout(() => updatePosRef.current?.(), 150)}
              placeholder={`Search ${field.key}`}
              style={{ flex: 1, border: 'none', background: 'transparent', color: dropText, fontSize: 12, fontFamily: 'inherit', outline: 'none' }}
            />
            {search && (
              <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: dropMuted, display: 'flex', padding: 0 }}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            )}
          </div>
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 6px 6px', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain' }}>
        {opts.map(opt => {
          const isActive =
            cur === opt ||
            (!cur &&
              opt ===
                (field.key === 'language'
                  ? 'Any'
                  : field.key === 'city' || field.key === 'locality'
                  ? 'Anywhere'
                  : field.key === 'mood'
                  ? DEFAULT_PREFS.mood
                  : DEFAULT_PREFS.purpose));
          return (
            <button
              key={opt}
              onClick={() => {
                onPick(field.key, opt);
                onClose();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
                padding: '8px 10px',
                borderRadius: 8,
                border: 'none',
                textAlign: 'left',
                fontFamily: 'inherit',
                cursor: 'pointer',
                background: isActive ? 'rgba(99,102,241,0.12)' : 'transparent',
                color: isActive ? '#6366f1' : dropText,
                fontSize: 12,
                fontWeight: isActive ? 700 : 500,
              }}
            >
              {opt}
              {isActive && (
                <svg style={{ marginLeft: 'auto', flexShrink: 0 }} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function HomeConnectBar({ onConnect, prefs, onChangePrefs, onOpenPrefsModal, darkMode,showButtons = true }) {
  const { totalBalance: balance } = useCoins();
  const [gate, setGate] = useState(null);
  const [openDrop, setOpenDrop] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const barRef = useRef(null);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--home-connect-bar-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--home-connect-bar-h');
    };
  }, []);

  const handleClick = (surface) => {
    const needed = MIN_COINS[surface];
    if (balance < needed) {
      setGate({
        surface,
        cost: needed,
        label: `${surface === 'audio' ? 'Audio Call' : surface === 'video' ? 'Video Call' : 'Chat'} (${needed} coins/min)`,
      });
    } else {
      onConnect(surface);
    }
  };

  const handlePick = (key, value) => {
    if (key === 'city' && prefs.locality && !localitiesForCity(value).includes(prefs.locality)) {
      onChangePrefs({ ...prefs, city: value, locality: 'Anywhere' });
    } else {
      onChangePrefs({ ...prefs, [key]: value });
    }
  };

  const hasPrefs = !!prefs;
  const FIELDS = buildFields(prefs);

  const chipBg = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.055)';
  const chipColor = darkMode ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.52)';
  const chipOpenBg = darkMode ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.11)';
  const barBgTop = darkMode ? 'rgba(10,8,24,0.55)' : 'rgba(255,255,255,0.72)';
  const barBgBottom = darkMode ? 'rgba(10,8,24,0.68)' : 'rgba(255,255,255,0.82)';
  const barBorderTop = darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.055)';
  const barBorderMid = darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.038)';

  return (
    <>
      <style>{`
        @keyframes hcbShimmer {
          0% { transform: translateX(-160%) skewX(-18deg); opacity: 0; }
          12% { opacity: 1; }
          88% { opacity: 1; }
          100% { transform: translateX(360%) skewX(-18deg); opacity: 0; }
        }
        @keyframes hcbPulse {
          0%, 100% { opacity: 0.55; }
          50% { opacity: 0.85; }
        }
        .hcb-chips::-webkit-scrollbar { display: none; }
        .hcb-btn:hover .hcb-btn-bg { filter: brightness(1.12); }
      `}</style>

      {hasPrefs && openDrop && (() => {
        const field = FIELDS.find(f => f.key === openDrop);
        return field ? (
          <ChipDrop
            field={field}
            prefs={prefs}
            onPick={handlePick}
            onClose={() => setOpenDrop(null)}
            darkMode={darkMode}
            barRef={barRef}
          />
        ) : null;
      })()}

      <motion.div
        ref={barRef}
        className="hcb-bar"
        initial={{ y: 60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 60, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        style={{
          position: 'fixed',
          bottom: showButtons ? 'env(safe-area-inset-bottom, 0px)' : 'calc(68px + env(safe-area-inset-bottom, 0px))',
          left: 0,
          right: 0,
          zIndex: 1001,
          pointerEvents: 'none',
        }}
      >
        {hasPrefs && (
          <div
            style={{
              pointerEvents: 'auto',
              background: barBgTop,
              backdropFilter: 'blur(24px) saturate(1.6)',
              WebkitBackdropFilter: 'blur(24px) saturate(1.6)',
              borderTop: `1px solid ${barBorderTop}`,
              borderRadius: '20px 20px 0 0',
              boxShadow: darkMode ? 'inset 0 1px 0 rgba(255,255,255,0.06)' : 'inset 0 1px 0 rgba(255,255,255,0.9)',
            }}
          >
            <div
              className="hcb-inner"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                padding: '9px 14px 7px',
                boxSizing: 'border-box',
              }}
            >
              <div
                className="hcb-chips"
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                  overflowX: 'auto',
                  scrollbarWidth: 'none',
                  WebkitOverflowScrolling: 'touch',
                  overscrollBehavior: 'contain',
                }}
              >
                {FIELDS.map(({ key, icon, label }) => {
                  const isOpen = openDrop === key;
                  return (
                    <button
                      key={key}
                      onClick={() => setOpenDrop(f => (f === key ? null : key))}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 3,
                        fontSize: 10,
                        fontWeight: 700,
                        color: isOpen ? '#6366f1' : chipColor,
                        background: isOpen ? chipOpenBg : chipBg,
                        border: isOpen ? '1px solid rgba(99,102,241,0.45)' : '1px solid rgba(0,0,0,0.06)',
                        borderRadius: 20,
                        padding: '3px 9px',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        transition: 'background 0.15s, color 0.15s',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', color: isOpen ? '#6366f1' : chipColor }}>{icon}</span>
                      {label}
                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ opacity: 0.6 }}>
                        {isOpen ? <polyline points="18 15 12 9 6 15" /> : <polyline points="6 9 12 15 18 9" />}
                      </svg>
                    </button>
                  );
                })}
              </div>

              <NotificationBellButton size={26} />
              <button
                onClick={() => {
                  setOpenDrop(null);
                  onOpenPrefsModal?.();
                }}
                aria-label="Match preferences"
                style={{
                  flexShrink: 0,
                  width: 26,
                  height: 26,
                  borderRadius: 8,
                  border: '1px solid rgba(244,63,94,0.38)',
                  background: 'rgba(244,63,94,0.12)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: '#f43f5e',
                }}
              >
                <SlidersVertical size={12} />
              </button>
            </div>
          </div>
        )}

        {showButtons && <div
          style={{
            pointerEvents: 'auto',
            background: barBgBottom,
            backdropFilter: 'blur(28px) saturate(1.8)',
            WebkitBackdropFilter: 'blur(28px) saturate(1.8)',
            ...(hasPrefs
              ? { borderTop: `1px solid ${barBorderMid}` }
              : { borderTop: `1px solid ${barBorderTop}`, borderRadius: '20px 20px 0 0' }),
            boxShadow: darkMode
              ? '0 -1px 0 rgba(255,255,255,0.04), inset 0 1px 0 rgba(255,255,255,0.04)'
              : '0 -1px 0 rgba(0,0,0,0.04), inset 0 1px 0 rgba(255,255,255,0.95)',
          }}
        >
          <div
            className="hcb-inner"
            style={{
              display: 'flex',
              gap: 10,
              padding: '10px 14px 12px',
              justifyContent: 'center',
              boxSizing: 'border-box',
            }}
          >
            {BTNS.map(({ surface, label, color, glow, Icon }, i) => (
              <motion.button
                key={surface}
                onClick={() => handleClick(surface)}
                initial={{ opacity: 0, y: 32, scale: 0.82 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{
                  opacity: { duration: 0.3, delay: i * 0.08 },
                  y: { type: 'spring', stiffness: 460, damping: 26, delay: i * 0.08 },
                  scale: { type: 'spring', stiffness: 460, damping: 26, delay: i * 0.08 },
                }}
                whileHover={{ scale: 1.07, y: -4, transition: { type: 'spring', stiffness: 500, damping: 22 } }}
                whileTap={{ scale: 0.88, y: 1, transition: { type: 'spring', stiffness: 700, damping: 20 } }}
                style={{
                  flex: 1,
                  padding: '9px 10px',
                  borderRadius: 16,
                  border: '1px solid rgba(255,255,255,0.25)',
                  cursor: 'pointer',
                  color: '#fff',
                  fontWeight: 700,
                  background: `linear-gradient(160deg, ${color}fe 0%, ${color} 55%, ${color}cc 100%)`,
                  boxShadow: `0 6px 24px ${glow.replace('0.55', '0.45').replace('0.50', '0.40')}, 0 2px 8px ${glow.replace('0.55', '0.20').replace('0.50', '0.18')}, inset 0 1px 0 rgba(255,255,255,0.32), inset 0 -1px 0 rgba(0,0,0,0.18)`,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  fontFamily: 'inherit',
                  WebkitTapHighlightColor: 'transparent',
                  overflow: 'hidden',
                  position: 'relative',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    inset: 0,
                    pointerEvents: 'none',
                    background: 'linear-gradient(108deg, transparent 30%, rgba(255,255,255,0.32) 50%, transparent 70%)',
                    animation: `hcbShimmer ${4.2 + i * 0.7}s ease-in-out ${i * 1.3 + 0.6}s infinite`,
                  }}
                />
                <span style={{ display: 'flex', alignItems: 'center', gap: 5, lineHeight: 1, position: 'relative' }}>
                  <Icon size={15} strokeWidth={2.2} />
                  <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: '-0.1px' }}>{label}</span>
                </span>
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2.5,
                    position: 'relative',
                    background: 'rgba(255,255,255,0.94)',
                    borderRadius: 7,
                    padding: '2.5px 7px 2.5px 5px',
                    fontSize: 9.5,
                    fontWeight: 900,
                    lineHeight: 1.4,
                    color,
                    boxShadow: '0 1px 4px rgba(0,0,0,0.12)',
                    letterSpacing: '-0.01em',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <CoinIcon size={8} />
                  {PAYER_RATE_LABELS[surface]}
                </span>
              </motion.button>
            ))}
          </div>
        </div>}
      </motion.div>

      {hasPrefs && (
        <AnimatePresence>
          {sheetOpen && (
            <>
              <motion.div
                key="overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSheetOpen(false)}
                style={{
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 'calc(68px + env(safe-area-inset-bottom))',
                  zIndex: 1100,
                  background: 'rgba(0,0,0,0.45)',
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'center',
                }}
              />
              <motion.div
                key="sheet"
                initial={{ y: '100%', opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: '100%', opacity: 0 }}
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                style={{
                  position: 'fixed',
                  bottom: 'calc(68px + env(safe-area-inset-bottom))',
                  left: 0,
                  right: 0,
                  zIndex: 1101,
                  padding: '0 0 8px',
                  background: darkMode ? '#13131f' : '#fff',
                  borderRadius: '20px 20px 0 0',
                  boxShadow: '0 -8px 40px rgba(0,0,0,0.28)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 4px' }}>
                  <div style={{ width: 36, height: 4, borderRadius: 2, background: darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)' }} />
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 18px 14px',
                    borderBottom: `1px solid ${darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)'}`,
                  }}
                >
                  <span style={{ fontSize: 15, fontWeight: 800, color: darkMode ? '#fff' : '#0f172a' }}>Match Preferences</span>
                  <button
                    onClick={() => setSheetOpen(false)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      border: `1px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`,
                      background: 'transparent',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: darkMode ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.4)',
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
                <div style={{ padding: '16px 18px' }}>
                  <PrefsChipsRow
                    prefs={prefs}
                    onChangePrefs={onChangePrefs}
                    onOpenModal={() => {
                      setSheetOpen(false);
                      onOpenPrefsModal?.();
                    }}
                    darkMode={darkMode}
                  />
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      )}

      {gate && (
        <PaymentModal
          isOpen={true}
          cost={gate.cost}
          label={gate.label}
          onClose={() => setGate(null)}
          onSuccess={() => {
            setGate(null);
            onConnect(gate.surface);
          }}
        />
      )}
    </>
  );
}
