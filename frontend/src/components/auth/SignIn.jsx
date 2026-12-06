import React, { useState, useEffect } from 'react';
import ReactCountryFlag from 'react-country-flag';
import nacl from 'tweetnacl';
import { encodeBase64 } from 'tweetnacl-util';
import { saveNewSecret } from '../social/messages/e2eeKeyStore';
import { authAPI, profileAPI } from '../../api';
import { setStoredUser } from '../../utils/user';
import COUNTRIES, { getCountryCode, detectCountry, AGES } from '../../utils/countries';
import BloopLogo from '../shared/BloopLogo';
import TurnstileWidget from '../shared/TurnstileWidget';
import PhoneLogin from './PhoneLogin';
import { PhoneGlyph, GuestGlyph, AppIconTile, AuthTopBar, AuthError } from './authUi';
import { friendlyAuthError } from '../../utils/authErrors';
import useSubviewHistory from './useSubviewHistory';
import { useTheme } from '../../context/ThemeContext';
import { useTranslation } from 'react-i18next';

const TURNSTILE_ENABLED = !!import.meta.env.VITE_CLOUDFLARE_TURNSTILE_SITE_KEY;

const LANGUAGES = [
  'English',
  'Hindi',
  'Spanish',
  'French',
  'Arabic',
  'Portuguese',
  'German',
  'Chinese',
  'Japanese',
  'Korean',
  'Russian',
  'Italian',
  'Turkish',
  'Dutch',
  'Bengali',
  'Urdu',
  'Swahili',
];

const AVATARS = [
  { key: 'fox', emoji: '🦊', bg: '#FEE2E2' },
  { key: 'cat', emoji: '🐱', bg: '#EDE9FE' },
  { key: 'bear', emoji: '🐻', bg: '#FEF3C7' },
  { key: 'wolf', emoji: '🐺', bg: '#DBEAFE' },
  { key: 'panda', emoji: '🐼', bg: '#D1FAE5' },
  { key: 'owl', emoji: '🦉', bg: '#FCE7F3' },
  { key: 'lion', emoji: '🦁', bg: '#FEF9C3' },
  { key: 'rabbit', emoji: '🐰', bg: '#ECFDF5' },
];

const SUBTEXT_LINES = [
  { text: 'Find a voice you like. Connect in seconds.' },
  {
    text: 'Apna wala voice dhundo, abhi connect karo.',
    font: "'Noto Sans Devanagari', sans-serif",
  },
  {
    text: 'మీకు నచ్చిన voice choose చేసుకోండి. ఇప్పుడే connect అవ్వండి.',
    font: "'Noto Sans Telugu', sans-serif",
  },
];

function LiveCount({ darkMode }) {
  const [count, setCount] = React.useState(null);

  React.useEffect(() => {
    let cancelled = false;
    const load = () => {
      authAPI
        .getOnlineCount()
        .then(({ data }) => {
          if (!cancelled) setCount(data.count);
        })
        .catch(() => {});
    };
    void load();

    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, 30000);

    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  if (!count) return null;

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '5px 10px',
        borderRadius: 20,
        background: darkMode ? 'rgba(34,197,94,0.12)' : 'rgba(34,197,94,0.1)',
        border: `1px solid ${darkMode ? 'rgba(34,197,94,0.3)' : 'rgba(22,163,74,0.25)'}`,
      }}
    >
      <span
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: '#22c55e',
          animation: 'onlineDot 2s ease-in-out infinite',
          flexShrink: 0,
        }}
      />
      <span
        style={{
          fontSize: 11,
          fontWeight: 700,
          color: darkMode ? '#4ade80' : '#15803d',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {count.toLocaleString('en-IN')}
      </span>
      <span
        style={{
          fontSize: 10,
          color: darkMode ? 'rgba(74,222,128,0.75)' : '#166534',
          fontWeight: 500,
        }}
      >
        online now
      </span>
    </div>
  );
}

function RotatingSubtext({ color }) {
  const [idx, setIdx] = React.useState(0);
  const [visible, setVisible] = React.useState(true);

  React.useEffect(() => {
    const t = setInterval(() => {
      setVisible(false);
      setTimeout(() => {
        setIdx((i) => (i + 1) % SUBTEXT_LINES.length);
        setVisible(true);
      }, 350);
    }, 4500);
    return () => clearInterval(t);
  }, []);

  const line = SUBTEXT_LINES[idx];

  return (
    <div
      style={{
        height: 46,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
        marginBottom: 16,
      }}
    >
      <p
        style={{
          fontSize: 13,
          color: color || 'rgba(150,140,200,0.6)',
          textAlign: 'center',
          margin: 0,
          lineHeight: 1.5,
          fontFamily: line.font || 'inherit',
          opacity: visible ? 1 : 0,
          transform: visible ? 'translateY(0)' : 'translateY(4px)',
          transition: 'opacity 0.3s ease, transform 0.3s ease',
          maxWidth: 300,
        }}
      >
        {line.text}
      </p>
    </div>
  );
}

const WIDE_QUERY = '(min-width: 1024px)';

function useIsWide() {
  const [wide, setWide] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(WIDE_QUERY).matches
  );

  useEffect(() => {
    const m = window.matchMedia(WIDE_QUERY);
    const on = (e) => setWide(e.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);

  return wide;
}

const BRAND_ICONS = {
  voice: (
    <>
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="22" />
    </>
  ),
  video: (
    <>
      <polygon points="23 7 16 12 23 17 23 7" />
      <rect x="1" y="5" width="15" height="14" rx="2" />
    </>
  ),
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  verified: (
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </>
  ),
  private: (
    <>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  free: (
    <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
  ),
};

const BrandIcon = ({ name, size = 15 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {BRAND_ICONS[name]}
  </svg>
);

/* Desktop brand side — deep indigo story panel next to the sign-in form. */
function BrandPanel() {
  const { t } = useTranslation();
  const glass = {
    background: 'rgba(255,255,255,0.08)',
    border: '1px solid rgba(255,255,255,0.14)',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
  };

  const silhouette = (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
  );

  return (
    <aside
      style={{
        position: 'sticky',
        top: 0,
        height: '100vh',
        overflow: 'hidden',
        color: '#fff',
        display: 'flex',
        flexDirection: 'column',
        padding: '32px clamp(36px, 4.5vw, 72px) 30px',
        boxSizing: 'border-box',
        background:
          'radial-gradient(90% 70% at 8% 0%, rgba(129,140,248,0.55) 0%, transparent 60%), radial-gradient(80% 60% at 100% 100%, rgba(139,92,246,0.45) 0%, transparent 62%), linear-gradient(155deg, #1e1b4b 0%, #312e81 52%, #1e1b4b 100%)',
      }}
    >
      <style>{`
        @keyframes sbSpin { to { transform: rotate(360deg); } }
        @keyframes sbDot { 0%, 80%, 100% { opacity:.25; transform: scale(.8); } 40% { opacity:1; transform: scale(1.15); } }
        @keyframes sbFloat { 0%, 100% { transform: translate(0,0) scale(1); } 50% { transform: translate(-18px, 14px) scale(1.06); } }
        @keyframes sbShim { 0% { transform: translateX(-100%); } 100% { transform: translateX(260%); } }
        @keyframes sbRise { from { opacity:0; transform: translateY(14px); } to { opacity:1; transform:none; } }
        @media (prefers-reduced-motion: reduce) { .sb-motion, .sb-motion * { animation: none !important; } }
      `}</style>

      {/* Texture + light */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          backgroundImage: 'radial-gradient(rgba(255,255,255,0.10) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
          WebkitMaskImage: 'radial-gradient(ellipse at 30% 45%, #000 0%, transparent 72%)',
          maskImage: 'radial-gradient(ellipse at 30% 45%, #000 0%, transparent 72%)',
        }}
      />
      <div
        aria-hidden="true"
        className="sb-motion"
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        <div
          style={{
            position: 'absolute',
            width: 460,
            height: 460,
            borderRadius: '50%',
            top: '-10%',
            right: '-12%',
            background: 'radial-gradient(circle, rgba(165, 180, 252,0.32) 0%, transparent 65%)',
            animation: 'sbFloat 13s ease-in-out infinite',
          }}
        />
        <div
          style={{
            position: 'absolute',
            width: 380,
            height: 380,
            borderRadius: '50%',
            bottom: '-8%',
            left: '-10%',
            background: 'radial-gradient(circle, rgba(196,181,253,0.22) 0%, transparent 65%)',
            animation: 'sbFloat 16s ease-in-out infinite reverse',
          }}
        />
      </div>

      <header
        style={{
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <button
          type="button"
          onClick={() => {
            window.location.href = '/';
          }}
          aria-label="Go to home"
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 0,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <BloopLogo size={30} darkMode withText />
        </button>
        <LiveCount darkMode />
      </header>

      <div
        className="sb-motion"
        style={{
          position: 'relative',
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          maxWidth: 540,
          animation: 'sbRise .6s ease-out both',
        }}
      >
        <span
          style={{
            ...glass,
            alignSelf: 'flex-start',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 14px',
            borderRadius: 999,
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: '0.04em',
            color: 'rgba(224,231,255,0.92)',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: '#a5b4fc',
              boxShadow: '0 0 10px #a5b4fc',
            }}
          />
          {t('auth.brand.eyebrow')}
        </span>

        <h1
          style={{
            margin: '20px 0 0',
            fontSize: 'clamp(38px, 3.7vw, 56px)',
            fontWeight: 800,
            letterSpacing: '-0.035em',
            lineHeight: 1.04,
          }}
        >
          {t('auth.brand.titleA')}
          <br />
          <span
            style={{
              background: 'linear-gradient(90deg, #c7d2fe 0%, #a5b4fc 45%, #ddd6fe 100%)',
              WebkitBackgroundClip: 'text',
              backgroundClip: 'text',
              color: 'transparent',
            }}
          >
            {t('auth.brand.titleB')}
          </span>
        </h1>

        <p
          style={{
            margin: '18px 0 0',
            maxWidth: 460,
            fontSize: 16,
            lineHeight: 1.6,
            color: 'rgba(224,231,255,0.78)',
          }}
        >
          {t('auth.brand.sub')}
        </p>

        {/* Product preview — the You / Match moment */}
        <div
          style={{
            ...glass,
            marginTop: 38,
            maxWidth: 430,
            padding: '18px 18px 16px',
            borderRadius: 22,
            position: 'relative',
            overflow: 'hidden',
            boxShadow: '0 30px 70px rgba(10,8,50,0.5)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'linear-gradient(135deg, #818cf8, #6366f1)',
                  boxShadow: '0 0 0 3px rgba(255,255,255,0.14)',
                }}
              >
                {silhouette}
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'rgba(224,231,255,0.85)' }}>
                {t('auth.brand.you')}
              </span>
            </div>

            <div
              aria-hidden="true"
              style={{
                flex: 1,
                display: 'flex',
                justifyContent: 'center',
                gap: 6,
                marginBottom: 18,
              }}
            >
              {['#c7d2fe', '#a5b4fc', '#ddd6fe'].map((col, i) => (
                <span
                  key={col}
                  className="sb-motion"
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: col,
                    animation: `sbDot 1.35s ${i * 0.18}s ease-in-out infinite`,
                  }}
                />
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  position: 'relative',
                  width: 52,
                  height: 52,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'rgba(255,255,255,0.1)',
                  color: 'rgba(224,231,255,0.8)',
                }}
              >
                <span
                  aria-hidden="true"
                  className="sb-motion"
                  style={{
                    position: 'absolute',
                    inset: -3,
                    borderRadius: '50%',
                    background:
                      'conic-gradient(from 0deg, transparent 60%, #a5b4fc 85%, #e0e7ff 100%)',
                    WebkitMask:
                      'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
                    mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
                    animation: 'sbSpin 1.6s linear infinite',
                  }}
                />
                {silhouette}
              </span>
              <span style={{ fontSize: 11, fontWeight: 700, color: 'rgba(224,231,255,0.7)' }}>
                {t('auth.brand.match')}
              </span>
            </div>
          </div>

          <div style={{ marginTop: 14, fontSize: 14.5, fontWeight: 700 }}>
            {t('auth.brand.previewTitle')}
          </div>
          <div style={{ marginTop: 2, fontSize: 12.5, color: 'rgba(224,231,255,0.7)' }}>
            {t('auth.brand.previewSub')}
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            {['voice', 'video', 'chat'].map((k) => (
              <span
                key={k}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 12px',
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.1)',
                  border: '1px solid rgba(255,255,255,0.14)',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#e0e7ff',
                }}
              >
                <BrandIcon name={k} size={13} />
                {t(`auth.brand.${k}`)}
              </span>
            ))}
          </div>

          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 18,
              right: 18,
              bottom: 0,
              height: 2,
              overflow: 'hidden',
              borderRadius: 2,
            }}
          >
            <div
              className="sb-motion"
              style={{
                width: '40%',
                height: '100%',
                background: 'linear-gradient(90deg, transparent, #a5b4fc, #ddd6fe, transparent)',
                animation: 'sbShim 2.2s ease-in-out infinite',
              }}
            />
          </div>
        </div>
      </div>

      <footer
        style={{
          position: 'relative',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '10px 26px',
          fontSize: 12.5,
          fontWeight: 600,
          color: 'rgba(224,231,255,0.78)',
        }}
      >
        {[
          ['verified', '#86efac'],
          ['private', '#a5b4fc'],
          ['free', '#fcd34d'],
        ].map(([k, col]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span style={{ color: col, display: 'flex' }}>
              <BrandIcon name={k} size={14} />
            </span>
            {t(`auth.brand.${k}`)}
          </span>
        ))}
      </footer>
    </aside>
  );
}

function getPendingRefCode() {
  try {
    return (
      sessionStorage.getItem('bloop_ref') ||
      new URLSearchParams(window.location.search).get('ref') ||
      ''
    );
  } catch {
    return '';
  }
}

// Stable sub-components (defined outside to avoid remount on parent re-render)
function CountryDropdown({
  search,
  setSearch,
  showDropdown,
  setShowDropdown,
  filtered,
  onSelect,
  darkMode,
  inputStyle,
  labelStyle,
}) {
  const hasFlag = search && getCountryCode(search);
  const dropdownBg = darkMode ? '#1c1c30' : '#fff';
  const dropdownBorder = darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)';
  const textColor = darkMode ? '#e2e8f0' : '#0f172a';
  const mutedColor = darkMode ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.4)';

  return (
    <div style={{ position: 'relative' }}>
      <label style={labelStyle}>Country *</label>
      <div style={{ position: 'relative', display: 'flex', gap: 8 }}>
        {/* Flag or search icon on the left */}
        <span
          style={{
            position: 'absolute',
            left: 12,
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          {hasFlag ? (
            <ReactCountryFlag
              countryCode={getCountryCode(search)}
              svg
              style={{ width: 22, height: 16, borderRadius: 2 }}
            />
          ) : (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke={mutedColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          )}
        </span>

        {/* Text input */}
        <input
          type="text"
          placeholder="Search country..."
          aria-label="Search country"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setShowDropdown(true);
          }}
          onFocus={() => setShowDropdown(true)}
          style={{ ...inputStyle, flex: 1, paddingLeft: 40, paddingRight: 36 }}
        />

        {/* Chevron toggle button */}
        <button
          type="button"
          aria-label="Toggle country list"
          onClick={() => setShowDropdown((o) => !o)}
          style={{
            position: 'absolute',
            right: 10,
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: 2,
            color: mutedColor,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            style={{
              transition: 'transform 0.2s',
              transform: showDropdown ? 'rotate(180deg)' : 'none',
            }}
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>

      {showDropdown && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 1000,
            maxHeight: 'min(240px, 42vh)',
            overflowY: 'auto',
            borderRadius: 12,
            background: dropdownBg,
            border: `1px solid ${dropdownBorder}`,
            boxShadow: darkMode ? '0 8px 32px rgba(0,0,0,0.5)' : '0 8px 24px rgba(0,0,0,0.12)',
            marginTop: 4,
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: '12px 16px', fontSize: 13, color: mutedColor }}>
              No countries found
            </div>
          ) : (
            filtered.map((c) => (
              <div
                key={c.name}
                role="option"
                tabIndex={0}
                onClick={() => {
                  onSelect(c.name);
                  setShowDropdown(false);
                }}
                onKeyDown={(e) =>
                  (e.key === 'Enter' || e.key === ' ') && (onSelect(c.name), setShowDropdown(false))
                }
                style={{
                  padding: '10px 16px',
                  cursor: 'pointer',
                  fontSize: 14,
                  color: textColor,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  transition: 'background 0.15s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = darkMode
                    ? 'rgba(99,102,241,0.12)'
                    : '#f0f4ff';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent';
                }}
              >
                {c.code && (
                  <ReactCountryFlag
                    countryCode={c.code}
                    svg
                    style={{ width: 20, height: 14, borderRadius: 2 }}
                  />
                )}
                <span>{c.name}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function AgeDropdown({ value, onChange, label = 'Age', darkMode, inputStyle, labelStyle }) {
  const [open, setOpen] = React.useState(false);

  return (
    <div style={{ position: 'relative' }}>
      <label style={labelStyle}>{label}</label>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        style={{
          ...inputStyle,
          cursor: 'pointer',
          textAlign: 'left',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          color: value
            ? darkMode
              ? '#e2e8f0'
              : '#0f172a'
            : darkMode
              ? 'rgba(255,255,255,0.35)'
              : 'rgba(0,0,0,0.35)',
        }}
      >
        <span>{value || 'Select age'}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          style={{
            opacity: 0.5,
            transition: 'transform 0.2s',
            transform: open ? 'rotate(180deg)' : 'none',
          }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 1000,
            maxHeight: 200,
            overflowY: 'auto',
            borderRadius: 12,
            marginTop: 4,
            background: darkMode ? '#1c1c30' : '#fff',
            border: `1px solid ${darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'}`,
            boxShadow: darkMode ? '0 8px 32px rgba(0,0,0,0.5)' : '0 8px 24px rgba(0,0,0,0.12)',
          }}
        >
          {AGES.map((a) => (
            <div
              key={a}
              role="option"
              aria-selected={value === String(a)}
              tabIndex={0}
              onClick={() => {
                onChange(String(a));
                setOpen(false);
              }}
              onKeyDown={(e) =>
                (e.key === 'Enter' || e.key === ' ') && (onChange(String(a)), setOpen(false))
              }
              style={{
                padding: '9px 16px',
                cursor: 'pointer',
                fontSize: 14,
                color: darkMode ? '#e2e8f0' : '#0f172a',
                background:
                  value === String(a)
                    ? darkMode
                      ? 'rgba(99,102,241,0.15)'
                      : 'rgba(99,102,241,0.07)'
                    : 'transparent',
                fontWeight: value === String(a) ? 700 : 400,
                transition: 'background 0.15s',
              }}
              onMouseEnter={(e) => {
                if (value !== String(a))
                  e.currentTarget.style.background = darkMode
                    ? 'rgba(99,102,241,0.1)'
                    : '#f0f4ff';
              }}
              onMouseLeave={(e) => {
                if (value !== String(a)) e.currentTarget.style.background = 'transparent';
              }}
            >
              {a}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function SignIn({ onAuth, selectedCategory, onBack, initialMode = 'signup' }) {
  const { darkMode } = useTheme();
  const wide = useIsWide(); // desktop: split screen with the brand panel
  const [mode, setMode] = useState(initialMode); // 'signup', 'login', 'guest'
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [phoneLogin, setPhoneLogin] = useState(false);
  const [showKeyBackup, setShowKeyBackup] = useState(false);
  const [backupKeyB64, setBackupKeyB64] = useState('');
  const [countrySearch, setCountrySearch] = useState('');
  const [showCountryDropdown, setShowCountryDropdown] = useState(false);
  const [ageWarning, setAgeWarning] = useState('');

  // Guest form
  const [guestData, setGuestData] = useState({
    name: '',
    gender: '',
    age: '',
    country: '',
    city: '',
    language: 'English',
    avatar: '',
  });
  const [citySearch, setCitySearch] = useState('');
  const [showCityDropdown, setShowCityDropdown] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    gender: '',
    age: '',
    country: '',
    city: '',
    language: 'English',
    avatar: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({ name: '', email: '', password: '' });

  // OTP 2FA state
  const [otpStep, setOtpStep] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpPendingEmail, setOtpPendingEmail] = useState('');
  const [otpMaskedEmail, setOtpMaskedEmail] = useState('');
  const [otpMaskedPhone, setOtpMaskedPhone] = useState('');
  const [otpResendSecs, setOtpResendSecs] = useState(0);
  const [otpLoading, setOtpLoading] = useState(false);

  // Phone login, the guest form and the email code screen are sub-screens: browser/phone Back returns to the options
  const exitSubview = () => {
    setPhoneLogin(false);
    setOtpStep(false);
    setOtpCode('');
    setMode((m) => (m === 'guest' ? 'login' : m));
    setError('');
    setAgeWarning('');
  };
  const backFromSubview = useSubviewHistory(phoneLogin || mode === 'guest' || otpStep, exitSubview);

  // Cloudflare Turnstile
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileKey, setTurnstileKey] = useState(0);

  // Referral code pre-filled from URL ?ref or sessionStorage
  const [referralCodeInput, setReferralCodeInput] = useState(() => getPendingRefCode());
  const [noReferral, setNoReferral] = useState(false);

  // Handle Google OAuth error callback — reads ?error= from URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oauthError = params.get('error');
    if (oauthError) {
      setError('Google sign-in failed. Please try again.');
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  const validateField = (field, value) => {
    if (field === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      return 'Enter a valid email address';
    if (field === 'password' && value && value.length < 8)
      return 'Password must be at least 8 characters';
    if (field === 'name' && value && value.trim().length < 2)
      return 'Name must be at least 2 characters';
    return '';
  };

  const handleBlurValidate = (field) => {
    const err = validateField(field, formData[field]);
    setFieldErrors((prev) => ({ ...prev, [field]: err }));
  };

  const getPasswordStrength = (pw) => {
    if (!pw) return 0;
    let score = 0;
    if (pw.length >= 8) score++;
    if (/[A-Z]/.test(pw)) score++;
    if (/[0-9]/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    return score;
  };
  const pwStrength = getPasswordStrength(formData.password);
  const pwStrengthLabel = ['', 'Weak', 'Fair', 'Good', 'Strong'][pwStrength];
  const pwStrengthColor = ['', '#ef4444', '#f59e0b', '#10b981', '#6366f1'][pwStrength];

  // Persist ?ref= from URL into sessionStorage so it survives the two-step OTP flow
  useEffect(() => {
    try {
      const urlRef = new URLSearchParams(window.location.search).get('ref');
      if (urlRef) sessionStorage.setItem('bloop_ref', urlRef);
    } catch {
      /* ignore storage errors */
    }
  }, []);

  // Auto-detect country on mount
  useEffect(() => {
    detectCountry()
      .then((country) => {
        setCountrySearch(country);
        if (country) {
          setFormData((prev) => ({ ...prev, country }));
          setGuestData((prev) => ({ ...prev, country }));
        }
      })
      .catch(() => {
        /* non-fatal — user can pick country manually */
      });
  }, []);

  const filteredCountries = COUNTRIES.filter((c) =>
    c.name.toLowerCase().includes(countrySearch.toLowerCase())
  );

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setError('');
    if (field === 'age') {
      const age = parseInt(value);
      if (value && age < 18) {
        setAgeWarning('You must be 18 or older to use Bloop.');
      } else {
        setAgeWarning('');
      }
    }
  };

  const handleGuestAgeChange = (value) => {
    setGuestData((p) => ({ ...p, age: value }));
    const age = parseInt(value);
    if (value && age < 18) {
      setAgeWarning('You must be 18 or older to use Bloop.');
    } else {
      setAgeWarning('');
    }
  };

  const handleSignUp = async (e) => {
    e.preventDefault();
    const { name, email, password } = formData;
    if (!name || !email || !password) {
      setError('Please fill in all required fields before continuing.');
      return;
    }
    if (TURNSTILE_ENABLED && !turnstileToken) {
      setError('Please complete the security check before continuing.');
      return;
    }
    await doSignUp();
  };

  // Generate the E2EE keypair (secret key stays on this device), upload the public key, prompt for a backup
  const setupEncryptionKeys = (userId) => {
    const keyPair = nacl.box.keyPair();
    const publicKeyB64 = encodeBase64(keyPair.publicKey);
    const secretKeyB64 = encodeBase64(keyPair.secretKey);
    if (userId) saveNewSecret(String(userId), secretKeyB64);
    localStorage.setItem('bloop_pk', publicKeyB64);
    // Non-blocking — don't fail signup if this errors
    profileAPI.updatePublicKey(publicKeyB64).catch((err) => {
      console.warn(
        '[E2EE] Failed to upload public key — encrypted messaging may not work:',
        err?.message
      );
    });
    setBackupKeyB64(secretKeyB64);
    setShowKeyBackup(true);
  };

  const handlePhoneLoginSuccess = (user, isNewUser) => {
    setStoredUser(user);
    localStorage.setItem('loginTime', Date.now().toString());
    if (isNewUser) {
      try {
        sessionStorage.removeItem('bloop_ref');
      } catch {
        /* ignore */
      }
      try {
        setupEncryptionKeys(user?.id ?? user?.uuid);
      } catch (keyErr) {
        console.error('[E2EE] key setup failed after phone signup', keyErr?.message || keyErr);
      }
      onAuth(user, selectedCategory, { needsOnboarding: true });
    } else {
      onAuth(user, selectedCategory);
    }
  };

  const doSignUp = async () => {
    setLoading(true);
    try {
      const response = await authAPI.register({
        name: formData.name,
        email: formData.email,
        password: formData.password,
        cfTurnstileToken: turnstileToken,
      });
      setStoredUser(response.data.user);
      localStorage.setItem('loginTime', Date.now().toString());
      try {
        sessionStorage.removeItem('bloop_ref');
      } catch {
        /* ignore */
      }

      // The account already exists here: a key-setup failure (e.g. blocked storage) must not show "Registration failed".
      try {
        setupEncryptionKeys(response.data.user?.id ?? response.data.user?.uuid);
      } catch (keyErr) {
        console.error('[E2EE] key setup failed after signup', keyErr?.message || keyErr);
      }

      onAuth(response.data.user, selectedCategory, { needsOnboarding: true });
    } catch (err) {
      setError(friendlyAuthError(err, 'Registration failed'));
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  const downloadKeyBackup = () => {
    const blob = new Blob([backupKeyB64], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bloop-encryption-key-backup.txt';
    a.click();
    URL.revokeObjectURL(url);
    setShowKeyBackup(false);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!formData.email || !formData.password) {
      setError('Please enter email and password');
      return;
    }
    try {
      setLoading(true);
      const response = await authAPI.login({
        email: formData.email,
        password: formData.password,
        cfTurnstileToken: turnstileToken,
      });
      if (response.data.otpRequired) {
        setOtpPendingEmail(formData.email);
        setOtpMaskedEmail(response.data.maskedEmail || formData.email);
        setOtpMaskedPhone(response.data.maskedPhone || '');
        setOtpCode('');
        setOtpResendSecs(30);
        setOtpStep(true);
        setError('');
        return;
      }
      setTurnstileToken('');
      if (response.data.token) localStorage.setItem('token', response.data.token);
      setStoredUser(response.data.user);
      localStorage.setItem('loginTime', response.data.loginTime || Date.now().toString());
      onAuth(response.data.user, selectedCategory);
    } catch (err) {
      const raw = err.response?.data?.error || '';
      if (raw === 'Email not registered') {
        setError('_not_registered_');
      } else if (raw === 'Wrong password') {
        setError('_wrong_password_');
      } else {
        setError(friendlyAuthError(err, 'Sign in failed'));
        setTurnstileKey((k) => k + 1);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOtpSubmit = async (e) => {
    e.preventDefault();
    if (otpCode.length !== 6) {
      setError('Enter the 6-digit code');
      return;
    }
    setOtpLoading(true);
    setError('');
    try {
      const response = await authAPI.verifyLoginOtp({ email: otpPendingEmail, otp: otpCode });
      setStoredUser(response.data.user);
      localStorage.setItem('loginTime', Date.now().toString());
      onAuth(response.data.user, selectedCategory);
    } catch (err) {
      setError(friendlyAuthError(err, 'Invalid code'));
    } finally {
      setOtpLoading(false);
    }
  };

  const handleOtpResend = async () => {
    if (otpResendSecs > 0) return;
    try {
      await authAPI.resendOtp({ email: otpPendingEmail });
      setOtpResendSecs(30);
      setError('');
    } catch {
      setError('Could not resend code — please try signing in again');
    }
  };

  // Countdown timer for OTP resend
  useEffect(() => {
    if (!otpStep || otpResendSecs <= 0) return;
    const t = setInterval(() => setOtpResendSecs((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [otpStep, otpResendSecs]);

  // Reset Turnstile widget whenever the active mode changes
  useEffect(() => {
    setTurnstileToken('');
    setTurnstileKey((k) => k + 1);
  }, [mode]);

  const submitGuestLogin = async () => {
    const { gender, age } = guestData;
    if (!gender || !age) {
      setError('Pick your gender and age to continue');
      return;
    }
    if (parseInt(age) < 18) {
      setError('You must be 18 or older to use Bloop.');
      return;
    }
    if (TURNSTILE_ENABLED && !turnstileToken) {
      setError('Please complete the security check before continuing.');
      return;
    }
    await doGuestLogin();
  };

  const doGuestLogin = async () => {
    setLoading(true);
    try {
      const _uuid =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
      const randomId = _uuid.replace(/-/g, '').slice(0, 6);
      const response = await authAPI.guest({
        name: guestData.name || `guest_${randomId}`,
        gender: guestData.gender,
        age: parseInt(guestData.age),
        country: guestData.country || undefined,
        language: guestData.language || 'English',
        avatar_key: guestData.avatar || null,
        cfTurnstileToken: turnstileToken,
      });
      setStoredUser(response.data.user);
      localStorage.setItem('loginTime', Date.now().toString());
      onAuth(response.data.user, selectedCategory, { needsGuestLocality: true });
    } catch (err) {
      setError(friendlyAuthError(err, 'Guest login failed'));
      setTurnstileToken('');
      setTurnstileKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  let errorContent = error;
  if (error === '_not_registered_') {
    errorContent = (
      <>
        No account with this email.{' '}
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setError('');
          }}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            fontSize: 13,
            fontWeight: 700,
            color: 'inherit',
            cursor: 'pointer',
            textDecoration: 'underline',
            fontFamily: 'inherit',
          }}
        >
          Sign up instead
        </button>
      </>
    );
  } else if (error === '_wrong_password_') {
    errorContent =
      "Wrong password. Check it and try again — or use Google if that's how you signed up.";
  }

  const bg = darkMode
    ? 'radial-gradient(ellipse at 20% 10%, rgba(99,102,241,0.12) 0%, transparent 50%), radial-gradient(ellipse at 80% 90%, rgba(79,70,229,0.1) 0%, transparent 50%), #0b0d14'
    : 'radial-gradient(ellipse at 20% 0%, rgba(99,102,241,0.10) 0%, transparent 55%), linear-gradient(180deg, #f8fafc 0%, #eef2ff 100%)';

  const cardBg = darkMode ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.78)';
  const textColor = darkMode ? '#f1f5f9' : '#0f172a';
  const subText = darkMode ? 'rgba(226,232,240,0.62)' : '#475569';
  const danger = darkMode ? '#f87171' : '#dc2626';
  const inputBg = darkMode ? 'rgba(255,255,255,0.07)' : '#ffffff';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.12)';

  const inputStyle = {
    width: '100%',
    padding: '11px 14px',
    fontSize: '14px',
    borderRadius: '12px',
    border: `1.5px solid ${inputBorder}`,
    background: inputBg,
    color: textColor,
    outline: 'none',
    transition: 'border-color 0.3s, box-shadow 0.3s',
    boxSizing: 'border-box',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
  };
  const inputWithIconStyle = { ...inputStyle, paddingLeft: '40px' };
  const inputWithIconsStyle = { ...inputStyle, paddingLeft: '40px', paddingRight: '40px' };
  const labelStyle = {
    fontSize: '12px',
    fontWeight: '600',
    color: subText,
    marginBottom: '4px',
    display: 'block',
    letterSpacing: '0.02em',
  };
  const iconWrapStyle = { position: 'relative' };
  const leftIconStyle = {
    position: 'absolute',
    left: 12,
    top: '50%',
    transform: 'translateY(-50%)',
    pointerEvents: 'none',
    color: darkMode ? '#a5b4fc' : '#6366f1',
    opacity: 0.85,
    display: 'flex',
  };

  const providerThemes = darkMode
    ? {
        google: {
          btn: {
            background: 'rgba(255,255,255,0.06)',
            color: '#f1f5f9',
            border: '1px solid rgba(255,255,255,0.14)',
          },
          chip: { background: '#fff' },
          chev: 'rgba(255,255,255,0.35)',
        },
        phone: {
          btn: {
            background: 'rgba(59,130,246,0.08)',
            color: '#dbeafe',
            border: '1px solid rgba(96,165,250,0.2)',
          },
          chip: { background: '#1d4ed8', color: '#fff' },
          chev: 'rgba(147,197,253,0.5)',
        },
        guest: {
          btn: {
            background: 'rgba(245,158,11,0.07)',
            color: '#fde68a',
            border: '1px solid rgba(251,191,36,0.2)',
          },
          chip: { background: '#d97706', color: '#fff' },
          chev: 'rgba(253,230,138,0.45)',
        },
      }
    : {
        google: {
          btn: {
            background: '#fff',
            color: '#111827',
            border: '1px solid rgba(15,23,42,0.12)',
            boxShadow: '0 1px 2px rgba(15,23,42,0.06)',
          },
          chip: { background: '#f8fafc', border: '1px solid rgba(15,23,42,0.08)' },
          chev: 'rgba(15,23,42,0.3)',
        },
        phone: {
          btn: {
            background: '#f3f8ff',
            color: '#1e40af',
            border: '1px solid rgba(59,130,246,0.22)',
          },
          chip: { background: '#2563eb', color: '#fff' },
          chev: 'rgba(37,99,235,0.4)',
        },
        guest: {
          btn: {
            background: '#fffcfe',
            color: '#78350f',
            border: '1px solid rgba(245,158,11,0.22)',
          },
          chip: { background: '#f59e0b', color: '#fff' },
          chev: 'rgba(120,53,15,0.38)',
        },
      };

  const chevron = (c) => (
    <svg
      className="signin-provider-chev"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke={c}
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="9 18 15 12 9 6" />
    </svg>
  );

  const genderColor = { male: '#3B82F6', female: '#EC4899' };
  const genderShadow = { male: 'rgba(59,130,246,0.35)', female: 'rgba(236,72,153,0.35)' };

  // Desktop: richer indigo on the primary actions; the form sits on a clean surface beside the brand panel.
  const primaryGrad = wide
    ? 'linear-gradient(135deg, #6366f1 0%, #4f46e5 55%, #7c3aed 100%)'
    : 'linear-gradient(135deg, #6366f1, #4f46e5)';

  const wideSurface = darkMode
    ? 'radial-gradient(60% 45% at 100% 0%, rgba(99,102,241,0.14) 0%, transparent 70%), #0b0d14'
    : 'radial-gradient(60% 45% at 100% 0%, rgba(99,102,241,0.08) 0%, transparent 70%), #ffffff';

  return (
    <div
      className="signin-outer"
      style={
        wide
          ? {
              minHeight: '100vh',
              background: wideSurface,
              position: 'relative',
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1.05fr) minmax(0, 1fr)',
            }
          : {
              minHeight: '100vh',
              background: bg,
              position: 'relative',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'background 0.4s ease',
              paddingInline: 24,
              paddingBlock: 80,
            }
      }
    >
      {/* E2EE Key Backup Modal */}
      {showKeyBackup && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.7)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
          }}
        >
          <div
            style={{
              background: darkMode ? '#0f172a' : '#ffffff',
              border: `1px solid ${darkMode ? 'rgba(99,102,241,0.4)' : 'rgba(99,102,241,0.2)'}`,
              borderRadius: 16,
              padding: 32,
              maxWidth: 420,
              width: '90%',
              textAlign: 'center',
              boxShadow: darkMode
                ? '0 24px 80px rgba(0,0,0,0.6)'
                : '0 12px 48px rgba(99,102,241,0.15)',
            }}
          >
            <div style={{ fontSize: 40, marginBottom: 12 }}>🔐</div>
            <h3 style={{ color: textColor, marginBottom: 8 }}>Save Your Encryption Key</h3>
            <p style={{ color: subText, fontSize: 14, lineHeight: 1.6, marginBottom: 24 }}>
              Bloop uses end-to-end encryption. Your messages can only be read on your device. If
              you lose this key, your messages <strong>cannot be recovered by anyone</strong> — not
              even us.
            </p>
            <button
              onClick={downloadKeyBackup}
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: 8,
                border: 'none',
                background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
                color: '#fff',
                fontWeight: 700,
                fontSize: 15,
                cursor: 'pointer',
                marginBottom: 12,
              }}
            >
              Download Key Backup
            </button>
            <button
              onClick={() => setShowKeyBackup(false)}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: 8,
                border: `1px solid ${darkMode ? 'rgba(255,255,255,0.2)' : 'rgba(99,102,241,0.25)'}`,
                background: 'transparent',
                color: subText,
                cursor: 'pointer',
                fontSize: 14,
              }}
            >
              I'll do this later
            </button>
          </div>
        </div>
      )}

      {/* Ambient orbs — match Welcome page (mobile; desktop has the brand panel) */}
      {!wide && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 0,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'absolute',
              width: 800,
              height: 800,
              borderRadius: '50%',
              background: darkMode
                ? 'radial-gradient(ellipse at center, rgba(99,102,241,0.18) 0%, transparent 65%)'
                : 'radial-gradient(ellipse at center, rgba(99,102,241,0.12) 0%, transparent 65%)',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -55%)',
              animation: 'bloopOrbTop 8s ease-in-out infinite',
            }}
          />
          <div
            style={{
              position: 'absolute',
              width: 500,
              height: 500,
              borderRadius: '50%',
              background: darkMode
                ? 'radial-gradient(ellipse at center, rgba(79,70,229,0.14) 0%, transparent 65%)'
                : 'radial-gradient(ellipse at center, rgba(79,70,229,0.09) 0%, transparent 65%)',
              top: '50%',
              left: '50%',
              transform: 'translate(-30%, -30%)',
              animation: 'bloopOrbBot 10s ease-in-out infinite',
            }}
          />
        </div>
      )}

      <style>{`
        @keyframes fadeUp { from { opacity:0; transform: translateY(20px); } to { opacity:1; transform: translateY(0); } }
        @keyframes bloopOrbTop { 0%, 100% { transform: translate(-50%,-55%) scale(1); } 50% { transform: translate(-50%,-58%) scale(1.06); } }
        @keyframes bloopOrbBot { 0%, 100% { transform: translate(-30%,-30%) scale(1); } 50% { transform: translate(-28%,-33%) scale(1.08); } }
        @keyframes shake { 0%, 100% {transform: translateX(0)} 20%{transform: translateX(-6px)} 40%{transform: translateX(6px)} 60%{transform: translateX(-4px)} 80%{transform: translateX(4px)} }
        @keyframes onlineDot { 0%, 100% { opacity:1; } 50% { opacity:0.4; } }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes bloopLogoRing { 0% { transform: scale(0.85); opacity: 0.6; } 50% { transform: scale(1.25); opacity: 0; } 100% { transform: scale(0.85); opacity: 0; } }
        @keyframes shimmer { 0% { left: -80%; } 100% { left: 120%; } }
        @keyframes gradientShift { 0% { background-position: 0% 50%; } 50% { background-position: 100% 50%; } 100% { background-position: 0% 50%; } }
        .signin-input:focus { border-color: #6366f1 !important; box-shadow: 0 0 0 3px rgba(99,102,241,0.13) !important; }
        .signin-input::placeholder { color: rgba(150,150,180,0.6); }
        .signin-input::-ms-reveal, .signin-input::-ms-clear { display: none; }
        .signin-input::-webkit-credentials-auto-fill-button { display: none !important; }
        .signin-input[type="password"]::-webkit-textfield-decoration-container { display: none; }
        .signin-btn-submit { overflow: hidden; }
        .signin-btn-submit::after { content: ''; position: absolute; top: 0; left: -80%; width: 60%; height: 100%; background: linear-gradient(120deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%); transform: skewX(-20deg); animation: shimmer 3.5s ease-in-out 1.2s infinite; pointer-events: none; }
        .signin-btn-submit:hover:not(:disabled) { transform: translateY(-2px); box-shadow: 0 12px 32px rgba(99,102,241,0.5) !important; }
        .signin-btn-submit:active:not(:disabled) { transform: translateY(0); }
        .signin-cta { overflow: hidden; display: flex; align-items: center; justify-content: center; gap: 8px; -webkit-tap-highlight-color: transparent; }
        .signin-cta.is-live::after { content: ''; position: absolute; top: 0; left: -80%; width: 60%; height: 100%; background: linear-gradient(120deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%); transform: skewX(-20deg); animation: shimmer 3.5s ease-in-out 1.2s infinite; pointer-events: none; }
        .signin-cta.is-live:hover { transform: translateY(-1px); filter: brightness(1.06); box-shadow: inset 0 1px 0 rgba(255,255,255,0.32), inset 0 -2px 0 rgba(0,0,0,0.12), 0 2px 4px rgba(30,27,75,0.25), 0 18px 34px -10px rgba(99,102,241,0.8) !important; }
        .signin-cta.is-live:active { transform: translateY(0) scale(0.985); filter: brightness(0.97); }
        .signin-cta:focus-visible { outline: 3px solid rgba(129,140,248,0.6); outline-offset: 3px; }
        .signin-cta-arrow { transition: transform .18s ease; }
        .signin-cta.is-live:hover .signin-cta-arrow { transform: translateX(3px); }
        @media (prefers-reduced-motion: reduce) {
          .signin-cta.is-live::after { animation: none; display: none; }
          .signin-cta.is-live:hover, .signin-cta.is-live:active, .signin-cta.is-live:hover .signin-cta-arrow { transform: none; }
        }
        .signin-error-shake { animation: shake 0.4s ease; }
        .signin-provider { width: 100%; min-height: 56px; padding: 10px 14px 10px 14px; border-radius: 14px; font-size: 14px; font-weight: 600; font-family: inherit; text-align: left; cursor: pointer; display: flex; align-items: center; gap: 12px; transition: transform .15s ease, box-shadow .15s ease; -webkit-tap-highlight-color: transparent; }
        .signin-provider:hover { transform: translateY(-1px); box-shadow: 0 6px 20px rgba(15,23,42,0.1); }
        .signin-provider:active { transform: translateY(0); }
        .signin-provider:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
        .signin-provider-chip { width: 36px; height: 36px; border-radius: 10px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
        .signin-provider-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
        .signin-provider-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.3; }
        .signin-provider-sub { font-size: 11.5px; font-weight: 400; opacity: 0.62; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.3; }
        .signin-provider-chev { flex-shrink: 0; transition: transform .15s ease; }
        .signin-provider:hover .signin-provider-chev { transform: translateX(2px); }
        @media (max-width: 320px) {
          .signin-outer { padding-inline: 10px !important; padding-block: 60px !important; }
          .signin-card { padding: 24px 16px 20px !important; border-radius: 18px !important; }
          .signin-card h2 { font-size: 22px !important; }
          .signin-card .signin-logo-wrap { width: 42px !important; height: 42px !important; margin-bottom: 12px !important; }
          .signin-tab-switcher { margin-bottom: 12px !important; }
          .signin-tab-switcher button { padding: 7px 0 !important; font-size: 12px !important; }
          .signin-input { font-size: 14px !important; padding: 10px 12px 10px 38px !important; }
          .signin-btn-submit { padding: 11px !important; font-size: 14px !important; }
          .signin-cta { min-height: 46px !important; font-size: 14px !important; }
          .signin-trust-strip { gap: 8px !important; margin-top: 10px !important; }
          .signin-trust-strip span { font-size: 9px !important; }
          .signin-top-nav { top: 12px !important; left: 12px !important; right: 12px !important; }
        }
      `}</style>

      {/* Top bar (mobile; the brand panel carries the logo & live count on desktop) */}
      {!wide && (
        <nav
          className="signin-top-nav"
          style={{
            position: 'absolute',
            top: 20,
            left: 24,
            right: 24,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            zIndex: 10,
          }}
        >
          <button
            type="button"
            onClick={() => (window.location.href = '/')}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 0,
              display: 'flex',
              alignItems: 'center',
            }}
            aria-label="Go to home"
          >
            <BloopLogo size={28} darkMode={darkMode} withText />
          </button>
          <LiveCount darkMode={darkMode} />
        </nav>
      )}

      {wide && <BrandPanel />}

      {/* Main card — desktop: the form floats on the clean right-hand surface */}
      <div
        style={
          wide
            ? {
                minHeight: '100vh',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '56px clamp(32px, 5vw, 88px)',
                boxSizing: 'border-box',
              }
            : { display: 'contents' }
        }
      >
        <div
          className="signin-card"
          style={
            wide
              ? {
                  width: '100%',
                  maxWidth: 400,
                  position: 'relative',
                  zIndex: 1,
                }
              : {
                  width: '100%',
                  maxWidth: '440px',
                  background: cardBg,
                  borderRadius: '28px',
                  padding: '40px 36px 32px',
                  backdropFilter: 'blur(24px)',
                  WebkitBackdropFilter: 'blur(24px)',
                  border: darkMode
                    ? '1px solid rgba(255,255,255,0.08)'
                    : '1px solid rgba(99,102,241,0.18)',
                  boxShadow: darkMode
                    ? '0 24px 80px rgba(0,0,0,0.5), 0 0 0 1px rgba(99,102,241,0.1)'
                    : '0 12px 48px rgba(99,102,241,0.12), 0 0 0 1px rgba(99,102,241,0.1)',
                  animation: 'fadeUp 0.5s ease-out',
                  position: 'relative',
                  zIndex: 1,
                  maxHeight: 'calc(100vh - 120px)',
                  overflowY: 'auto',
                }
          }
        >
          {/* Top glow accent line */}
          {!wide && (
            <div
              style={{
                position: 'sticky',
                top: 0,
                left: 0,
                right: 0,
                height: 1,
                zIndex: 10,
                background:
                  'linear-gradient(90deg, transparent 0%, #6366f1 25%, #818cf8 60%, #818cf8 80%, transparent 100%)',
                opacity: darkMode ? 0.7 : 0.5,
                pointerEvents: 'none',
                marginBottom: -1,
              }}
            />
          )}

          {/* OTP Verification Step */}
          {otpStep && (
            <form onSubmit={handleOtpSubmit}>
              <AuthTopBar darkMode={darkMode} onBack={backFromSubview} />
              <div style={{ textAlign: 'center', marginBottom: 24 }}>
                <div style={{ fontSize: 40, marginBottom: 10, lineHeight: 1 }}>
                  {otpMaskedPhone ? '📱' : '✉️'}
                </div>
                <h3 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 800, color: textColor }}>
                  {otpMaskedPhone ? 'Check your phone' : 'Check your email'}
                </h3>
                <p style={{ margin: 0, fontSize: 13.5, color: subText, lineHeight: 1.55 }}>
                  We sent a 6-digit code to{' '}
                  {otpMaskedPhone ? (
                    <>
                      <strong style={{ color: textColor }}>{otpMaskedPhone}</strong> via SMS
                    </>
                  ) : (
                    <strong style={{ color: textColor }}>{otpMaskedEmail}</strong>
                  )}
                  {otpMaskedPhone && otpMaskedEmail && (
                    <p style={{ margin: '6px 0 0', fontSize: 12, color: subText }}>
                      Also sent to <strong style={{ color: textColor }}>{otpMaskedEmail}</strong>
                    </p>
                  )}
                </p>
              </div>

              <AuthError darkMode={darkMode}>{error}</AuthError>

              <div style={{ marginBottom: 20 }}>
                <label
                  htmlFor="otp-input"
                  style={{ ...labelStyle, display: 'block', marginBottom: 6 }}
                >
                  Verification Code
                </label>
                <input
                  id="otp-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  aria-label="6-digit verification code"
                  value={otpCode}
                  onChange={(e) => {
                    setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                    setError('');
                  }}
                  autoFocus
                  className="signin-input"
                  style={{
                    ...inputStyle,
                    textAlign: 'center',
                    fontSize: 28,
                    fontWeight: 800,
                    letterSpacing: 12,
                    padding: '14px 16px',
                  }}
                />
              </div>

              <button
                type="submit"
                disabled={otpLoading || otpCode.length !== 6}
                className={!otpLoading && otpCode.length === 6 ? 'signin-btn-submit' : ''}
                style={{
                  width: '100%',
                  padding: '16px',
                  border: 'none',
                  borderRadius: '14px',
                  background: otpCode.length !== 6 ? 'rgba(107,114,128,0.3)' : primaryGrad,
                  color: '#fff',
                  fontSize: '16px',
                  fontWeight: '700',
                  cursor: otpLoading || otpCode.length !== 6 ? 'not-allowed' : 'pointer',
                  boxShadow: otpCode.length !== 6 ? 'none' : '0 8px 24px rgba(99,102,241,0.35)',
                  transition: 'all 0.3s',
                  opacity: otpLoading ? 0.7 : 1,
                  marginBottom: 12,
                }}
              >
                {otpLoading ? (
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                    }}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#fff"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      style={{ animation: 'spin 0.8s linear infinite' }}
                    >
                      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                    </svg>
                    Verifying...
                  </span>
                ) : (
                  'Verify & Sign In'
                )}
              </button>

              <div style={{ textAlign: 'center', fontSize: 13, color: subText }}>
                <button
                  type="button"
                  onClick={handleOtpResend}
                  disabled={otpResendSecs > 0}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: otpResendSecs > 0 ? subText : '#6366f1',
                    fontWeight: 600,
                    cursor: otpResendSecs > 0 ? 'default' : 'pointer',
                    fontSize: 13,
                  }}
                >
                  {otpResendSecs > 0 ? `Resend code in ${otpResendSecs}s` : 'Resend code'}
                </button>
              </div>
            </form>
          )}

          {/* Phone login */}
          {phoneLogin && !otpStep && (
            <PhoneLogin
              darkMode={darkMode}
              textColor={textColor}
              subText={subText}
              inputStyle={inputStyle}
              labelStyle={labelStyle}
              onBack={backFromSubview}
              onSuccess={handlePhoneLoginSuccess}
            />
          )}

          {/* Screen 2: artifact-style layout */}
          {!otpStep && !phoneLogin && (
            <>
              {mode === 'guest' && <AuthTopBar darkMode={darkMode} onBack={backFromSubview} />}
              {mode === 'guest' ? (
                <div style={{ display: 'flex', justifyContent: 'center', margin: '0 0 14px' }}>
                  <AppIconTile tone="guest" size={52} radius={15}>
                    <GuestGlyph size={26} />
                  </AppIconTile>
                </div>
              ) : (
                <div
                  style={{
                    position: 'relative',
                    width: 52,
                    height: 52,
                    margin: '8px auto 18px',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: '50%',
                      background: darkMode
                        ? 'linear-gradient(135deg, rgba(99,102,241,0.22), rgba(79,70,229,0.18))'
                        : 'linear-gradient(135deg, rgba(99,102,241,0.12), rgba(129,140,248,0.1))',
                      border: darkMode
                        ? '1px solid rgba(99,102,241,0.3)'
                        : '1px solid rgba(99,102,241,0.2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 0 24px rgba(99,102,241,0.2)',
                    }}
                  >
                    <BloopLogo size={26} darkMode={darkMode} />
                  </div>
                </div>
              )}

              {/* Headline */}
              <h2
                style={{
                  margin: '0 0 4px',
                  textAlign: 'center',
                  fontWeight: mode === 'guest' ? 700 : 800,
                  fontSize: mode === 'guest' ? 21 : 28,
                  color: textColor,
                  letterSpacing: '-0.03em',
                  lineHeight: 1.15,
                }}
              >
                {mode === 'guest' ? (
                  'Continue as guest'
                ) : mode === 'signup' ? (
                  <>
                    Create <span style={{ color: darkMode ? '#a5b4fc' : '#4f46e5' }}>Account</span>
                  </>
                ) : (
                  <>
                    Welcome <span style={{ color: darkMode ? '#a5b4fc' : '#4f46e5' }}>back</span>
                  </>
                )}
              </h2>

              {mode === 'guest' ? (
                <p
                  style={{
                    margin: '0 0 20px',
                    textAlign: 'center',
                    fontSize: 13,
                    color: subText,
                    lineHeight: 1.55,
                  }}
                >
                  Start talking in seconds — no email, no password. Guest access lasts 1 hour;
                  create an account any time to keep going.
                </p>
              ) : (
                <RotatingSubtext color={subText} />
              )}

              {/* Sign-in providers — equal weight, neutral */}
              {mode !== 'guest' && (
                <div
                  style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}
                >
                  <button
                    type="button"
                    className="signin-provider"
                    onClick={() => {
                      window.location.href = `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api/auth/google`;
                    }}
                    style={providerThemes.google.btn}
                  >
                    <span className="signin-provider-chip" style={providerThemes.google.chip}>
                      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          fill="#4285F4"
                        />
                        <path
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          fill="#34A853"
                        />
                        <path
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
                          fill="#FBBC05"
                        />
                        <path
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                          fill="#EA4335"
                        />
                      </svg>
                    </span>
                    <span className="signin-provider-text">
                      <span className="signin-provider-label">Continue with Google</span>
                      <span className="signin-provider-sub">
                        Sign in or create an account with your Google profile
                      </span>
                    </span>
                    {chevron(providerThemes.google.chev)}
                  </button>

                  <button
                    type="button"
                    className="signin-provider"
                    onClick={() => {
                      setPhoneLogin(true);
                      setError('');
                    }}
                    style={providerThemes.phone.btn}
                  >
                    <AppIconTile tone="phone">
                      <PhoneGlyph />
                    </AppIconTile>
                    <span className="signin-provider-text">
                      <span className="signin-provider-label">Continue with number</span>
                      <span className="signin-provider-sub">
                        No password — we'll send you a one-time code
                      </span>
                    </span>
                    {chevron(providerThemes.phone.chev)}
                  </button>

                  <button
                    type="button"
                    className="signin-provider"
                    onClick={() => {
                      setMode('guest');
                      setError('');
                      setAgeWarning('');
                    }}
                    style={providerThemes.guest.btn}
                  >
                    <AppIconTile tone="guest">
                      <GuestGlyph />
                    </AppIconTile>
                    <span className="signin-provider-text">
                      <span className="signin-provider-label">Continue as guest</span>
                      <span className="signin-provider-sub">
                        Try for free — no sign-up, no commitment
                      </span>
                    </span>
                    {chevron(providerThemes.guest.chev)}
                  </button>
                </div>
              )}

              {/* or divider — only when showing email form */}
              {mode !== 'guest' && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    marginBottom: 16,
                    color: subText,
                    fontSize: 11,
                    letterSpacing: '0.08em',
                  }}
                >
                  <div
                    style={{
                      flex: 1,
                      height: 1,
                      background: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
                    }}
                  />
                  or use email
                  <div
                    style={{
                      flex: 1,
                      height: 1,
                      background: darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
                    }}
                  />
                </div>
              )}

              {/* Error */}
              <AuthError darkMode={darkMode}>{errorContent}</AuthError>

              {/* Age Warning */}
              {ageWarning && (
                <div
                  style={{
                    padding: '12px 16px',
                    borderRadius: '12px',
                    marginBottom: '16px',
                    background: 'rgba(245,158,11,0.1)',
                    color: darkMode ? '#fbbf24' : '#b45309',
                    fontSize: '13px',
                    fontWeight: '600',
                    border: '1px solid rgba(251,191,36,0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ flexShrink: 0 }}
                    aria-hidden="true"
                  >
                    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>{' '}
                  {ageWarning}
                </div>
              )}

              {/* Guest form */}
              {mode === 'guest' && (
                <div>
                  <div style={{ marginBottom: 12 }}>
                    <label style={labelStyle}>Display Name (optional)</label>
                    <div style={iconWrapStyle}>
                      <span style={leftIconStyle}>
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                          <circle cx="12" cy="7" r="4" />
                        </svg>
                      </span>
                      <input
                        type="text"
                        placeholder="Nickname or stay anonymous"
                        value={guestData.name}
                        onChange={(e) => setGuestData((p) => ({ ...p, name: e.target.value }))}
                        maxLength={15}
                        className="signin-input"
                        style={inputWithIconStyle}
                      />
                    </div>
                  </div>

                  <div style={{ marginBottom: 12 }}>
                    <label style={labelStyle}>Gender *</label>
                    <div
                      style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}
                    >
                      {[
                        {
                          g: 'male',
                          label: 'Male',
                          icon: (
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="#3B82F6"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="10" cy="14" r="5" />
                              <line x1="19" y1="5" x2="14.14" y2="9.86" />
                              <polyline points="15 5 19 5 19 9" />
                            </svg>
                          ),
                        },
                        {
                          g: 'female',
                          label: 'Female',
                          icon: (
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="#EC4899"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="12" cy="10" r="5" />
                              <line x1="12" y1="15" x2="12" y2="21" />
                              <line x1="9" y1="19" x2="15" y2="19" />
                            </svg>
                          ),
                        },
                        {
                          g: 'other',
                          label: 'Other',
                          icon: (
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="#8B5CF6"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <circle cx="12" cy="12" r="5" />
                              <line x1="12" y1="2" x2="12" y2="7" />
                              <line x1="12" y1="17" x2="12" y2="22" />
                            </svg>
                          ),
                        },
                      ].map(({ g, label, icon }) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setGuestData((p) => ({ ...p, gender: g }))}
                          style={{
                            padding: '10px 6px',
                            borderRadius: '12px',
                            border:
                              guestData.gender === g
                                ? `2px solid ${genderColor[g] || '#8B5CF6'}`
                                : `1.5px solid ${darkMode ? 'rgba(255,255,255,0.1)' : 'rgba(99,102,241,0.15)'}`,
                            cursor: 'pointer',
                            fontSize: '12px',
                            fontWeight: '700',
                            transition: 'all 0.25s',
                            background: inputBg,
                            color: textColor,
                            boxShadow:
                              guestData.gender === g
                                ? `0 0 0 1px ${genderShadow[g] || 'rgba(139,92,246,0.35)'}, 0 4px 16px ${genderShadow[g] || 'rgba(139,92,246,0.35)'}`
                                : 'none',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '4px',
                            transform: guestData.gender === g ? 'scale(1.03)' : 'scale(1)',
                          }}
                        >
                          {icon}
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div style={{ marginBottom: 12 }}>
                    <AgeDropdown
                      value={guestData.age}
                      onChange={handleGuestAgeChange}
                      darkMode={darkMode}
                      inputStyle={inputStyle}
                      labelStyle={labelStyle}
                    />
                  </div>

                  <div style={{ marginBottom: 16 }}>
                    <label style={labelStyle}>Language you'll chat in</label>
                    <div style={{ position: 'relative' }}>
                      <span style={{ ...leftIconStyle, pointerEvents: 'none', zIndex: 1 }}>
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <circle cx="12" cy="12" r="10" />
                          <line x1="2" y1="12" x2="22" y2="12" />
                          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                        </svg>
                      </span>
                      <select
                        value={guestData.language}
                        onChange={(e) => setGuestData((p) => ({ ...p, language: e.target.value }))}
                        style={{
                          ...inputStyle,
                          paddingLeft: 38,
                          appearance: 'none',
                          WebkitAppearance: 'none',
                          cursor: 'pointer',
                          colorScheme: darkMode ? 'dark' : 'light',
                        }}
                      >
                        {LANGUAGES.map((lang) => (
                          <option
                            key={lang}
                            value={lang}
                            style={{
                              background: darkMode ? '#0f172a' : '#ffffff',
                              color: darkMode ? '#e2e8f0' : '#0f172a',
                            }}
                          >
                            {lang}
                          </option>
                        ))}
                      </select>
                      <span
                        style={{
                          position: 'absolute',
                          right: 12,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          pointerEvents: 'none',
                          opacity: 0.5,
                        }}
                      >
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </span>
                    </div>
                  </div>

                  <TurnstileWidget key={`guest-${turnstileKey}`} onVerify={setTurnstileToken} />

                  <button
                    onClick={submitGuestLogin}
                    disabled={loading || !!ageWarning}
                    className={!ageWarning && !loading ? 'signin-btn-submit' : ''}
                    style={{
                      width: '100%',
                      padding: '16px',
                      border: 'none',
                      borderRadius: '14px',
                      position: 'relative',
                      background: ageWarning ? 'rgba(107,114,128,0.3)' : primaryGrad,
                      color: '#fff',
                      fontSize: '15px',
                      fontWeight: '700',
                      cursor: loading || ageWarning ? 'not-allowed' : 'pointer',
                      boxShadow: ageWarning ? 'none' : '0 8px 24px rgba(99,102,241,0.4)',
                      transition: 'all 0.3s',
                      opacity: loading ? 0.7 : 1,
                    }}
                  >
                    {loading ? (
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                        }}
                      >
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="#fff"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          style={{ animation: 'spin 0.8s linear infinite' }}
                        >
                          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                        </svg>
                        Please wait...
                      </span>
                    ) : (
                      'Start chatting free'
                    )}
                  </button>
                </div>
              )}

              {/* Email / password form (login + signup) */}
              {mode !== 'guest' && (
                <form onSubmit={mode === 'signup' ? handleSignUp : handleLogin}>
                  {/* Name — signup only */}
                  {mode === 'signup' && (
                    <div style={{ marginBottom: '12px' }}>
                      <label style={labelStyle}>Display name *</label>
                      <div style={iconWrapStyle}>
                        <span style={leftIconStyle}>
                          <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                            <circle cx="12" cy="7" r="4" />
                          </svg>
                        </span>
                        <input
                          type="text"
                          placeholder="Your display name"
                          name="nickname"
                          autoComplete="nickname"
                          aria-label="Display name"
                          value={formData.name}
                          onChange={(e) => handleChange('name', e.target.value)}
                          onBlur={() => handleBlurValidate('name')}
                          maxLength={15}
                          className="signin-input"
                          style={inputWithIconStyle}
                        />
                      </div>
                      {fieldErrors.name && (
                        <span
                          style={{ display: 'block', fontSize: 11, color: danger, marginTop: 4 }}
                        >
                          {fieldErrors.name}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Email */}
                  <div style={{ marginBottom: '10px' }}>
                    <div style={iconWrapStyle}>
                      <span style={leftIconStyle}>
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                          <polyline points="22,6 12,13 2,6" />
                        </svg>
                      </span>
                      <input
                        type="email"
                        placeholder="your@email.com"
                        name="email"
                        autoComplete="email"
                        aria-label="Email"
                        value={formData.email}
                        onChange={(e) => handleChange('email', e.target.value)}
                        onBlur={() => handleBlurValidate('email')}
                        className="signin-input"
                        style={inputWithIconStyle}
                      />
                    </div>
                    {fieldErrors.email && (
                      <span style={{ display: 'block', fontSize: 11, color: danger, marginTop: 4 }}>
                        {fieldErrors.email}
                      </span>
                    )}
                  </div>

                  {/* Password */}
                  <div style={{ marginBottom: mode === 'signup' && formData.password ? 6 : 14 }}>
                    <div style={iconWrapStyle}>
                      <span style={leftIconStyle}>
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                      </span>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        placeholder="••••••••"
                        name="password"
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                        aria-label="Password"
                        value={formData.password}
                        onChange={(e) => handleChange('password', e.target.value)}
                        onBlur={() => handleBlurValidate('password')}
                        className="signin-input"
                        style={inputWithIconsStyle}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((p) => !p)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        style={{
                          position: 'absolute',
                          right: 10,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          padding: 4,
                          color: subText,
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        {showPassword ? (
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                            <line x1="1" y1="1" x2="23" y2="23" />
                          </svg>
                        ) : (
                          <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                            <circle cx="12" cy="12" r="3" />
                          </svg>
                        )}
                      </button>
                    </div>
                    {fieldErrors.password && (
                      <span style={{ display: 'block', fontSize: 11, color: danger, marginTop: 4 }}>
                        {fieldErrors.password}
                      </span>
                    )}
                    {mode === 'login' && (
                      <div style={{ textAlign: 'right', marginTop: 6 }}>
                        <a
                          href="/reset-password"
                          style={{
                            fontSize: 12.5,
                            fontWeight: 600,
                            color: '#6366f1',
                            textDecoration: 'none',
                          }}
                        >
                          Forgot password?
                        </a>
                      </div>
                    )}
                    {mode === 'signup' && formData.password && (
                      <div style={{ marginTop: 8 }}>
                        <div style={{ display: 'flex', gap: 4 }}>
                          {[1, 2, 3, 4].map((n) => (
                            <div
                              key={n}
                              style={{
                                flex: 1,
                                height: 3,
                                borderRadius: 2,
                                background:
                                  n <= pwStrength
                                    ? pwStrengthColor
                                    : darkMode
                                      ? 'rgba(255,255,255,0.1)'
                                      : '#e2e8f0',
                                transition: 'background 0.3s ease',
                              }}
                            />
                          ))}
                        </div>
                        <span
                          style={{
                            fontSize: 11,
                            color: pwStrengthColor,
                            fontWeight: 600,
                            marginTop: 3,
                            display: 'inline-block',
                          }}
                        >
                          {pwStrengthLabel}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* No extra fields — gender/age/location/referral collected in onboarding wizard after signup */}

                  <TurnstileWidget key={`form-${turnstileKey}`} onVerify={setTurnstileToken} />

                  <button
                    type="submit"
                    disabled={loading || (mode === 'signup' && !!ageWarning)}
                    className={
                      'signin-cta' +
                      (!(mode === 'signup' && ageWarning) && !loading ? ' is-live' : '')
                    }
                    style={{
                      width: '100%',
                      minHeight: 54,
                      padding: '0 20px',
                      border: 'none',
                      borderRadius: '14px',
                      position: 'relative',
                      background:
                        mode === 'signup' && ageWarning
                          ? darkMode
                            ? 'rgba(255,255,255,0.07)'
                            : '#e5e7eb'
                          : 'linear-gradient(135deg, #7173f6 0%, #4f46e5 52%, #6d28d9 100%)',
                      color:
                        mode === 'signup' && ageWarning
                          ? darkMode
                            ? 'rgba(255,255,255,0.4)'
                            : '#9ca3af'
                          : '#fff',
                      fontSize: '15px',
                      fontWeight: '700',
                      letterSpacing: '0.015em',
                      textShadow:
                        mode === 'signup' && ageWarning
                          ? 'none'
                          : '0 1px 1px rgba(30,27,75,0.35)',
                      cursor: loading
                        ? 'progress'
                        : mode === 'signup' && ageWarning
                          ? 'not-allowed'
                          : 'pointer',
                      boxShadow:
                        mode === 'signup' && ageWarning
                          ? 'none'
                          : 'inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -2px 0 rgba(0,0,0,0.12), 0 2px 4px rgba(30,27,75,0.22), 0 12px 28px -10px rgba(99,102,241,0.7)',
                      transition:
                        'transform .18s ease, box-shadow .18s ease, filter .18s ease, opacity .18s ease',
                      opacity: loading ? 0.8 : 1,
                      marginBottom: '12px',
                    }}
                  >
                    {loading ? (
                      <>
                        <svg
                          width="16"
                          height="16"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="#fff"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          style={{ animation: 'spin 0.8s linear infinite' }}
                        >
                          <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                        </svg>
                        Please wait...
                      </>
                    ) : (
                      <>
                        {mode === 'signup' ? 'Create Account' : 'Sign In'}
                        <svg
                          className="signin-cta-arrow"
                          aria-hidden="true"
                          width="17"
                          height="17"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M5 12h14M13 6l6 6-6 6" />
                        </svg>
                      </>
                    )}
                  </button>

                  {mode === 'login' ? (
                    <p
                      style={{
                        textAlign: 'center',
                        margin: '12px 0 0',
                        fontSize: 13,
                        color: subText,
                      }}
                    >
                      Don't have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setMode('signup');
                          setAgeWarning('');
                          setError('');
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#6366f1',
                          cursor: 'pointer',
                        }}
                      >
                        Sign up
                      </button>
                    </p>
                  ) : (
                    <p
                      style={{
                        textAlign: 'center',
                        margin: '12px 0 0',
                        fontSize: 13,
                        color: subText,
                      }}
                    >
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => {
                          setMode('login');
                          setError('');
                          setAgeWarning('');
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontSize: 13,
                          fontWeight: 700,
                          color: '#6366f1',
                          cursor: 'pointer',
                        }}
                      >
                        Sign in
                      </button>
                    </p>
                  )}
                </form>
              )}

              {/* Trust strip (mobile — the brand panel shows these on desktop) */}
              {!wide && (
                <div className="signin-trust-strip" style={{ marginTop: 24, marginBottom: 4 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 0,
                      padding: '10px 0',
                      borderTop: `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(99,102,241,0.1)'}`,
                    }}
                  >
                    {[
                      {
                        icon: (
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                            <polyline points="9 12 11 14 15 10" />
                          </svg>
                        ),
                        label: 'Verified profiles',
                        color: '#22c55e',
                      },
                      {
                        icon: (
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <rect x="3" y="11" width="18" height="11" rx="2" />
                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                          </svg>
                        ),
                        label: 'Private by default',
                        color: '#6366f1',
                      },
                      {
                        icon: (
                          <svg
                            width="13"
                            height="13"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                          </svg>
                        ),
                        label: 'Free to join',
                        color: '#f59e0b',
                      },
                    ].map(({ icon, label, color }, i, arr) => (
                      <React.Fragment key={label}>
                        <div
                          style={{
                            flex: 1,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 8px',
                            borderRight:
                              i < arr.length - 1
                                ? `1px solid ${darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(99,102,241,0.1)'}`
                                : 'none',
                          }}
                        >
                          <span style={{ color, opacity: 0.9 }}>{icon}</span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 600,
                              color: subText,
                              letterSpacing: '0.01em',
                              textAlign: 'center',
                              lineHeight: 1.3,
                            }}
                          >
                            {label}
                          </span>
                        </div>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              )}

              {/* Terms */}
              <p
                style={{
                  fontSize: '11px',
                  color: subText,
                  textAlign: 'center',
                  marginTop: '8px',
                  lineHeight: 1.5,
                }}
              >
                By continuing, you agree to our{' '}
                <button
                  type="button"
                  onClick={() => window.open('/terms', '_blank', 'noopener,noreferrer')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#6366f1',
                    fontWeight: '600',
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: 'inherit',
                  }}
                >
                  Terms
                </button>{' '}
                &amp;{' '}
                <button
                  type="button"
                  onClick={() => window.open('/privacy', '_blank', 'noopener,noreferrer')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#6366f1',
                    fontWeight: '600',
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: 'inherit',
                  }}
                >
                  Privacy Policy
                </button>
              </p>
            </>
          )}
        </div>
      </div>

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
