import React, { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import { useEarnerAvailability, EARNER_SEARCH_PATH } from '../earner/useEarnerAvailability';
import { isEarnerGender } from '../../utils/genderAccent';

const FONT = "'Inter', 'SF Pro Text', -apple-system, sans-serif";
const FONT_HDG = "'Poppins', 'SF Pro Display', -apple-system, sans-serif";

/* Decorative SVG wave / blob behind the heading */
function BlobDecor({ color }) {
  return (
    <svg
      viewBox="0 0 200 200"
      width="100%"
      style={{ position: 'absolute', top: -30, right: -30, opacity: 0.18, pointerEvents: 'none' }}
      aria-hidden
    >
      <path
        fill={color}
        d="M44.4,-52.7C57.3,-43.6,67.6,-29.2,70.8,-13.1C74,3,70.1,20.8,61.3,35.7C52.5,50.5,38.9,62.4,22.9,68.7C6.8,75,-11.7,75.6,-27.8,69.3C-43.9,63,-57.5,49.7,-65.4,33.5C-73.2,17.3,-75.3,-1.9,-70.2,-18.5C-65.1,-35.2,-52.9,-49.2,-39,-57.5C-25,-65.8,-9.2,-68.4,5.4,-74.8C20.1,-81.2,31.5,-61.8,44.4,-52.7Z"
        transform="translate(100 100)"
      />
    </svg>
  );
}

/* Floating icon pill */
function Pill({ emoji, top, left, right, rotate = 0, size = 32 }) {
  return (
    <div
      aria-hidden
      style={{
        position: 'absolute',
        top,
        left,
        right,
        width: size,
        height: size,
        borderRadius: '50%',
        background: 'rgba(255,255,255,0.10)',
        border: '1px solid rgba(255,255,255,0.14)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size * 0.48,
        transform: `rotate(${rotate}deg)`,
        backdropFilter: 'blur(4px)',
        boxShadow: '0 4px 16px rgba(0,0,0,0.22)',
        pointerEvents: 'none',
      }}
    >
      {emoji}
    </div>
  );
}

export default function DesktopAdBanner({ user }) {
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isEarner = useMemo(() => isEarnerGender(user?.gender), [user]);
  const av = useEarnerAvailability({ enabled: isEarner && !user?.is_guest });

  /* Earner variant */
  if (isEarner) {
    return (
      <aside style={wrapStyle}>
        {/* Top card primary CTA */}
        <div
          style={{
            ...cardBase,
            background: 'linear-gradient(155deg, #0f2317 0%, #0a150e 50%, #060d09 100%)',
            border: '1px solid rgba(134,235,34,0.22)',
            boxShadow: '0 12px 40px rgba(0,0,0,0.55), 0 0 0 1px rgba(134,235,34,0.08)',
            position: 'relative',
            overflow: 'hidden',
            marginBottom: 12,
          }}
        >
          <BlobDecor color="#86EB22" />
          <Pill emoji="💸" top={14} right={14} rotate={12} />
          <Pill emoji="🎧" top={62} right={10} size={26} rotate={-8} />
          <Pill emoji="✨" top={110} right={18} size={24} rotate={15} />

          <div style={{ position: 'relative', zIndex: 1 }}>
            <p style={labelStyle}>For companions</p>
            <h2 style={{ ...hdgStyle, color: '#86EB22' }}>
              Start
              <br />
              Earning
              <br />
              Today
            </h2>
            <p style={{ ...bodyStyle, marginBottom: 20 }}>
              Go online and connect with callers waiting right now.
            </p>
            <button
              onClick={() =>
                av.anyOn
                  ? navigate(EARNER_SEARCH_PATH, { state: { from: pathname } })
                  : av.toggleAll()
              }
              disabled={av.saving}
              style={{
                ...ctaBtn,
                background: 'linear-gradient(135deg, #86EB22, #5fb818)',
                color: '#030b00',
                boxShadow: '0 6px 22px rgba(134,235,34,0.38)',
              }}
            >
              {av.anyOn ? "You're live →" : 'Go Online'}
            </button>
          </div>
        </div>

        {/* Secondary stats mini-card */}
        <div
          style={{
            ...cardBase,
            background: 'linear-gradient(135deg, #111827, #0a0f1a)',
            border: '1px solid rgba(255,255,255,0.07)',
            padding: '14px 16px',
          }}
        >
          <p style={labelStyle}>Quick stats</p>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {[
              { icon: '📞', label: 'Voice' },
              { icon: '📹', label: 'Video' },
              { icon: '💬', label: 'Chat' },
            ].map(({ icon, label }) => (
              <button
                key={label}
                onClick={() => navigate('/earner-earnings')}
                style={{
                  flex: 1,
                  padding: '10px 0',
                  borderRadius: 10,
                  border: '1px solid rgba(134,235,34,0.18)',
                  background: 'rgba(134,235,34,0.06)',
                  color: 'rgba(255,255,255,0.75)',
                  cursor: 'pointer',
                  fontFamily: FONT,
                  fontSize: 10,
                  fontWeight: 700,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span style={{ fontSize: 18 }}>{icon}</span>
                {label}
              </button>
            ))}
          </div>
        </div>
      </aside>
    );
  }

  /* Payer variant */
  return (
    <aside style={wrapStyle}>
      {/* Top card primary CTA */}
      <div
        style={{
          ...cardBase,
          background: 'linear-gradient(155deg, #0d0e2a 0%, #07081a 50%, #04050f 100%)',
          border: '1px solid rgba(99,102,241,0.28)',
          boxShadow: '0 12px 40px rgba(0,0,0,0.55), 0 0 0 1px rgba(99,102,241,0.10)',
          position: 'relative',
          overflow: 'hidden',
          marginBottom: 12,
        }}
      >
        <BlobDecor color="#6366f1" />
        <Pill emoji="📞" top={14} right={14} rotate={-10} />
        <Pill emoji="💬" top={62} right={10} size={26} rotate={8} />
        <Pill emoji="✨" top={110} right={18} size={24} rotate={-6} />

        <div style={{ position: 'relative', zIndex: 1 }}>
          <p style={labelStyle}>Meet someone new</p>
          <h2 style={{ ...hdgStyle, color: '#a5b4fc' }}>
            Connect
            <br />
            Right
            <br />
            Now
          </h2>
          <p style={{ ...bodyStyle, marginBottom: 20 }}>
            Find someone for a voice or video conversation. Matches depend on availability.
          </p>
          <button
            onClick={() => navigate('/call-connect')}
            style={{
              ...ctaBtn,
              background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
              color: '#fff',
              boxShadow: '0 6px 22px rgba(99,102,241,0.45)',
            }}
          >
            Start a Call →
          </button>
        </div>
      </div>

      {/* Secondary top-up mini-card */}
      <div
        style={{
          ...cardBase,
          background: 'linear-gradient(135deg, #111827, #0a0f1a)',
          border: '1px solid rgba(255,255,255,0.07)',
          padding: '14px 16px',
        }}
      >
        <p style={labelStyle}>Running low?</p>
        <p
          style={{
            margin: '6px 0 12px',
            fontSize: 12,
            color: 'rgba(255,255,255,0.55)',
            fontFamily: FONT,
            lineHeight: 1.4,
          }}
        >
          Top up your coins to keep the conversation going.
        </p>
        <button
          onClick={() => navigate('/buy-coins')}
          style={{
            width: '100%',
            padding: '9px 0',
            borderRadius: 10,
            border: '1px solid rgba(251,191,36,0.3)',
            background: 'rgba(251,191,36,0.08)',
            color: '#fbbf24',
            cursor: 'pointer',
            fontFamily: FONT,
            fontSize: 12,
            fontWeight: 800,
            letterSpacing: '0.02em',
          }}
        >
          Buy Coins
        </button>
      </div>
    </aside>
  );
}

/* Shared style tokens */
const wrapStyle = {
  position: 'fixed',
  top: 72, // matches desktop TopNavOffset
  right: 0,
  width: 220,
  bottom: 0,
  overflowY: 'auto',
  padding: '16px 14px 24px',
  boxSizing: 'border-box',
  zIndex: 50,
  scrollbarWidth: 'none',
};

const cardBase = {
  borderRadius: 18,
  padding: '20px 18px',
  boxSizing: 'border-box',
};

const labelStyle = {
  margin: '0 0 6px',
  fontSize: 9,
  fontWeight: 800,
  letterSpacing: '0.12em',
  textTransform: 'uppercase',
  color: 'rgba(255,255,255,0.40)',
  fontFamily: FONT,
};

const hdgStyle = {
  margin: '0 0 10px',
  fontSize: 34,
  fontWeight: 900,
  lineHeight: 1.08,
  letterSpacing: '-0.03em',
  fontFamily: FONT_HDG,
};

const bodyStyle = {
  margin: 0,
  fontSize: 11.5,
  color: 'rgba(255,255,255,0.50)',
  fontFamily: FONT,
  lineHeight: 1.55,
};

const ctaBtn = {
  display: 'block',
  width: '100%',
  padding: '11px 0',
  borderRadius: 12,
  border: 'none',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: 800,
  fontFamily: FONT,
  letterSpacing: '0.01em',
  transition: 'opacity 0.15s, transform 0.15s',
};
