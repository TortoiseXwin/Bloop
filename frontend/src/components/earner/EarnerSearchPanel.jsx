import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { SignalBars } from '../calls/CallStage';
import { useSignalStrength } from '../../hooks/useSignalStrength';
import { useTranslation } from 'react-i18next';
import UserAvatar from '../shared/UserAvatar';
import { useTheme } from '../../context/ThemeContext';
import { useSafeMode } from '../../context/SafeModeContext';
import { useWallet } from '../../context/WalletContext';
import { useMatchmaking } from '../../context/MatchmakingContext';
import { EARNER_MODES } from './modeConfig';
import { useEarnerAvailability, peekSetupRequest, clearSetupRequest } from './useEarnerAvailability';
import { useEarnerSearchStatus } from './useEarnerSearchStatus';
import { LIVE_ICON, PAUSE_ICON } from './EarnerSearchPill';
import { todayCallStats } from './callStats';
import { useRateCard, earnerRatePaise } from '../../utils/rateCard';
import { callsAPI, profileAPI } from '../../api';
import useFunRomanticEnabled from '../../hooks/useFunRomanticEnabled';
import { refreshUser } from '../../utils/user';
import { PreferencesModal, getStoredPrefs, PREF_PURPOSE_OPTS, PREF_MOOD_OPTS, PREF_LANGUAGES, PREF_CITIES, localitiesForCity } from '../../config/matchPrefs';
import { EARNER_RATE_LABELS_FLAT } from '../../config/callConfig';
import useTierCatalog from '../../hooks/useTierCatalog';
import { TierStar } from '../shared/TierStar';
import useDemandBoost, { formatSlotTime } from '../../hooks/useDemandBoost';

/* Earner search status - expanded. Offline = setup (pick modes, then Start matching or wait for the
   countdown); live = searching. Full page on /earner-standby (shrinks to EarnerSearchPill);
   `embedded` on the Calls page fills the content area between the navs and never shrinks. */

const AUTO_MINIMISE_MS = 60_000;
const SETUP_SECS = 5;
const ALL_ON = { audio: true, video: true, chat: true };
const BRAND = '#f43f5e';
const GREEN = '#10b981';
const AMBER = '#f59e0b';
const DOTS = ['#f43f5e', '#fb7185', '#fbbf24'];
const RING_MASK = 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))';

function Glyph({ children, size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {children}
    </svg>
  );
}

function MiniSwitch({ on, c }) {
  return (
    <span aria-hidden style={{ position: 'relative', width: 30, height: 18, flexShrink: 0, borderRadius: 999, background: on ? GREEN : c.fill2, transition: 'background .2s' }}>
      <span style={{ position: 'absolute', top: 2, left: on ? 14 : 2, width: 14, height: 14, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 3px rgba(0,0,0,0.25)', transition: 'left .2s cubic-bezier(.4,0,.2,1)' }} />
    </span>
  );
}

/* "Matching on" - the payer card's brief, earner edition: every availability setting in one place.
   Each preference opens the same centred picker (search on long lists; locality is multi-select). */
const MODE_CONFIRM = {
  safe: {
    icon: <path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-4z" />,
    accent: '#d97706',
    iconBg: 'rgba(245,158,11,0.14)',
    grad: 'linear-gradient(135deg,#f59e0b,#d97706)',
    on: {
      heading: 'Turn on Safe Mode?',
      line: 'Keep every call respectful and genuine.',
      points: ['Safe Mode communicates your conversation boundary', 'You can end, block, or report an interaction', 'Explicit or sexual content is prohibited in every mode'],
      cta: 'Turn on Safe Mode',
    },
    off: {
      heading: 'Turn off Safe Mode?',
      line: "You'll go back to standard matching and the badge will be removed.",
      cta: 'Turn off',
    },
  },
  naughty: {
    icon: <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />,
    accent: '#e11d48',
    iconBg: 'rgba(244,63,94,0.12)',
    grad: 'linear-gradient(135deg,#fb7185,#e11d48)',
    on: {
      heading: 'Turn on Fun & Romantic?',
      line: 'Express a preference for playful, non-explicit flirting.',
      points: ['Callers see a heads-up before connecting', 'You can still end or report any call', "You can turn it off anytime"],
      cta: 'Turn on Fun & Romantic',
    },
    off: {
      heading: 'Turn off Fun & Romantic?',
      line: "You'll go back to standard matching and the badge will be removed.",
      cta: 'Turn off',
    },
  },
};

function ToggleConfirmModal({ which, turningOn, onConfirm, onCancel, c: theme, darkMode }) {
  const cfg = MODE_CONFIRM[which];
  const side = turningOn ? cfg.on : cfg.off;
  // The dialog is creamy white in dark mode too, so it needs the light palette's dark text.
  const c = darkMode
    ? { ...theme, page: '#fbf6ec', ink: '#0f172a', sub: 'rgba(15,23,42,.64)', line: 'rgba(15,23,42,.12)' }
    : theme;
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return createPortal(
    <div onClick={onCancel} style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-labelledby="mode-confirm-title"
        style={{ width: '100%', maxWidth: 340, borderRadius: 24, background: c.page, border: `1px solid ${c.line}`,
          boxShadow: '0 24px 60px rgba(0,0,0,0.35)', padding: '22px 18px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', animation: 'espPop .22s ease-out both' }}>
        <div aria-hidden style={{ width: 52, height: 52, borderRadius: 16, display: 'grid', placeItems: 'center', background: cfg.iconBg, color: cfg.accent, marginBottom: 12, opacity: turningOn ? 1 : 0.7 }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill={turningOn ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{cfg.icon}</svg>
        </div>
        <div id="mode-confirm-title" style={{ fontSize: 16, fontWeight: 800, letterSpacing: '-0.01em', color: c.ink, textAlign: 'center' }}>{side.heading}</div>
        <div style={{ fontSize: 13, color: c.sub, textAlign: 'center', lineHeight: 1.45, marginTop: 4, maxWidth: 270 }}>{side.line}</div>
        {side.points && (
          <ul style={{ listStyle: 'none', margin: '14px 0 0', padding: '10px 12px', width: '100%', boxSizing: 'border-box', borderRadius: 14, background: cfg.iconBg, display: 'flex', flexDirection: 'column', gap: 7 }}>
            {side.points.map(p => (
              <li key={p} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, lineHeight: 1.4, color: c.ink }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={cfg.accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                  style={{ flexShrink: 0, marginTop: 1 }} aria-hidden><polyline points="20 6 9 17 4 12" /></svg>
                <span>{p}</span>
              </li>
            ))}
          </ul>
        )}
        <div style={{ display: 'flex', gap: 8, width: '100%', marginTop: 16 }}>
          <button onClick={onCancel} style={{ flex: 1, height: 42, borderRadius: 999, border: '1.5px solid ' + c.line, background: 'transparent', color: c.sub,
            fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
            Cancel
          </button>
          <button autoFocus onClick={onConfirm} style={{
            flex: 2, height: 42, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13.5, fontWeight: 700,
            ...(turningOn
              ? { border: 'none', background: cfg.grad, color: '#fff', boxShadow: `0 8px 20px -8px ${cfg.accent}` }
              : { border: `1.5px solid ${c.line}`, background: 'transparent', color: c.ink }),
          }}>
            {side.cta}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function TierRow({ tierKey, sub }) {
  const { nameOf, colorOf } = useTierCatalog();
  const color = colorOf(tierKey);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10, padding: '6px 10px', borderRadius: 10, background: `${color}10`, border: `1px solid ${color}33` }}>
      <TierStar color={color} size={13} />
      <span style={{ fontSize: 11, fontWeight: 700, color }}>{nameOf(tierKey)}</span>
      <span style={{ marginLeft: 'auto', fontSize: 10.5, fontWeight: 500, color: sub }}>Your current tier</span>
    </div>
  );
}

// Small "of total" sign under today's minutes: boost bonus minutes out of paid (non-promo) minutes talked.
function BonusNote({ bonus, total }) {
  const b = Math.round(bonus);
  const of = Math.max(b, Math.round(total));
  return (
    <span title="Bonus minutes from boosts, out of paid minutes talked today (promo minutes excluded)"
      style={{ fontSize: 9.5, fontWeight: 800, color: '#ea580c', whiteSpace: 'nowrap' }}>
      🔥 {b} bonus of {of}
    </span>
  );
}

function MatchingOn({ boost = 1, bonusMinutes = 0, paidMinutes = 0, c, t, stats, money, modes, onToggleMode, safeMode, onToggleSafe, naughtyMode, onToggleNaughty, showNaughty = true, prefs, onEditPrefs, onPickPref, openPick, setOpenPick, rateLabel, note, liveNote, disabled, earnerTier, payerCount, signalLevel = 3, signalMs = null, darkMode }) {
  const [query, setQuery] = useState('');
  const [confirmModal, setConfirmModal] = useState(null); // { which: 'safe' | 'naughty', turningOn: bool, action: fn }
  useEffect(() => { setQuery(''); }, [openPick]);
  useEffect(() => {
    if (!openPick) return;
    const onKey = e => { if (e.key === 'Escape') setOpenPick(null); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [openPick, setOpenPick]);

  const locs = Array.isArray(prefs?.localities) ? prefs.localities : [];
  const hasCity = !!prefs?.city && prefs.city !== 'Anywhere';
  const plain = list => list.map(value => ({ value }));
  const toggles = [
    ...EARNER_MODES.map(m => ({
      key: m.key, k: t(`earnerSearch.mode.${m.key}`), on: !!modes[m.key] ? true : false,
      v: modes[m.key] ? rateLabel(m.key) : t('earnerSearch.matchingOn.off'),
      color: m.color,
      onClick: () => onToggleMode(m.key),
    })),
    ...(showNaughty ? [{ key: 'safe', k: t('earnerSearch.matchingOn.safe'), on: safeMode, onClick: () => setConfirmModal({ which: 'safe', turningOn: !safeMode, action: onToggleSafe }),
      v: t(safeMode ? 'earnerSearch.matchingOn.on' : 'earnerSearch.matchingOn.off'), color: AMBER }] : []),
    ...(showNaughty ? [{ key: 'naughty', k: 'Fun & Romantic 💕', on: naughtyMode, onClick: () => setConfirmModal({ which: 'naughty', turningOn: !naughtyMode, action: onToggleNaughty }), v: naughtyMode ? 'On' : 'Off', color: '#f43f5e' }] : []),
  ];
  const picks = [
    {
      field: 'language', k: t('earnerSearch.matchingOn.language'), current: prefs.language || 'Any', opts: plain(PREF_LANGUAGES),
      label: v => (v === 'Any' ? t('earnerSearch.matchingOn.anyLanguage') : v),
    },
    {
      field: 'city', k: t('earnerSearch.matchingOn.city'), current: prefs.city || 'Anywhere', opts: plain(PREF_CITIES),
      label: v => (v === 'Anywhere' ? t('earnerSearch.matchingOn.anywhere') : v),
    },
    hasCity ? {
      field: 'localities', multi: true, k: t('earnerSearch.matchingOn.locality'), current: locs, opts: plain(localitiesForCity(prefs.city)),
      summary: locs.length ? (locs.length > 2 ? `${locs.slice(0, 2).join(', ')} +${locs.length - 2}` : locs.join(', ')) : t('earnerSearch.matchingOn.allOf', { city: prefs.city }),
      label: v => v, highlight: true,
    } : null,
    {
      field: 'purpose', k: t('earnerSearch.matchingOn.purpose'), current: prefs.purpose || 'Exploring', opts: PREF_PURPOSE_OPTS,
      label: v => (v === 'Exploring' ? t('earnerSearch.matchingOn.anyPurpose') : v),
    },
    {
      field: 'mood', k: t('earnerSearch.matchingOn.vibe'), current: prefs.mood || 'Exploring', opts: PREF_MOOD_OPTS,
      label: v => (v === 'Any' || v === 'Exploring' ? t('earnerSearch.matchingOn.anyVibe') : v), highlight: true,
    },
  ].filter(Boolean).map(p => ({
    ...p,
    v: p.multi ? p.summary : p.label(p.current),
    any: p.multi ? !p.current.length : ['Any', 'Anywhere', 'Exploring'].includes(p.current),
  }));
  const picker = openPick ? picks.find(p => p.field === openPick) : null;
  const q = query.trim().toLowerCase();
  const shown = picker ? picker.opts.filter(o => !q || picker.label(o.value).toLowerCase().includes(q)) : [];

  const itemBase = { minWidth: 0, paddingLeft: 9, borderTop: 'none', borderRight: 'none', borderBottom: 'none', background: 'none', textAlign: 'left', fontFamily: 'inherit', cursor: 'pointer' };
  const kStyle = { fontSize: 10.5, fontWeight: 600, color: c.muted };
  const vStyle = active => ({ fontSize: 13, fontWeight: active ? 700 : 500, color: active ? c.ink : c.sub, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
  const optionRow = selected => ({ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '10px', borderRadius: 12, border: 'none',
    background: selected ? c.brandSoft : 'transparent', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' });
  const mark = (selected, multi) => (multi ? (
    <span aria-hidden style={{ flexShrink: 0, width: 18, height: 18, borderRadius: 5, border: `2px solid ${selected ? BRAND : c.line}`,
      background: selected ? BRAND : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {selected && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
    </span>
  ) : (
    selected && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={BRAND} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><polyline points="20 6 9 17 4 12" /></svg>
  ));

  return (
    <section style={{ flex: '0 0 auto', padding: '12px 14px', borderRadius: 18, background: c.card, backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
      border: boost > 1 ? '1px solid rgba(249,115,22,0.5)' : `1px solid ${c.line}`, boxShadow: '0 8px 24px rgba(15,23,42,0.06)', ...(boost > 1 ? { animation: 'espBoostGlow 2.2s ease-in-out infinite' } : null) }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 800, color: BRAND, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 10 }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><line x1="4" y1="7" x2="20" y2="7" /><circle cx="15" cy="7" r="2.2" fill="currentColor" /><line x1="4" y1="17" x2="20" y2="17" /><circle cx="9" cy="17" r="2.2" fill="currentColor" /></svg>
        {t('earnerSearch.matchingOn.title')}
        {boost > 1 && (
          <span role="status" aria-label={`${boost}x boost active`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 8px', borderRadius: 999,
            background: 'linear-gradient(135deg,#f97316,#ef4444 60%,#dc2626)', color: '#fff', fontSize: 10, fontWeight: 900, lineHeight: 1.3, letterSpacing: '0.02em',
            textShadow: '0 1px 2px rgba(0,0,0,0.25)', border: '1px solid rgba(255,255,255,0.28)' }}>
            🔥 {boost}x
          </span>
        )}
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          <SignalBars level={signalLevel} ms={signalMs} darkMode={darkMode} />
          <button type="button" className="esp-act" onClick={onEditPrefs} aria-label={t('earnerSearch.matchingOn.editAria')}
            style={{ height: 24, padding: '0 10px', borderRadius: 999, border: `1px solid ${c.line}`, background: c.page, color: BRAND, fontSize: 11, fontWeight: 700, letterSpacing: 0, textTransform: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
            {t('earnerSearch.matchingOn.edit')}
          </button>
        </span>
      </div>

      {earnerTier && <TierRow tierKey={earnerTier} sub={c.sub} />}

      {stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginBottom: 12 }}>
          {[
            { key: 'calls', k: t('earnerSearch.matchingOn.callsToday'), v: stats.calls },
            { key: 'minutes', k: t('earnerSearch.matchingOn.minutesToday'), v: t('earnerSearch.matchingOn.minutesValue', { count: stats.minutes }), bonus: true },
            { key: 'boost', k: t('earnerSearch.matchingOn.activeBoost'), v: boost > 1 ? `🔥 ${boost}x` : '1x', color: boost > 1 ? '#ea580c' : undefined },
          ].map(s => (
            <div key={s.key} style={{ minWidth: 0, padding: '8px 10px', borderRadius: 12, background: c.page, border: s.key === 'boost' && boost > 1 ? '1px solid rgba(249,115,22,0.5)' : `1px solid ${c.line}` }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: s.color || c.gold, fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.v}</div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: c.live, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.k}</div>
              {s.bonus && bonusMinutes > 0 && <BonusNote bonus={bonusMinutes} total={paidMinutes} />}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px 14px' }}>
        {toggles.map(item => (
          <button key={item.key} type="button" className="esp-act" role="switch" aria-checked={!!item.on} onClick={item.onClick} disabled={disabled}
            style={{ ...itemBase, borderLeft: `2px solid ${item.on ? (item.key === 'safe' && item.on ? AMBER : item.color) : c.line}`, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ ...kStyle, display: 'block', color: item.color }}>{item.k}</span>
              <span style={{ ...vStyle(item.on), display: 'block', color: item.key === 'safe' && item.on ? AMBER : undefined }}>{item.v}</span>
            </span>
            <MiniSwitch on={item.on} c={c} />
          </button>
        ))}
      </div>
      <div style={{ height: 1, background: c.line, margin: '12px 0' }} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px 14px' }}>
        {picks.map(item => (
          <React.Fragment key={item.field}>
            <button type="button" className="esp-act" aria-haspopup="dialog" aria-expanded={openPick === item.field}
              aria-label={t('earnerSearch.matchingOn.editItem', { item: item.k, value: item.v })}
              onClick={() => setOpenPick(item.field)}
              style={{ ...itemBase, borderLeft: `2px solid ${item.any ? c.line : c.brandSoft}`, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...kStyle, display: 'block' }}>{item.k}</span>
                <span style={{ ...vStyle(item.any), display: 'block', ...(item.highlight && !item.any ? { color: BRAND } : {}) }}>{item.v}</span>
              </span>
              <span aria-hidden style={{ flexShrink: 0, width: 24, height: 24, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: c.fill2, color: BRAND }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
              </span>
            </button>
          </React.Fragment>
        ))}
      </div>
      <div style={{ fontSize: 11.5, color: liveNote ? GREEN : c.sub, fontWeight: liveNote ? 600 : 400, marginTop: 10, lineHeight: 1.45 }}>{note}</div>

      {/* Preference picker - centred popup above everything (navs included) */}
      {picker && createPortal(
        <div onClick={() => setOpenPick(null)}
          style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div role="dialog" aria-modal="true" aria-label={picker.k} onClick={e => e.stopPropagation()}
            style={{ width: '100%', maxWidth: 380, maxHeight: '80vh', display: 'flex', flexDirection: 'column', borderRadius: 20,
              background: c.page, border: `1px solid ${c.line}`, boxShadow: '0 24px 60px rgba(0,0,0,0.35)', animation: 'espPop .22s ease-out both' }}>
            <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 10px 10px 18px' }}>
              <span style={{ fontSize: 15, fontWeight: 800, color: c.ink }}>{picker.k}</span>
              <button type="button" className="esp-act" onClick={() => setOpenPick(null)} aria-label={t('earnerSearch.close')}
                style={{ width: 30, height: 30, borderRadius: '50%', border: 'none', background: c.fill2, color: c.sub, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><path d="M18 6L6 18M6 6l12 12" /></svg>
              </button>
            </div>
            {picker.opts.length > 8 && (
              <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={t('earnerSearch.matchingOn.search')} aria-label={t('earnerSearch.matchingOn.search')} autoFocus
                style={{ flexShrink: 0, margin: '0 8px 8px', height: 38, padding: '0 12px', borderRadius: 10, border: `1px solid ${c.line}`,
                  background: c.fill, color: c.ink, fontSize: 13.5, fontFamily: 'inherit', outline: 'none' }} />
            )}
            <div role="listbox" aria-label={picker.k} aria-multiselectable={picker.multi ? true : undefined} style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
              {picker.multi && !q && (
                <button type="button" role="option" aria-selected={!picker.current.length} className="esp-act"
                  onClick={() => onPickPref(picker.field, [])}
                  style={optionRow(!picker.current.length)}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: c.ink }}>{t('earnerSearch.matchingOn.allOf', { city: prefs.city })}</span>
                  {mark(!picker.current.length, true)}
                </button>
              )}
              {shown.map(o => {
                const selected = picker.multi ? picker.current.includes(o.value) : picker.current === o.value;
                const choose = () => {
                  if (picker.multi) onPickPref(picker.field, selected ? picker.current.filter(x => x !== o.value) : [...picker.current, o.value]);
                  else { onPickPref(picker.field, o.value); setOpenPick(null); }
                };
                return (
                  <button key={o.value} type="button" role="option" aria-selected={selected} className="esp-act" onClick={choose} style={optionRow(selected)}>
                    {o.icon && <span aria-hidden style={{ flexShrink: 0, width: 32, height: 32, borderRadius: '50%',
                      background: selected ? 'transparent' : c.fill2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{o.icon(16, selected ? BRAND : c.sub)}</span>}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 14, fontWeight: 700, color: c.ink }}>{picker.label(o.value)}</span>
                      {o.desc && <span style={{ display: 'block', fontSize: 11.5, color: c.sub, marginTop: 1 }}>{o.desc}</span>}
                    </span>
                    {mark(selected, picker.multi)}
                  </button>
                );
              })}
              {!shown.length && (
                <div style={{ padding: '18px 10px', textAlign: 'center', fontSize: 13, color: c.sub }}>{t('earnerSearch.matchingOn.noResults')}</div>
              )}
            </div>
            {picker.multi && (
              <button type="button" className="esp-act" onClick={() => setOpenPick(null)}
                style={{ flexShrink: 0, margin: '8px 8px 2px', height: 40, borderRadius: 999, border: 'none', background: c.ink,
                  color: c.page, fontSize: 13.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                {t('earnerSearch.matchingOn.done')}
              </button>
            )}
          </div>
        </div>,
        document.body,
      )}
      {confirmModal && (
        <ToggleConfirmModal
          which={confirmModal.which}
          turningOn={confirmModal.turningOn}
          darkMode={darkMode}
          onConfirm={() => { confirmModal.action(); setConfirmModal(null); }}
          onCancel={() => setConfirmModal(null)}
        />
      )}
    </section>
  );
}

/* Slide to go online - drag the knob (or swipe anywhere on the pill) to the end. A tap nudges the knob and
   swaps in the hint; keyboard / assistive activation (click with detail 0) goes straight through.
   onComplete may return false (e.g. verification gate) to spring the knob back. */
const SLIDE_KNOB = 48;
const SLIDE_PAD = 6;
const SLIDE_DONE = 0.85;

function SlideToGoOnline({ label, hintLabel, busyLabel, busy, onComplete, boost = 1 }) {
  const trackRef = useRef(null);
  const drag = useRef(null);
  const alive = useRef(true);
  const maxRef = useRef(1);
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [done, setDone] = useState(false);
  const [tap, setTap] = useState(0);
  const [hint, setHint] = useState(false);

  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    if (!hint) return;
    const id = setTimeout(() => setHint(false), 1800);
    return () => clearTimeout(id);
  }, [hint, tap]);

  const measure = () => { maxRef.current = Math.max(1, (trackRef.current?.clientWidth || 0) - SLIDE_KNOB - SLIDE_PAD * 2); };
  const buzz = ms => { try { navigator.vibrate?.(ms); } catch { /* unsupported */ } };

  const complete = () => {
    measure();
    setDragging(false);
    setX(maxRef.current);
    setDone(true);
    buzz(18);
    Promise.resolve(onComplete()).catch(() => false).then(ok => {
      if (ok === false && alive.current) { setDone(false); setX(0); }
    });
  };

  const onPointerDown = e => {
    if (busy || done || (e.pointerType === 'mouse' && e.button !== 0)) return;
    measure();
    drag.current = { id: e.pointerId, startX: e.clientX, from: x, moved: false, armed: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setDragging(true);
  };

  const onPointerMove = e => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    if (Math.abs(dx) > 4) d.moved = true;
    const next = Math.max(0, Math.min(maxRef.current, d.from + dx));
    const armed = next >= maxRef.current * SLIDE_DONE;
    if (armed && !d.armed) buzz(8);
    d.armed = armed;
    setX(next);
  };

  const onPointerEnd = e => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (e.type === 'pointerup' && d.armed) { complete(); return; }
    setX(0);
    if (e.type === 'pointerup' && !d.moved) { setTap(n => n + 1); setHint(true); }
  };

  const onClick = e => { if (e.detail === 0 && !busy && !done) complete(); };

  const p = Math.min(1, x / maxRef.current);
  const armed = done || p >= SLIDE_DONE;
  const settle = (...props) => (dragging ? 'none' : props.map(pr => `${pr} .45s cubic-bezier(.22,1,.36,1)`).join(', '));
  const knobState = dragging ? 'is-drag' : done || x ? '' : hint ? 'is-tap' : 'is-idle';

  const boosted = boost > 1;
  return (
    <span style={{ position: 'relative', display: 'block', width: '100%', maxWidth: 320, margin: '0 auto' }}>
      <button ref={trackRef} type="button" className={`esp-slide${boosted ? ' is-boost' : ''}${done ? ' is-done' : ''}`} disabled={busy || done} aria-busy={done || undefined}
        aria-label={boosted ? `${label} - ${boost}x boost active` : undefined}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onClick={onClick}>
        <span className="esp-slide-fill" aria-hidden style={{ width: x + SLIDE_KNOB + SLIDE_PAD * 2, opacity: done ? 1 : Math.min(1, p * 5), transition: settle('width', 'opacity') }} />
        <span className="esp-slide-label" style={{ opacity: done ? 1 : Math.max(0, 1 - p * 1.6), transform: `translateX(${done ? 0 : p * 18}px)`, transition: settle('opacity', 'transform') }}>
          {done ? busyLabel : hint ? hintLabel : label}
        </span>
        <span className="esp-slide-chev" aria-hidden style={{ opacity: done ? 0 : Math.max(0, 1 - p * 2.2), transition: settle('opacity') }}>
          {[0, 1, 2].map(i => (
            <svg key={i} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ animationDelay: `${i * 0.16}s` }}>
              <polyline points="9 5 16 12 9 19" />
            </svg>
          ))}
        </span>
        <span className={`esp-slide-knob ${knobState}`} aria-hidden style={{ transform: `translateX(${x}px)`, transition: settle('transform') }}>
          {done
            ? <span style={{ width: 20, height: 20, borderRadius: '50%', border: '2.5px solid ' + (GREEN + '33'), borderTopColor: GREEN, animation: 'espSpin .8s linear infinite' }} />
            : <Glyph size={18}>{LIVE_ICON}</Glyph>}
        </span>
      </button>
      {boosted && !done && (
        // Outside the clipped track and absolutely positioned, so it never changes the slider's size or label.
        <span aria-hidden style={{ position: 'absolute', top: -9, right: -4, padding: '2px 7px', borderRadius: 999, background: '#fff', color: '#dc2626', fontSize: 10,
          fontWeight: 900, lineHeight: 1.3, letterSpacing: '0.02em', boxShadow: '0 2px 8px rgba(220,38,38,0.35)', border: '1px solid rgba(220,38,38,0.25)', pointerEvents: 'none' }}>
          🔥 {boost}x
        </span>
      )}
    </span>
  );
}

export default function EarnerSearchPanel({ embedded = false }) {
  const { t, i18n } = useTranslation();
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const mm = useMatchmaking();
  const av = useEarnerAvailability();
  const status = useEarnerSearchStatus(av);
  const { safeMode, toggleSafeMode } = useSafeMode();
  const [naughtyMode, setNaughtyMode] = useState(() => { try { return JSON.parse(localStorage.getItem('user') || '{}').naughty_mode || false; } catch { return false; } });
  const funRomanticEnabled = useFunRomanticEnabled();
  const { earnerTier } = useWallet();
  const rateCard = useRateCard();
  const { boost, bonusMinutes, paidMinutes, goal, nextBoost } = useDemandBoost();
  const user = useMemo(() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } }, []);
  const { phase } = status;

  // Seconds left on the naughty-mode request - the server auto-accepts at the same moment.
  const naughtyExpiresAt = mm.naughtyRequest?.expiresAt ?? null;
  const [naughtyLeft, setNaughtyLeft] = useState(null);
  useEffect(() => {
    if (!naughtyExpiresAt) { setNaughtyLeft(null); return; }
    const tick = () => setNaughtyLeft(Math.max(0, Math.ceil((naughtyExpiresAt - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [naughtyExpiresAt]);

  // Setup (offline) state: a "Go online" tap arrives with a request => everything granted pre-selected + countdown.
  const [setupReq] = useState(() => peekSetupRequest());
  useEffect(() => { clearSetupRequest(); }, []);
  const [draft, setDraft] = useState(() => setupReq?.modes || ALL_ON);
  const [countdown, setCountdown] = useState(setupReq ? SETUP_SECS : null);
  const [starting, setStarting] = useState(false);
  const [prefs, setPrefs] = useState(getStoredPrefs);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [openPick, setOpenPick] = useState(null); // 'purpose' | 'mood' dropdown
  const [kick, setKick] = useState(0);
  const [stats, setStats] = useState(null);
  // Embedded (calls page) offline = a single "Go online" landing; setup only appears after that tap.
  const [landing, setLanding] = useState(embedded && !setupReq);
  const [goingOnline, setGoingOnline] = useState(false);

  useEffect(() => {
    let alive = true;
    callsAPI.getHistory(50)
      .then(r => { if (alive) setStats(todayCallStats(r.data?.calls || [])); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Standby focus gives priority matching while this page is open.
  useEffect(() => {
    if (!mm.featureEnabled) return;
    mm.setStandbyFocus();
    return () => mm.restoreBrowsingFocus();
    // eslint-disable-line react-hooks/exhaustive-deps
  }, [mm.featureEnabled]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dropping back to offline mid-session resets the setup to everything on (no auto-start).
  const prevPhase = useRef(phase);
  useEffect(() => {
    if (phase === 'offline' && prevPhase.current !== 'offline') {
      setDraft(ALL_ON);
      setCountdown(null);
      if (embedded) setLanding(true);
    }
    prevPhase.current = phase;
  }, [phase, embedded]);

  // Hide the bottom nav on the Calls page unless actively searching.
  // Two separate effects so phase changes never trigger the cleanup path -
  // that avoids a frame where the nav briefly flashes visible between states.
  useEffect(() => {
    if (!embedded) return;
    window.dispatchEvent(new CustomEvent('bloop:nav-hidden', { detail: phase !== 'searching' }));
  }, [embedded, phase]);
  useEffect(() => {
    if (!embedded) return;
    return () => window.dispatchEvent(new CustomEvent('bloop:nav-hidden', { detail: false }));
  }, [embedded]);

  const minimise = useCallback(() => {
    if (embedded) { setLanding(true); setCountdown(null); }
    else if (location.state?.from && location.key !== 'default') navigate(-1);
    else navigate('/home', { replace: true });
  }, [embedded, location, navigate]);

  // Landing "Go online": devices are asked for on this slide, then setup opens in place with its countdown.
  // The short floor lets the slider's success state land before setup replaces it.
  const goOnlineHere = async () => {
    setGoingOnline(true);
    let ok = false;
    try {
      [ok] = await Promise.all([av.goOnline({ inline: true }), new Promise(r => setTimeout(r, 450))]);
    } catch (err) {
      console.error('[earner] goOnline failed:', err?.message || err);
    } finally {
      setGoingOnline(false);
    }
    if (!ok) return false;
    const req = peekSetupRequest();
    clearSetupRequest();
    setDraft(req?.modes || ALL_ON);
    setCountdown(SETUP_SECS);
    setLanding(false);
    return true;
  };

  const draftOn = draft.audio || draft.video || draft.chat;

  // `auto` (countdown) must not re-show the device sheet goOnline just showed; a tap on Start still does.
  const start = async ({ auto = false } = {}) => {
    setStarting(true);
    setCountdown(null);
    try {
      await av.startMatching(draft, { inline: embedded, silent: auto });
    } catch (err) {
      console.error('[earner] startMatching failed:', err?.message || err);
    } finally {
      setStarting(false);
    }
  };
  const startRef = useRef(start);
  startRef.current = start;

  // Setup countdown - starts matching with the current picks when it runs out.
  useEffect(() => {
    if (phase !== 'offline' || countdown == null || prefsOpen || openPick || starting || !draftOn) return;
    if (countdown <= 0) { startRef.current({ auto: true }); return; }
    const id = setTimeout(() => setCountdown(n => n - 1), 1000);
    return () => clearTimeout(id);
  }, [phase, countdown, prefsOpen, openPick, starting, draftOn]);
  const restartCountdown = () => setCountdown(n => (n == null ? n : SETUP_SECS));

  // Full page shrinks to the pill after a minute (any tap restarts it); embedded never shrinks.
  useEffect(() => {
    if (embedded || phase !== 'searching' || prefsOpen || openPick) return;
    const id = setTimeout(minimise, AUTO_MINIMISE_MS);
    return () => clearTimeout(id);
  }, [embedded, phase, prefsOpen, openPick, kick, av.avail, safeMode, minimise]);

  const stop = () => { av.goOffline(); minimise(); };

  const { level: signalLevel, ms: signalMs } = useSignalStrength();

  const setup = phase === 'offline';
  const searching = phase === 'searching';
  const ringing = phase === 'ringing';
  const needsResume = phase === 'paused' || phase === 'expired';

  const onToggleMode = k => {
    if (setup) { setDraft(d => ({ ...d, [k]: !d[k] })); restartCountdown(); }
    else av.toggleMode(k);
  };

  // Safe-mode and naughty (romantic) mode are mutually exclusive.
  const onToggleSafe = () => {
    if (!safeMode && naughtyMode) {
      // Turning safe ON - turn naughty OFF first
      setNaughtyMode(false);
      profileAPI.updateProfile({ naughty_mode: false }).catch(() => {});
    }
    toggleSafeMode();
    restartCountdown();
  };
  const onToggleNaughty = async () => {
    const next = !naughtyMode;
    setNaughtyMode(next); // optimistic; reconciled below by refreshUser()
    // Turning romantic ON - turn safe-mode OFF
    if (next && safeMode) toggleSafeMode();
    try {
      await profileAPI.updateProfile({ naughty_mode: next });
    } catch (err) {
      console.error('[naughty_mode] save failed:', err?.message || err);
    }
    const fresh = await refreshUser();
    if (fresh && fresh.naughty_mode !== undefined) setNaughtyMode(!!fresh.naughty_mode);
    restartCountdown();
  };
  const onSavePrefs = next => {
    setPrefs(next);
    try { localStorage.setItem('matchPrefs', JSON.stringify(next)); window.dispatchEvent(new CustomEvent('matchPrefs:change', { detail: next })); } catch { /* ignore */ }
    restartCountdown();
  };

  // Calm neutral base with one faint live-green glow; cards are glass on top. Colour is saved for the main action.
  const c = darkMode
    ? {
      page: '#130f1a', ink: '#f5f5f7', sub: 'rgba(255,255,255,.66)', muted: 'rgba(255,255,255,.42)', line: 'rgba(255,255,255,0.1)',
      fill: 'rgba(255,255,255,0.05)', fill2: 'rgba(255,255,255,0.09)', brandSoft: 'rgba(244,63,94,0.16)',
      card: 'rgba(255,255,255,0.055)', glass: 'rgba(19,15,26,0.72)', live: '#34d399', gold: '#fbbf24',
      bg: 'radial-gradient(80% 50% at 50% 28%, rgba(16,185,129,0.12) 0%, transparent 70%), #130f1a',
    }
    : {
      page: '#fbf8f6', ink: '#0f172a', sub: 'rgba(15,23,42,0.64)', muted: 'rgba(15,23,42,0.45)', line: 'rgba(15,23,42,0.09)',
      fill: 'rgba(15,23,42,0.035)', fill2: 'rgba(15,23,42,0.06)', brandSoft: 'rgba(244,63,94,0.1)',
      card: 'rgba(255,255,255,0.78)', glass: 'rgba(251,248,246,0.82)', live: '#047857', gold: '#b45309',
      bg: 'radial-gradient(80% 50% at 50% 28%, rgba(16,185,129,0.09) 0%, transparent 70%), #fbf8f6',
    };

  const rates = { audio: earnerRatePaise(rateCard, earnerTier, 'audio'), video: earnerRatePaise(rateCard, earnerTier, 'video') };
  const money = useMemo(() => new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'INR', minimumFractionDigits: 2 }), [i18n.language]);
  const rateLabel = k => (k === 'chat' ? EARNER_RATE_LABELS_FLAT.chat : t('earnerSearch.perMin', { amount: money.format(rates[k] / 100) }));

  const accent = ringing ? AMBER : needsResume ? AMBER : BRAND;
  const title = setup ? t('earnerSearch.setup.title') : status.title;
  const stage = setup
    ? (countdown != null && draftOn ? t('earnerSearch.setup.countdown', { count: countdown }) : t('earnerSearch.setup.sub'))
    : status.stage;

  const hasPhoto = !!user?.profile_picture;
  const initial = (user?.name || user?.username || 'Y').trim().charAt(0).toUpperCase();

  const btn = { height: 48, borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 };
  const primaryBtn = { ...btn, flex: 1, border: 'none', background: needsResume ? AMBER : c.ink, color: needsResume ? '#fff' : c.page };
  const ghostBtn = { ...btn, flex: '0 0 auto', padding: '0 22px', border: `1.5px solid ${c.line}`, background: 'transparent', color: c.sub };
  const stopBtn = {
    ...btn, height: 44, flex: 1, maxWidth: 280, padding: '0 28px', fontSize: 14, fontWeight: 700,
    letterSpacing: '0.01em', color: '#e11d48',
    background: 'rgba(244,63,94,0.08)',
    border: '1.5px solid rgba(244,63,94,0.28)',
    boxShadow: 'none',
  };

  // Start matching fills with colour as the setup countdown runs; when it's full, matching starts.
  const startFilling = countdown != null && draftOn && !starting;
  const startFillPct = startFilling
    ? Math.min(100, ((SETUP_SECS - countdown + 1) / SETUP_SECS) * 100)
    : (countdown == null && draftOn ? 100 : 0);
  const startBtn = {
    ...btn, height: 50, flex: 1, minWidth: 0, maxWidth: 280, padding: '0 22px', fontSize: 14, fontWeight: 700,
    border: '1.5px solid rgba(244,63,94,0.28)', background: 'rgba(244,63,94,0.08)', color: '#e11d48',
    boxShadow: 'none',
  };

  const avatarSize = 88;
  const me = (
    <div style={{ position: 'relative', width: avatarSize, height: avatarSize }}>
      <div style={{ position: 'relative', width: '100%', height: '100%', borderRadius: '50%', overflow: 'hidden', boxShadow: `0 0 0 3px ${c.page}, 0 0 0 4px ${c.line}`,
        ...{} }}>
        {hasPhoto ? <UserAvatar user={user} size={avatarSize} /> : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: c.fill, color: c.ink, fontSize: 32, fontWeight: 800 }}>{initial}</div>
        )}
      </div>
    </div>
  );

  const ghost = (
    <div style={{ position: 'relative', width: avatarSize, height: avatarSize }}>
      {ringing ? (
        <div style={{ display: 'flex', justifyContent: 'center', color: '#fff', animation: 'espPop .45s ease-out both' }}>
          {status.callerPicture
            ? <UserAvatar user={{ name: status.callerName, profile_picture: status.callerPicture }} size={avatarSize - 6} style={{ borderRadius: 0 }} />
            : <Glyph size={34}><polyline points="20 6 9 17 4 12" /></Glyph>}
        </div>
      ) : (
        <>
          {searching && <div style={{ position: 'absolute', inset: -3, borderRadius: '50%', background: 'conic-gradient(from 0deg, transparent 0 60%, #fbbf24 80%, #f43f5e 100%)',
            WebkitMask: RING_MASK, mask: RING_MASK, animation: 'espSpin 1.6s linear infinite', opacity: 0.85 }} />}
          <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: c.fill2, display: 'flex', alignItems: 'center', justifyContent: 'center', color: c.muted }}>
            <svg width={38} height={38} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
              <circle cx="12" cy="8" r="4" /><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
            </svg>
          </div>
        </>
      )}
    </div>
  );

  const frame = (
    <div onPointerDown={() => setKick(k => k + 1)} className={embedded ? undefined : 'esp-frame'}
      style={{ position: 'relative', width: '100%', background: c.bg, color: c.ink, fontFamily: 'inherit', WebkitFontSmoothing: 'antialiased' , paddingBottom: embedded ? 'calc(68px + env(safe-area-inset-bottom))' : undefined   }}>
      <style>{`
        .esp-frame { min-height: 100dvh; }
        @media (max-width: 859px) { .esp-frame { min-height: calc(100dvh - 68px); } }
        @keyframes espSpin { to{transform:rotate(360deg)} }
        @keyframes espPulse { 0%,100%{transform:scale(1);opacity:1} 50%{opacity:.35} }
        @keyframes espFadeIn { from{opacity:0} to{opacity:1} }
        @keyframes espTimerPulse { 0%,100%{box-shadow:0 0 0 0 ${accent}44,0 0 0 1.5px ${accent}55} 50%{box-shadow:0 0 0 6px ${accent}00,0 0 0 1.5px ${accent}cc} }
        @keyframes espSlideIn { from{opacity:0;transform:translateY(4px)} to{opacity:1;transform:none} }
        @keyframes espPop { from{opacity:0;transform:scale(.85)} 60%{transform:scale(1.03)} 100%{transform:scale(1);opacity:1} }
        @keyframes espTravel { 0%{left:0;opacity:0} 15%,85%{opacity:1} 100%{left:calc(100% - 6px);opacity:0} }
        @keyframes espDot { 0%,80%,100%{opacity:.2} 40%{opacity:1} }
        .esp-act{transition:transform .12s ease, background .2s ease;-webkit-tap-highlight-color:transparent}
        .esp-act:active{transform:scale(.97)}
        .esp-act:focus-visible{outline:2px solid ${BRAND};outline-offset:2px}
        .esp-act:disabled{opacity:.55;cursor:default}
        .esp-slide{position:relative;overflow:hidden;width:100%;max-width:320px;height:60px;padding:0;border:none;border-radius:999px;background:linear-gradient(135deg,#f43f5e 0%,#fbbf24 25%,#ff4f8b 75%,#f43f5e 100%);background-size:260% 100%;animation:espGlFlow 6s ease-in-out infinite alternate,espGlGlow 3s ease-in-out infinite;color:#fff;font-family:var(--font-heading, inherit);cursor:grab;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;box-shadow:0 6px 20px rgba(244,63,94,.38),0 2px 8px rgba(0,0,0,.12),inset 0 1px 0 rgba(255,255,255,.25)}
        .esp-slide.is-boost{background:linear-gradient(135deg,#f97316,#ef4444 60%,#dc2626);background-size:100% 100%;animation:espBoostGlow 2.2s ease-in-out infinite}
        .esp-slide:before{content:'';position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.3) 50%,transparent 70%);transform:translateX(-120%);animation:espGlSheen 6s ease-in-out infinite;pointer-events:none}
        .esp-slide.is-done{animation-duration:3.5s,1.8s}
        .esp-slide:disabled:not(.is-done){opacity:.6}
        .esp-slide.is-done{opacity:1}
        .esp-slide.is-drag{cursor:grabbing}
        .esp-slide:hover:not(:disabled){animation-duration:3.5s,1.8s}
        .esp-slide:focus-visible{outline:2px solid ${BRAND};outline-offset:3px}
        .esp-slide-fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:linear-gradient(90deg,#059669 0%,#10b981 60%,#34d399 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.28),4px 0 14px rgba(5,150,105,.35);pointer-events:none}
        .esp-slide-label{position:absolute;left:0;right:0;top:0;bottom:0;padding:0 10px 0 ${SLIDE_KNOB + SLIDE_PAD * 2}px;display:flex;align-items:center;justify-content:center;font-size:15.5px;font-weight:800;letter-spacing:.01em;white-space:nowrap;pointer-events:none;text-shadow:0 1px 2px rgba(136,19,55,.28),inset 0 -2px 0 rgba(15,23,42,.06);transition:color .25s,box-shadow .2s,transform .2s}
        .esp-slide-chev{position:absolute;right:18px;top:0;bottom:0;display:flex;align-items:center;margin-left:-5px;padding:0;opacity:.3;pointer-events:none}
        .esp-slide-chev svg{display:block;margin-left:-5px;opacity:.3;animation:espChev 1.4s ease-in-out infinite}
        .esp-slide-knob{position:absolute;left:6px;top:6px;width:48px;height:48px;will-change:transform;border-radius:50%;background:#fff;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(136,19,55,.35);color:#e11d48;animation:none;pointer-events:none}
        .esp-slide-knob-in{position:relative;width:100%;height:100%;border-radius:50%;display:flex;align-items:center;justify-content:center;box-shadow:inset 0 -2px 0 rgba(15,23,42,.06)}
        .esp-slide-knob.is-idle{animation:espKnobHint 3s ease-in-out infinite}
        .esp-slide-knob.is-tap{animation:espKnobTap .95s cubic-bezier(.3,.7,.4,1) both}
        .esp-slide-knob.is-drag{transform:scale(1.07);box-shadow:0 8px 22px rgba(136,19,55,.35)}
        .esp-slide-knob-in.is-drag::after,.esp-slide-knob.is-done{animation:none;opacity:1}
        @keyframes espGlFlow { from{background-position:0% 50%} to{background-position:100% 50%} }
        @keyframes espGlSheen { 0%,55%{transform:translateX(-120%)} 85%,100%{transform:translateX(120%)} }
        @keyframes espGlGlow { 0%,100%{box-shadow:0 6px 20px rgba(244,63,94,.38),0 2px 8px rgba(0,0,0,.12),inset 0 1px 0 rgba(255,255,255,.25)} 50%{box-shadow:0 10px 30px rgba(255,79,139,.55),0 2px 8px rgba(0,0,0,.12),inset 0 1px 0 rgba(255,255,255,.32)} }
        @keyframes espBoostGlow { 0%,100%{box-shadow:0 6px 20px rgba(249,115,22,.4),0 2px 8px rgba(0,0,0,.12),inset 0 1px 0 rgba(255,255,255,.3)} 50%{box-shadow:0 10px 32px rgba(249,115,22,.6),0 0 0 7px rgba(249,115,22,.14),0 2px 8px rgba(0,0,0,.12),inset 0 1px 0 rgba(255,255,255,.3)} }
        @keyframes espSlideShimmer { 0%,100%{opacity:.4} 50%{opacity:1} }
        @keyframes espChev { 0%,100%{opacity:.25;transform:translateX(0)} 50%{opacity:1;transform:translateX(4px)} }
        @keyframes espKnobHint { 0%,62%,100%{transform:translateX(0)} 70%{transform:translateX(10px)} 78%{transform:translateX(0)} 84%{transform:translateX(7px)} 90%{transform:translateX(0)} }
        @keyframes espKnobTap { 0%{transform:translateX(0)} 35%{transform:translateX(56px)} 65%{transform:translateX(-3px)} 100%{transform:translateX(0)} }
        @keyframes espSpinRev { to{transform:rotate(-360deg)} }
        @media (prefers-reduced-motion: reduce) { .esp-anim, .esp-anim *{animation:none !important} .esp-slide:before{display:none} }
      `}</style>

      {embedded && setup && (landing || av.loading) ? (
        /* Offline landing - one screen, one action (a spinner while availability loads, never an empty frame) */
        av.loading ? (
          <div role="status" className="esp-anim" aria-label={t('earnerSearch.loading')} style={{ width: 28, height: 28, borderRadius: '50%', border: `3px solid ${c.line}`, borderTopColor: GREEN, animation: 'espSpin .8s linear infinite', margin: 'auto' }} />
        ) : (
          <div className="esp-anim" style={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '20px 20px 24px', animation: 'espRise .35s ease-out both' }}>
            <div aria-hidden style={{ position: 'relative', width: 176, height: 176, flexShrink: 0 }}>
              {/* Concentric rings, each revolving at its own speed and direction */}
              {[
                { inset: 0, dashed: `1px dashed ${c.line}`, dur: 40 },
                { inset: 7, arc: 'conic-gradient(from 0deg, transparent 0 78%, rgba(52,211,153,0.3) 100%)', dur: 9, rev: true },
                { inset: 14, arc: 'conic-gradient(from 90deg, transparent 0 70%, rgba(16,185,129,0.4) 100%)', dur: 6 },
                { inset: 20, dashed: `1px dashed rgba(16,185,129,0.28)`, dur: 16, rev: true },
                { inset: 26, arc: 'conic-gradient(from 0deg, transparent 0 55%, rgba(52,211,153,0.45) 100%)', dur: 4.2, rev: true },
                { inset: 31, arc: 'conic-gradient(from 180deg, transparent 0 72%, rgba(52,211,153,0.6) 100%)', dur: 2.8 },
              ].map((r, i) => (
                <div key={r.inset} style={{
                  position: 'absolute', inset: r.inset, borderRadius: '50%',
                  ...(r.dashed ? { border: r.dashed } : { background: r.arc, WebkitMask: RING_MASK, mask: RING_MASK }),
                  animation: `${r.rev ? 'espSpinRev' : 'espSpin'} ${r.dur}s linear infinite`,
                }} />
              ))}
              <div style={{ position: 'absolute', inset: 36, borderRadius: '50%', overflow: 'hidden', border: `2.5px solid ${GREEN}`, background: c.fill2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {hasPhoto ? <UserAvatar user={user} size={99} /> : <span style={{ fontSize: 34, fontWeight: 800, color: c.ink }}>{initial}</span>}
              </div>
            </div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 999, background: 'rgba(16,185,129,0.12)', color: c.live, fontSize: 11.5, fontWeight: 800, letterSpacing: '0.02em' }}>
              <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: GREEN, animation: 'espPulse 1.65s ease-in-out infinite' }} />
              {t('earnerSearch.offline.eyebrow')}
            </span>
            <h1 style={{ margin: '12px 0 0', fontSize: 19, fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.3, color: c.ink }}>{t('earnerSearch.offline.title')}</h1>
            <p style={{ margin: '6px auto 0', maxWidth: 300, fontSize: 13.5, lineHeight: 1.5, color: c.sub }}>{t('earnerSearch.offline.sub')}</p>
            <SlideToGoOnline
              label={t('earnerSearch.offline.goOnline')}
              hintLabel={t('earnerSearch.offline.slideHint')}
              busyLabel={t('earnerSearch.offline.goingOnline')}
              busy={goingOnline || av.saving}
              onComplete={goOnlineHere}
              boost={boost}
            />
            {/* Today at a glance - with the way into call history */}
            <div style={{ width: '100%' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '0 2px 8px' }}>
                <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: c.muted }}>{t('earnerSearch.offline.today')}</span>
                <button type="button" className="esp-act" onClick={() => navigate('/recents')}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, height: 28, padding: '0 10px 0 11px', borderRadius: 999, border: 'none',
                    background: 'linear-gradient(180deg, rgba(244,78,59,0.25) 0%, rgba(16,185,129,0) 50%), linear-gradient(135deg, #10b981 0%, #059669 100%)', color: '#fff',
                    textShadow: '0 1px 1px rgba(6,78,59,0.25)', fontSize: 12, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit',
                    boxShadow: '0 6px 14px -6px rgba(5,150,105,0.55), inset 0 1px 0 rgba(255,255,255,0.25)' }}>
                  {t('earnerSearch.offline.recentCalls')}
                  <Glyph size={12}><polyline points="9 18 15 12 9 6" /></Glyph>
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {[
                  { key: 'goal', k: goal?.nextTierName ? t('earnerSearch.matchingOn.toTier', { tier: goal.nextTierName }) : t('earnerSearch.matchingOn.topTier'),
                    v: goal ? t('earnerSearch.matchingOn.minutesValue', { count: goal.minutesRemaining }) : '-' },
                  { key: 'minutes', k: t('earnerSearch.matchingOn.earnedMinutes'), v: t('earnerSearch.matchingOn.minutesValue', { count: paidMinutes }), bonus: true },
                  { key: 'boost', k: nextBoost ? t('earnerSearch.matchingOn.nextBoost') : t('earnerSearch.matchingOn.nextBoostNone'),
                    v: nextBoost ? (nextBoost.tomorrow ? t('earnerSearch.matchingOn.nextBoostTomorrow') : formatSlotTime(nextBoost.from)) : '-', multiplier: nextBoost?.multiplier },
                ].map(m => (
                  <div key={m.key} style={{ minWidth: 0, padding: '12px 8px', borderRadius: 16, background: c.card, border: '1.5px solid rgba(16,185,129,0.4)',
                    backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)', boxShadow: '0 6px 18px rgba(15,23,42,0.05)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                    <span style={{ fontSize: 16, fontWeight: 800, color: c.gold, fontVariantNumeric: 'tabular-nums', maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.v}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, color: c.live, maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.k}</span>
                    {m.bonus && bonusMinutes > 0 && <BonusNote bonus={bonusMinutes} total={paidMinutes} />}
                  </div>
                ))}
              </div>
              <p style={{ margin: '12px 0 0', fontSize: 12, fontWeight: 600, color: c.live, textAlign: 'center' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={GREEN} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6l8-4z" /><polyline points="9 12 11 14 15 10" /></svg>
                {' '}{t('earnerSearch.offline.reassure')}
              </p>
            </div>
          </div>
        )
      ) : (
        <>
          <main className="esp-anim" style={{ width: '100%', maxWidth: 480, margin: '0 auto', boxSizing: 'border-box', padding: '10px 16px 4px', position: 'relative', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* 1 - You -> your caller */}
            <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 14, padding: '10px 8px 4px', position: 'relative' }}>
              {embedded && (
                <button className="esp-act" onClick={minimise} aria-label={t('earnerSearch.minimise')}
                  style={{ position: 'absolute', top: -12, right: -12, width: 32, height: 32, borderRadius: 0, clipPath: 'polygon(50% 0%, 93% 25%, 93% 75%, 50% 100%, 7% 75%, 7% 25%)',
                    border: 'none', background: 'rgba(244,63,94,0.12)', color: '#f43f5e', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, opacity: 0.9 }}>
                  <Glyph size={18}><line x1="6" y1="6" x2="18" y2="18" /><line x1="18" y1="6" x2="6" y2="18" /></Glyph>
                </button>
              )}
              <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 14, padding: '10px 8px 4px', position: 'relative' }}>
                {me}
              </div>
              <div style={{ flex: 1, position: 'relative', height: 6, marginBottom: 26 }}>
                <span style={{ position: 'absolute', left: 0, right: 0, top: 2, height: 2, borderRadius: 2, background: ringing ? AMBER : 'repeating-linear-gradient(90deg, ' + c.line + ' 0 6px, transparent 6px 12px)', transition: 'background .4s' }} />
                {searching && [0, 0.6, 1.2].map((d, i) => (
                  <span key={d} style={{ position: 'absolute', top: 0, width: 6, height: 6, borderRadius: '50%', background: DOTS[1], opacity: 0, animation: `espTravel 1.8s ${d}s ease-in-out infinite` }} />
                ))}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                {ghost}
                <span style={{ fontSize: 12.5, fontWeight: 700, color: ringing ? AMBER : c.sub, maxWidth: 96, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {ringing ? (status.callerName || t('earnerSearch.matched.title')) : searching ? (
                    <>
                      {t('earnerSearch.searching')}
                      {[0, 1, 2].map(i => <span key={i} aria-hidden className="esp-anim" style={{ animation: `espDot 1.2s ${i * 0.2}s ease-in-out infinite` }}>.</span>)}
                    </>
                  ) : ''}
                </span>
              </div>
            </div>

            {/* Live counts - always reserve the row height; fade in/out to avoid layout shifts */}
            <div style={{ flexShrink: 0, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8, minHeight: 24,
              opacity: (status.payerCount > 0 || status.missCount > 0) ? 1 : 0,
              transition: 'opacity 0.35s ease',
              pointerEvents: (status.payerCount > 0 || status.missCount > 0) ? 'auto' : 'none',
            }}>
              {status.payerCount > 0 && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 999, background: c.fill, border: `1px solid ${c.line}`, fontSize: 12, fontWeight: 700, color: c.sub }}>
                  <span style={{ width: 6, height: 6, borderRadius: '50%', background: AMBER }} />
                  {t('earnerSearch.headline.payers', { count: status.payerCount })}
                </span>
              )}
              {status.missCount > 0 && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 999,
                  background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)', fontSize: 12, fontWeight: 700, color: AMBER }}>
                  {t('earnerSearch.missedCalls', { count: status.missCount })}
                </span>
              )}
            </div>

            {/* 2.5 - Status (icon + title + stage). Hidden while searching (felt like noise); still shown for matched/paused/expired. */}
            {!searching && (
              <div style={{ flexShrink: 0, height: 84, display: 'flex', alignItems: 'center', gap: 14, overflow: 'hidden' }}>
                <div style={{ flexShrink: 0, width: 46, height: 46, borderRadius: '50%', background: ringing ? 'rgba(245,158,11,0.14)' : needsResume ? 'rgba(245,158,11,0.14)' : `${accent}18`,
                  color: ringing ? AMBER : needsResume ? AMBER : accent, display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background .4s, color .4s', boxShadow: `0 0 0 6px ${accent}0d` }}>
                  <Glyph size={21}>{ringing ? <polyline points="20 6 9 17 4 12" /> : needsResume ? PAUSE_ICON : LIVE_ICON}</Glyph>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h1 style={{ margin: 0, fontSize: 17, fontWeight: 800, letterSpacing: '-0.02em', lineHeight: 1.2, color: ringing ? AMBER : c.ink, transition: 'color 0.35s' }}>{title}</h1>
                  <p aria-live="polite" style={{ margin: '3px 0 0', fontSize: 12.5, fontWeight: 500, color: ringing ? AMBER : c.sub, lineHeight: 1.45, transition: 'color 0.35s' }}>{stage}</p>
                </div>
              </div>
            )}

            {/* 3 - Matching on */}
            {!ringing && (
              <MatchingOn
                c={c} t={t} stats={stats} money={money} boost={boost} bonusMinutes={bonusMinutes} paidMinutes={paidMinutes}
                modes={setup ? draft : av.avail}
                onToggleMode={onToggleMode}
                safeMode={safeMode} onToggleSafe={onToggleSafe}
                naughtyMode={naughtyMode} onToggleNaughty={onToggleNaughty} showNaughty={funRomanticEnabled}
                prefs={prefs} onEditPrefs={() => setPrefsOpen(true)}
                onPickPref={(field, value) => onSavePrefs({ ...prefs, [field]: value, ...(field === 'city' ? { localities: [] } : {}) })}
                openPick={openPick} setOpenPick={setOpenPick}
                rateLabel={rateLabel}
                note={t(setup ? 'earnerSearch.matchingOn.setupNote' : 'earnerSearch.matchingOn.liveNote')}
                liveNote={!setup}
                disabled={av.saving || starting}
                earnerTier={earnerTier}
                payerCount={status.payerCount}
                signalLevel={signalLevel} signalMs={signalMs} darkMode={darkMode}
              />
            )}
          </main>

          {/* Actions */}
          {!ringing && (
            <footer style={{ position: 'sticky', bottom: embedded ? 'calc(env(safe-area-inset-bottom, 0px) + 68px)' : 0, zIndex: 10, background: c.glass, backdropFilter: 'blur(14px)',
              WebkitBackdropFilter: 'blur(14px)', borderTop: `1px solid ${c.line}`, padding: '8px 16px calc(env(safe-area-inset-bottom, 0px) + 8px)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, maxWidth: 480, margin: '0 auto' }}>
                {setup ? (
                  <>
                    <button className="esp-act" onClick={start} disabled={!draftOn || starting || av.saving} style={startBtn}>
                      <span aria-hidden style={{
                        position: 'absolute', top: 0, bottom: 0, left: 0, width: `${startFillPct}%`,
                        background: 'linear-gradient(135deg, #4ade80 0%, #22c55e 55%, #16a34a 100%)',
                        boxShadow: startFillPct > 0 && startFillPct < 100 ? '6px 0 18px rgba(74,222,128,0.55)' : 'none',
                        transition: startFilling ? 'width linear' : 'width 0.3s ease',
                      }} />
                      <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ width: 30, height: 30, borderRadius: '50%', background: 'rgba(255,255,255,0.22)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                          <Glyph size={15}>{LIVE_ICON}</Glyph>
                        </span>
                        {t('earnerSearch.setup.start')}
                        {startFilling && (
                          <span style={{ minWidth: 30, height: 24, padding: '0 8px', borderRadius: 999, background: 'rgba(255,255,255,0.24)', fontSize: 12, fontWeight: 800,
                            fontVariantNumeric: 'tabular-nums', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{countdown}s</span>
                        )}
                      </span>
                    </button>
                    <button className="esp-act" onClick={minimise} style={ghostBtn}>{t('earnerSearch.back')}</button>
                  </>
                ) : (
                  <>
                    {needsResume ? (
                      <button className="esp-act" onClick={status.resume} style={primaryBtn}>
                        <Glyph size={16}><polygon points="6 4 20 12 6 20 6 4" /></Glyph>{t(phase === 'paused' ? 'earnerSearch.resume' : 'earnerSearch.rejoin')}
                      </button>
                    ) : null}
                    <button className="esp-act" onClick={stop} disabled={av.saving} aria-label={t('earnerSearch.stopAria')}
                      style={stopBtn}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="M18.36 6.64a9 9 0 1 1-12.73 0" /><line x1="12" y1="2" x2="12" y2="12" />
                      </svg>
                      {t('earnerSearch.stop')}
                    </button>
                    {!needsResume && (
                      <button className="esp-act" onClick={minimise} style={ghostBtn}>{t('earnerSearch.back')}</button>
                    )}
                  </>
                )}
              </div>
            </footer>
          )}
        </>
      )}

      <PreferencesModal
        open={prefsOpen}
        prefs={prefs}
        onChange={onSavePrefs}
        onClose={() => setPrefsOpen(false)}
        darkMode={darkMode}
      />

      {mm.naughtyRequest && (() => {
        const req = mm.naughtyRequest;
        const initial = (req.payerName || '?').charAt(0).toUpperCase();
        const ink = darkMode ? '#fff' : '#111';
        const sub = darkMode ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)';
        const bg = darkMode ? '#111' : '#fff';
        return createPortal(
          <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.6)', padding: '0 20px' }}>
            <div style={{ background: bg, borderRadius: 22, padding: '24px 20px 20px', width: '100%', maxWidth: 340, boxShadow: '0 24px 64px rgba(0,0,0,0.4)' }}>
              <div style={{ textAlign: 'center', marginBottom: 14 }}>
                {req.payerPic
                  ? <UserAvatar user={{ name: req.payerName, profile_picture: req.payerPic }} size={64} style={{ border: '2.5px solid #f43f5e', margin: '0 auto' }} />
                  : <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'rgba(244,63,94,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 26, fontWeight: 800, color: '#f43f5e', margin: '0 auto', border: '2.5px solid rgba(244,63,94,0.3)' }}>{initial}</div>}
              </div>
              <div style={{ fontSize: 18, lineHeight: 1, textAlign: 'center', marginBottom: 6 }}>💕</div>
              <div style={{ fontSize: 15.5, fontWeight: 800, color: ink, textAlign: 'center', marginBottom: 8 }}>
                {req.payerName} has Fun and Romantic Mode on
              </div>
              <div style={{ fontSize: 13, color: sub, textAlign: 'center', lineHeight: 1.55, marginBottom: 22 }}>
                They prefer playful, non-explicit flirting. This call connects automatically after a short timeout unless you select Skip.
                You can decline any topic or end the call; this preference does not permit explicit or sexual content.
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => mm.respondNaughtyRequest(req.callId, false)}
                  style={{ flex: 1, height: 44, borderRadius: 999, border: '1.5px solid rgba(0,0,0,0.12)', background: 'transparent', color: sub,
                    fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  Skip
                </button>
                <button onClick={() => mm.respondNaughtyRequest(req.callId, true)}
                  style={{ flex: 1, height: 44, borderRadius: 999, border: 'none', background: '#f43f5e', color: '#fff', fontSize: 14,
                    fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  Connect 💕
                </button>
              </div>
            </div>
          </div>,
          document.body,
        );
      })()}
    </div>
  );

  // No longer portaled - the frame is static now, so it renders inline exactly where
  // CallConnectPage/EarnerStandbyPage mount it, as normal page content.
  return frame;
}
