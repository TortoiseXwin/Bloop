import React, { useState, useEffect, useRef } from "react";
import LanguageSwitcher from '../shared/LanguageSwitcher';
import { TermsOfUse, PrivacyPolicy, CookiePolicy, Contact } from '../legal';
import { useTheme } from '../../context/ThemeContext';
import { authAPI } from '../../api';
import { setStoredUser } from '../../utils/user';
import COUNTRIES, { detectCountry } from '../../utils/countries';
import { searchCities } from '../../utils/cities';
import BloopLogo from '../shared/BloopLogo';

// -----------------------------------------------------------------------------
// WelcomeAnimations
// -----------------------------------------------------------------------------

export const SUBTEXT_LINES = [
  { text: 'Find a voice you like. Connect in seconds.' },
  { text: 'Apna wala voice dhundo, abhi connect karo.', font: "'Noto Sans Devanagari', sans-serif" },
  { text: 'Meeku nachina voice ni choose cheskoni ventane connect avvandi.', font: "'Noto Sans Telugu', sans-serif" },
];

export const API_BASE = (import.meta.env.VITE_API_URL || '') + '/api';

export function LiveCount() {
  const [count, setCount] = useState(null);

  useEffect(() => {
    fetch(`${API_BASE}/profile/stats`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(d => setCount(d?.activeNow ?? 0))
      .catch(() => setCount(0));
  }, []);

  if (!count || count <= 100) return null;

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 7,
      background: 'rgba(74,222,128,0.08)',
      border: '1px solid rgba(74,222,128,0.18)',
      borderRadius: 999, padding: '6px 12px',
    }}>
      <span style={{
        width: 6, height: 6, borderRadius: '50%', background: '#4ade80',
        flexShrink: 0, animation: 'bloopDot 2s ease-in-out infinite',
      }} />
      <span style={{ fontSize: 12, fontWeight: 600, color: '#4ade80', fontVariantNumeric: 'tabular-nums', letterSpacing: '0.02em' }}>
        {count.toLocaleString('en-IN')}
      </span>
      <span style={{ fontSize: 11, color: 'rgba(74,222,128,0.6)', letterSpacing: '0.04em' }}>online</span>
    </div>
  );
}

export function RotatingSubtext({ color }) {
  const [idx, setIdx] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const t = setInterval(() => {
      setVisible(false);
      setTimeout(() => {
        setIdx(i => (i + 1) % SUBTEXT_LINES.length);
        setVisible(true);
      }, 380);
    }, 2800);
    return () => clearInterval(t);
  }, []);

  const line = SUBTEXT_LINES[idx];

  return (
    <div style={{ height: 52, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
      <p style={{
        fontSize: 15, color: color, textAlign: 'center',
        margin: 0, lineHeight: 1.6,
        fontFamily: line.font || 'inherit',
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(-5px)',
        transition: 'opacity 0.35s ease, transform 0.35s ease',
        maxWidth: 320,
      }}>
        {line.text}
      </p>
    </div>
  );
}

export function GlobalStyles() {
  return (
    <style id="bloop-welcome-styles">{`
      @keyframes bloopRise {
        from { opacity: 0; transform: translateY(28px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @keyframes bloopRiseDelay {
        from { opacity: 0; transform: translateY(20px); }
        to { opacity: 1; transform: translateY(0); }
      }
      @keyframes bloopDot {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.25; }
      }
      @keyframes bloopFloat {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(-8px); }
      }
      @keyframes bloopFloatAlt {
        0%, 100% { transform: translateY(0px); }
        50% { transform: translateY(6px); }
      }
      @keyframes bloopOrbTop {
        0%, 100% { opacity: 0.6; transform: translate(-50%, -60%) scale(1); }
        50% { opacity: 1; transform: translate(-50%, -60%) scale(1.1); }
      }
      @keyframes bloopOrbBot {
        0%, 100% { opacity: 0.4; transform: translate(-50%, 18%) scale(1); }
        50% { opacity: 0.8; transform: translate(-50%, 18%) scale(1.08); }
      }
      @keyframes gradientShift {
        0% { background-position: 0% 50%; }
        50% { background-position: 100% 50%; }
        100% { background-position: 0% 50%; }
      }
      @keyframes waveBar {
        0%, 100% { transform: scaleY(0.4); }
        50% { transform: scaleY(1); }
      }
      @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
      }
      @keyframes modalIn {
        from { opacity: 0; transform: translateY(16px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes overlayIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes bloopLogoRing {
        0% { transform: scale(0.85); opacity: 0.6; }
        50% { transform: scale(1.25); opacity: 0; }
        100% { transform: scale(0.85); opacity: 0; }
      }
      @keyframes shimmer {
        0% { left: -80%; }
        100% { left: 120%; }
      }
      @keyframes bloopGrain {
        0%, 100% { transform: translate(0, 0); }
        10% { transform: translate(-1px, 1px); }
        20% { transform: translate(1px, -1px); }
        30% { transform: translate(-1px, 0px); }
        40% { transform: translate(1px, 1px); }
        50% { transform: translate(0px, -1px); }
        60% { transform: translate(-1px, 1px); }
        70% { transform: translate(1px, 0px); }
        80% { transform: translate(-1px, -1px); }
        90% { transform: translate(0px, 1px); }
      }
      .bloop-signin-btn { overflow: hidden; }
      .bloop-signin-btn::after {
        content: '';
        position: absolute;
        top: 0; left: -80%;
        width: 60%; height: 100%;
        background: linear-gradient(120deg, transparent 0%, rgba(255,255,255,0.22) 50%, transparent 100%);
        transform: skewX(-20deg);
        animation: shimmer 3.5s ease-in-out 1.5s infinite;
        pointer-events: none;
      }
      .bloop-signin-btn { -webkit-tap-highlight-color: transparent; }
      .bloop-signin-btn:hover {
        transform: translateY(-1px); filter: brightness(1.06);
        box-shadow: inset 0 1px 0 rgba(255,255,255,0.32), inset 0 -2px 0 rgba(0,0,0,0.12), 0 2px 4px rgba(30,27,75,0.25), 0 18px 34px 10px rgba(99,102,241,0.8) !important;
      }
      .bloop-signin-btn:active { transform: translateY(0) scale(0.985) !important; filter: brightness(0.97); }
      .bloop-signin-btn:focus-visible { outline: 3px solid rgba(129,140,248,0.6); outline-offset: 3px; }
      .bloop-signin-arrow { transition: transform 0.18s ease; }
      .bloop-signin-btn:hover .bloop-signin-arrow { transform: translateX(3px); }
      @media (prefers-reduced-motion: reduce) {
        .bloop-signin-btn::after { animation: none; display: none; }
        .bloop-signin-btn:hover, .bloop-signin-btn:active { transform: none !important; }
        .bloop-signin-arrow { transition: none; }
        .bloop-signin-btn:hover .bloop-signin-arrow { transform: none; }
      }
      .bloop-guest-btn { position: relative; -webkit-tap-highlight-color: transparent; }
      .bloop-guest-btn:hover { background: var(--guest-hover-bg) !important; border-color: var(--guest-hover-bd) !important; }
      .bloop-guest-btn:active { transform: scale(0.985); }
      .bloop-guest-btn:focus-visible { outline: 3px solid rgba(129,140,248,0.6); outline-offset: 3px; }
      .bloop-guest-arrow { transition: transform 0.18s ease; }
      .bloop-guest-btn:hover .bloop-guest-arrow { transform: translateX(3px); }
      .bloop-cta-primary:hover { transform: translateY(-2px); box-shadow: 0 12px 40px rgba(99,102,241,0.5) !important; }
      .bloop-cta-primary:active { transform: translateY(0); }
      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after {
          animation-duration: 0.01ms !important;
          animation-iteration-count: 1 !important;
          transition-duration: 0.01ms !important;
        }
      }

      /* Desktop two-column layout */
      @media (min-width: 860px) {
        .bloop-page-outer {
          padding-inline: 0 !important;
        }
        .bloop-page-root {
          flex-direction: row !important;
          justify-content: center !important;
          align-items: center !important;
          gap: 72px;
          padding-inline: 64px;
          max-width: 1200px;
          margin: 0 auto;
          width: 100%;
          box-sizing: border-box;
        }
        .bloop-desktop-hero { display: flex !important; }
        .bloop-main-card { flex-shrink: 0; }
        .bloop-deco { display: block !important; }
        .bloop-trust-bar { display: flex !important; }
      }
      @media (max-width: 859px) {
        .bloop-desktop-hero { display: none !important; }
        .bloop-deco { display: none !important; }
        .bloop-trust-bar { display: none !important; }
        .bloop-mobile-deco { display: block !important; }
      }
      @media (min-width: 860px) {
        .bloop-mobile-deco { display: none !important; }
      }
      @keyframes bloopMorphA {
        0%, 100% { border-radius: 60% 40% 55% 45% / 50% 60% 40% 50%; transform: rotate(0deg) scale(1); }
        33% { border-radius: 50% 50% 40% 60% / 60% 40% 60% 40%; transform: rotate(6deg) scale(1.04); }
        66% { border-radius: 40% 60% 60% 40% / 45% 55% 45% 55%; transform: rotate(-4deg) scale(0.97); }
      }
      @keyframes bloopMorphB {
        0%, 100% { border-radius: 45% 55% 60% 40% / 55% 45% 55% 45%; transform: rotate(0deg) scale(1); }
        40% { border-radius: 60% 40% 45% 55% / 40% 60% 40% 60%; transform: rotate(-8deg) scale(1.05); }
        70% { border-radius: 55% 45% 50% 50% / 60% 40% 60% 40%; transform: rotate(5deg) scale(0.96); }
      }
      @keyframes bloopSparkle {
        0%, 100% { opacity: 0; transform: scale(0.5) rotate(0deg); }
        50% { opacity: 1; transform: scale(1) rotate(180deg); }
      }
      @keyframes bloopRingPulse {
        0% { transform: scale(0.85); opacity: 0.7; }
        50% { transform: scale(1.15); opacity: 0.2; }
        100% { transform: scale(0.85); opacity: 0.7; }
      }
    `}</style>
  );
}

// -----------------------------------------------------------------------------
// WelcomeHero
// -----------------------------------------------------------------------------

export function MicSVG() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <line x1="12" y1="19" x2="12" y2="23" />
      <line x1="8" y1="23" x2="16" y2="23" />
    </svg>
  );
}

export function BoltSVG() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

export function ShieldSVG() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

export function WaveformBars({ color = "#6366f1", count = 9 }) {
  const heights = [40, 65, 80, 55, 90, 60, 75, 45, 68];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 3, height: 28 }}>
      {heights.slice(0, count).map((h, i) => (
        <div key={i} style={{
          width: 3, borderRadius: 99,
          height: `${h}%`,
          background: color,
          opacity: 0.6 + (i % 3) * 0.13,
          animation: `waveBar ${1.2 + (i * 0.15)}s ease-in-out infinite`,
          animationDelay: `${i * 0.1}s`,
          transformOrigin: "center",
        }} />
      ))}
    </div>
  );
}

export function DesktopHero({ darkMode }) {
  const textPrimary = darkMode ? "#f1f5f9" : "#0f172a";
  const textMuted = darkMode ? "rgba(200,196,255,0.55)" : "rgba(60,50,120,0.5)";
  const iconBg = darkMode ? "rgba(99,102,241,0.15)" : "rgba(99,102,241,0.1)";

  const points = [
    {
      Icon: MicSVG,
      title: "Voice & video conversations",
      sub: "Have authentic conversations that feel real.",
    },
    {
      Icon: BoltSVG,
      title: "Find a match without swiping",
      sub: "Matches depend on preferences and availability.",
    },
    {
      Icon: ShieldSVG,
      title: "Tools to manage your interactions",
      sub: "End a call, block unwanted contact, or report a concern.",
    },
  ];

  return (
    <div
      className="bloop-desktop-hero"
      style={{
        flexDirection: "column",
        gap: 32,
        flex: 1,
        maxWidth: 480,
        animation: "bloopRise 0.8s cubic-bezier(0.16,1,0.3,1) both",
      }}
    >
      <h2 style={{
        margin: 0,
        fontWeight: 900,
        fontSize: "clamp(2.2rem, 3.2vw, 3.1rem)",
        lineHeight: 1.08,
        letterSpacing: "-0.04em",
        color: textPrimary,
      }}>
        Real conversations,{" "}
        <br />
        <span style={{
          background: "linear-gradient(135deg, #6366f1 0%, #818cf8 60%, #4f46e5 100%)",
          backgroundSize: "200% 200%",
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          WebkitTextFillColor: "transparent",
          animation: "gradientShift 10s ease infinite",
        }}>
          real people.
        </span>
      </h2>

      <p style={{ margin: 0, fontSize: 16, lineHeight: 1.7, color: textMuted, maxWidth: 400 }}>
        Find someone to talk to through voice, video, or chat. Choose your preferences and review the rate before connecting. Availability and waiting times vary.
      </p>

      <ul style={{ display: "flex", flexDirection: "column", gap: 18, listStyle: "none", margin: 0, padding: 0 }}>
        {points.map(({ Icon, title, sub }) => (
          <li key={title} style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
            <div style={{
              width: 42, height: 42, borderRadius: 13, flexShrink: 0,
              display: "flex", alignItems: "center", justifyContent: "center",
              background: iconBg, color: "#6366f1",
            }} aria-hidden="true">
              <Icon />
            </div>
            <div>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: textPrimary, lineHeight: 1.3, marginBottom: 3, margin: "0 0 3px" }}>
                {title}
              </h3>
              <p style={{ fontSize: 13, color: textMuted, lineHeight: 1.5, margin: 0 }}>
                {sub}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <div style={{
        display: "inline-flex", alignItems: "center", gap: 12,
        background: darkMode ? "rgba(255,255,255,0.06)" : "#fff",
        border: darkMode ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(99,102,241,0.12)",
        borderRadius: 999, padding: "10px 18px 10px 12px",
        boxShadow: darkMode ? "none" : "0 4px 20px rgba(99,102,241,0.1)",
        width: "fit-content",
        animation: "bloopRiseDelay 1s cubic-bezier(0.16,1,0.3,1) 0.2s both",
      }}>
        <div style={{
          width: 32, height: 32, borderRadius: "50%", flexShrink: 0,
          background: "linear-gradient(135deg, #6366f1, #818cf8)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="white">
            <polygon points="5 3 19 12 5 21 5 3" />
          </svg>
        </div>
        <WaveformBars color="#6366f1" count={9} />
      </div>

      <div style={{
        display: "flex", alignItems: "center", gap: 10,
        animation: "bloopRiseDelay 1s cubic-bezier(0.16,1,0.3,1) 0.35s both",
      }}>
        <div style={{ display: "flex", gap: 2 }}>
          {[1, 2, 3, 4, 5].map(i => (
            <svg key={i} width="14" height="14" viewBox="0 0 24 24" fill="#fbbf24" stroke="none">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
          ))}
        </div>
        <span style={{ fontSize: 13, fontWeight: 600, color: textMuted }}>
          <span style={{ color: textPrimary, fontWeight: 800 }}>4.8</span> Loved by thousands
        </span>
      </div>
    </div>
  );
}

export function DesktopDecorations({ darkMode }) {
  const cardBg = darkMode ? "rgba(30,28,55,0.85)" : "#fff";
  const cardBdr = darkMode ? "rgba(255,255,255,0.08)" : "rgba(99,102,241,0.1)";
  const shadow = darkMode ? "0 8px 32px rgba(0,0,0,0.4)" : "0 8px 32px rgba(99,102,241,0.12)";

  const DotTyping = () => (
    <div style={{ display: "flex", gap: 4, alignItems: "center", padding: "12px 16px" }}>
      {[0, 1, 2].map(i => (
        <div key={i} style={{
          width: 8, height: 8, borderRadius: "50%",
          background: "#818cf8",
          animation: "bloopDot 1.2s ease-in-out infinite",
          animationDelay: `${i * 0.2}s`,
        }} />
      ))}
    </div>
  );

  const AvatarCircle = ({ gradient, size = 52 }) => (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: gradient,
      display: "flex", alignItems: "center", justifyContent: "center",
      boxShadow: shadow,
    }}>
      <svg width={size * 0.45} height={size * 0.45} viewBox="0 0 24 24" fill="rgba(255,255,255,0.9)">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
        <circle cx="12" cy="7" r="4" />
      </svg>
    </div>
  );

  const bubble = {
    position: "absolute", background: cardBg,
    border: `1px solid ${cardBdr}`, borderRadius: 16,
    boxShadow: shadow, backdropFilter: "blur(12px)",
    WebkitBackdropFilter: "blur(12px)", pointerEvents: "none",
  };

  return (
    <div className="bloop-deco" style={{ display: "none", position: "absolute", inset: 0, pointerEvents: "none", zIndex: 0 }}>
      <div style={{ ...bubble, top: "14%", left: "5%", animation: "bloopFloat 5s ease-in-out infinite" }}>
        <DotTyping />
      </div>
      <div style={{
        position: "absolute", top: "42%", left: "3%",
        animation: "bloopFloatAlt 6s ease-in-out infinite",
        pointerEvents: "none",
      }}>
        <AvatarCircle gradient="linear-gradient(135deg, #6366f1, #818cf8)" size={54} />
      </div>
      <div style={{
        ...bubble, top: "12%", right: "4%",
        padding: "12px 16px",
        animation: "bloopFloatAlt 4.5s ease-in-out infinite",
      }}>
        <WaveformBars color="#6366f1" count={7} />
      </div>
      <div style={{
        position: "absolute", top: "48%", right: "3%",
        animation: "bloopFloat 7s ease-in-out infinite 0.5s",
        pointerEvents: "none",
      }}>
        <AvatarCircle gradient="linear-gradient(135deg, #818cf8, #f472b6)" size={48} />
      </div>
      <div style={{ ...bubble, bottom: "18%", right: "5%", animation: "bloopFloat 5.5s ease-in-out infinite 1s" }}>
        <DotTyping />
      </div>
    </div>
  );
}

export function MobileDecorations({ darkMode }) {
  const blobA = darkMode ? "rgba(99,102,241,0.22)" : "rgba(129,140,248,0.28)";
  const blobB = darkMode ? "rgba(79,70,229,0.18)" : "rgba(196,132,252,0.22)";
  const blobC = darkMode ? "rgba(129,140,248,0.14)" : "rgba(129,140,248,0.18)";
  const dot = darkMode ? "rgba(129,140,248,0.55)" : "rgba(99,102,241,0.45)";
  const ring = darkMode ? "rgba(129,140,248,0.18)" : "rgba(99,102,241,0.15)";

  const Sparkle = ({ size, style }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={dot} style={style}>
      <path d="M12 2 L13.5 10.5 L22 12 L13.5 13.5 L12 22 L10.5 13.5 L2 12 L10.5 10.5 Z" />
    </svg>
  );

  const base = { position: "absolute", pointerEvents: "none" };

  return (
    <div className="bloop-mobile-deco" style={{ ...base, inset: 0, overflow: "hidden", zIndex: 0 }}>
      <div style={{
        ...base,
        top: "-80px", right: "-80px",
        width: 260, height: 260,
        background: `radial-gradient(ellipse at 40% 40%, ${blobA} 0%, transparent 70%)`,
        animation: "bloopMorphA 12s ease-in-out infinite",
        filter: "blur(1px)",
      }} />
      <div style={{
        ...base,
        bottom: "-60px", left: "-70px",
        width: 240, height: 240,
        background: `radial-gradient(ellipse at 60% 60%, ${blobB} 0%, transparent 70%)`,
        animation: "bloopMorphB 14s ease-in-out infinite 2s",
        filter: "blur(1px)",
      }} />
      <div style={{
        ...base,
        top: "38%", left: "-50px",
        width: 160, height: 160,
        background: `radial-gradient(ellipse at 55% 45%, ${blobC} 0%, transparent 70%)`,
        animation: "bloopMorphA 16s ease-in-out infinite 5s",
        filter: "blur(2px)",
      }} />
      <div style={{
        ...base,
        top: 60, left: 24,
        width: 72, height: 72,
        borderRadius: "50%",
        border: `1.5px solid ${ring}`,
        animation: "bloopRingPulse 4s ease-in-out infinite",
      }} />
      <div style={{
        ...base,
        top: 78, left: 42,
        width: 36, height: 36,
        borderRadius: "50%",
        border: `1.5px solid ${ring}`,
        animation: "bloopRingPulse 4s ease-in-out infinite 0.6s",
      }} />
      <div style={{
        ...base,
        bottom: 72, right: 20,
        width: 56, height: 56,
        borderRadius: "50%",
        border: `1.5px solid ${ring}`,
        animation: "bloopRingPulse 5s ease-in-out infinite 1s",
      }} />
      <Sparkle size={14} style={{ ...base, top: 110, left: 36, animation: "bloopSparkle 3s ease-in-out infinite 0.2s" }} />
      <Sparkle size={10} style={{ ...base, top: 180, right: 28, animation: "bloopSparkle 4s ease-in-out infinite 1.1s" }} />
      <Sparkle size={12} style={{ ...base, bottom: 150, left: 44, animation: "bloopSparkle 3.5s ease-in-out infinite 0.7s" }} />
      <Sparkle size={8} style={{ ...base, bottom: 90, right: 50, animation: "bloopSparkle 5s ease-in-out infinite 2s" }} />
      {[
        { top: 44, right: 38, size: 5, delay: "0s" },
        { top: 62, right: 22, size: 4, delay: "0.4s" },
        { top: 38, right: 64, size: 3, delay: "0.8s" },
        { top: 80, right: 46, size: 4, delay: "1.2s" },
      ].map((d, i) => (
        <div key={i} style={{
          ...base,
          top: d.top, right: d.right,
          width: d.size, height: d.size,
          borderRadius: "50%",
          background: dot,
          animation: `bloopFloat 4s ease-in-out infinite ${d.delay}`,
        }} />
      ))}
      {[
        { bottom: 110, left: 30, size: 5, delay: "0.3s" },
        { bottom: 92, left: 52, size: 3, delay: "0.9s" },
        { bottom: 130, left: 56, size: 4, delay: "1.5s" },
      ].map((d, i) => (
        <div key={i} style={{
          ...base,
          bottom: d.bottom, left: d.left,
          width: d.size, height: d.size,
          borderRadius: "50%",
          background: dot,
          animation: `bloopFloatAlt 5s ease-in-out infinite ${d.delay}`,
        }} />
      ))}
      <div style={{
        ...base,
        bottom: 0, left: 0, right: 0,
        gap: 4, height: 40, paddingBottom: 8, opacity: 0.35,
        display: "flex", alignItems: "flex-end", justifyContent: "center",
      }}>
        {[30, 55, 80, 60, 100, 70, 90, 50, 75, 45, 85, 55, 65].map((h, i) => (
          <div key={i} style={{
            width: 3, borderRadius: 99,
            height: `${h}%`,
            background: darkMode ? "#818cf8" : "#6366f1",
            animation: `waveBar ${1.4 + (i * 0.12)}s ease-in-out infinite`,
            animationDelay: `${i * 0.09}s`,
            transformOrigin: "bottom",
            flexShrink: 0,
          }} />
        ))}
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// GuestModal
// -----------------------------------------------------------------------------

function GuestModal({
  darkMode,
  onClose,
  guestData, setGuestData,
  guestLoading,
  guestError,
  guestCountrySearch, setGuestCountrySearch,
  showGuestCountryDropdown, setShowGuestCountryDropdown,
  guestCitySearch, setGuestCitySearch,
  showGuestCityDropdown, setShowGuestCityDropdown,
  filteredGuestCountries,
  filteredGuestCities,
  handleGuestSubmit,
  onSignIn,
}) {
  const bg = darkMode ? "#13131f" : "#ffffff";
  const surface = darkMode ? "#1e1e30" : "#f8f9fc";
  const border = darkMode ? "rgba(255,255,255,0.1)" : "#e5e7eb";
  const labelClr = darkMode ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.45)";
  const textClr = darkMode ? "#f1f5f9" : "#0f172a";
  const inputBdr = darkMode ? "rgba(99,102,241,0.3)" : "#d1d5db";
  const inputFoc = "rgba(99,102,241,0.6)";

  const inputStyle = {
    background: surface, border: `1.5px solid ${inputBdr}`,
    width: "100%", padding: "10px 14px", borderRadius: 10, fontSize: 13,
    transition: "border-color 0.2s",
    color: textClr, outline: "none", boxSizing: "border-box",
    fontFamily: "inherit",
    colorScheme: darkMode ? "dark" : "light",
  };

  const labelStyle = {
    display: "block", fontSize: 11, fontWeight: 700, marginBottom: 5,
    color: labelClr, letterSpacing: "0.06em", textTransform: "uppercase",
  };

  const dropdownStyle = {
    position: "absolute", top: "calc(100% + 4px)",
    maxHeight: 160, overflowY: "auto",
    background: darkMode ? "#1e1e30" : "#fff",
    border: `1px solid ${border}`, borderRadius: 10,
    left: 0, right: 0, zIndex: 200,
    boxShadow: "0 8px 32px rgba(0,0,0,0.18)",
  };

  const dropdownItemStyle = (hovered) => ({
    color: textClr,
    padding: "9px 14px", fontSize: 13, cursor: "pointer",
    background: hovered
      ? darkMode ? "rgba(255,255,255,0.07)" : "#f0f2f5"
      : "transparent",
    transition: "background 0.12s",
  });

  const [hoveredCity, setHoveredCity] = useState(null);
  const [hoveredCountry, setHoveredCountry] = useState(null);
  const modalCardRef = useRef(null);

  useEffect(() => {
    const card = modalCardRef.current;
    if (!card) return;

    const focusableSelectors = [
      'a[href]', 'button:not([disabled])', 'input:not([disabled])',
      'select:not([disabled])', 'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');

    const focusableElements = Array.from(card.querySelectorAll(focusableSelectors));
    const firstInput = modalCardRef.current.querySelector('input');
    if (firstInput) firstInput.focus(); else focusableElements[0]?.focus();

    const handleKeyDown = (e) => {
      if (e.key !== 'Tab') return;
      const elements = Array.from(card.querySelectorAll(focusableSelectors));
      if (elements.length === 0) return;
      const first = elements[0];
      const last = elements[elements.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 500,
        background: "rgba(0,0,0,0.55)", backdropFilter: "blur(6px)",
        display: "flex", alignItems: "center", justifyContent: "center",
        padding: "16px",
        animation: "overlayIn 0.2s ease",
      }}
    >
      <div
        ref={modalCardRef}
        role="dialog"
        aria-modal="true"
        aria-label="Guest login"
        onClick={e => e.stopPropagation()}
        style={{
          width: "100%", maxWidth: 460,
          background: bg,
          borderRadius: 20,
          boxShadow: darkMode
            ? "0 24px 80px rgba(0,0,0,0.7), 0 0 0 1px rgba(255,255,255,0.07)"
            : "0 24px 80px rgba(0,0,0,0.18), 0 0 0 1px rgba(0,0,0,0.06)",
          animation: "modalIn 0.25s cubic-bezier(0.34,1.56,0.64,1)",
          overflow: "hidden",
        }}
      >
        {/* Modal header */}
        <div style={{
          padding: "20px 24px 16px",
          borderBottom: `1px solid ${border}`,
          display: "flex", alignItems: "center", justifyContent: "space-between",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{
              width: 40, height: 40, borderRadius: 12,
              background: "linear-gradient(135deg, #10b981, #059669)",
              display: "flex", alignItems: "center", justifyContent: "center",
              boxShadow: "0 4px 16px rgba(16,185,129,0.35)",
              flexShrink: 0,
            }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                <circle cx="12" cy="7" r="4" />
              </svg>
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: textClr, lineHeight: 1.2 }}>
                Start Chatting Free
              </div>
              <div style={{ fontSize: 12, color: labelClr, marginTop: 2 }}>
                No account needed · Instant access
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close"
            style={{
              background: darkMode ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
              border: "none", borderRadius: 8, padding: "7px",
              cursor: "pointer",
              color: darkMode ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.4)",
              display: "flex", alignItems: "center", transition: "background 0.2s",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Form body */}
        <div style={{ padding: "20px 24px 24px" }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            {/* Display name full width */}
            <div style={{ gridColumn: "1 / -1" }}>
              <label style={labelStyle}>
                Display Name{" "}
                <span style={{ color: "#94a3b8", fontSize: 10, fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>
                  (optional)
                </span>
              </label>
              {/* Generate a random guest name suggestion */}
              {(() => {
                function randomName() {
                  return 'guest_' + Math.random().toString(36).replace(/[^a-z]+/g, '').substr(0, 6);
                }
                const suggested = randomName();
                return (
                  <input
                    type="text"
                    placeholder={`Your Name? (e.g. ${suggested})`}
                    value={guestData.name}
                    onChange={e => setGuestData(p => ({ ...p, name: e.target.value }))}
                    style={inputStyle}
                    onFocus={e => { e.target.style.borderColor = inputFoc; }}
                    onBlur={e => { e.target.style.borderColor = inputBdr; }}
                  />
                );
              })()}
            </div>

            {/* Gender */}
            <div>
              <label style={labelStyle}>
                Gender <span style={{ color: "#ef4444" }}>*</span>
              </label>
              <select
                value={guestData.gender}
                onChange={e => setGuestData(p => ({ ...p, gender: e.target.value }))}
                style={{ ...inputStyle, cursor: "pointer" }}
                onFocus={e => { e.target.style.borderColor = inputFoc; }}
                onBlur={e => { e.target.style.borderColor = inputBdr; }}
              >
                <option value="">Select gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>

            {/* Age */}
            <div>
              <label style={labelStyle}>
                Age <span style={{ color: "#ef4444" }}>*</span>
              </label>
              <select
                value={guestData.age}
                onChange={e => setGuestData(p => ({ ...p, age: e.target.value }))}
                style={{ ...inputStyle, cursor: "pointer" }}
                onFocus={e => { e.target.style.borderColor = inputFoc; }}
                onBlur={e => { e.target.style.borderColor = inputBdr; }}
              >
                <option value="">Select age</option>
                {Array.from({ length: 53 }, (_, i) => 18 + i).map(a => (
                  <option key={a} value={String(a)}>{a}</option>
                ))}
              </select>
            </div>

            {/* Country */}
            <div style={{ position: "relative" }}>
              <label style={labelStyle}>
                Country <span style={{ color: "#ef4444" }}>*</span>
              </label>
              <input
                type="text"
                placeholder="Search country..."
                value={guestCountrySearch}
                onChange={e => {
                  setGuestCountrySearch(e.target.value);
                  setShowGuestCountryDropdown(true);
                  setGuestData(p => ({ ...p, country: "", city: "" }));
                  setGuestCitySearch("");
                }}
                onFocus={() => setShowGuestCountryDropdown(true)}
                onBlur={() => setTimeout(() => setShowGuestCountryDropdown(false), 200)}
                style={inputStyle}
              />
              {showGuestCountryDropdown && filteredGuestCountries.length > 0 && (
                <div style={dropdownStyle}>
                  {filteredGuestCountries.slice(0, 20).map(c => (
                    <div
                      key={c.name}
                      onMouseDown={() => {
                        setGuestData(p => ({ ...p, country: c.name, city: "" }));
                        setGuestCountrySearch(c.name);
                        setGuestCitySearch("");
                        setShowGuestCountryDropdown(false);
                      }}
                      onMouseEnter={() => setHoveredCountry(c.name)}
                      onMouseLeave={() => setHoveredCountry(null)}
                      style={dropdownItemStyle(hoveredCountry === c.name)}
                    >
                      {c.name}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* City */}
            <div style={{ position: "relative" }}>
              <label style={labelStyle}>
                City <span style={{ color: "#ef4444" }}>*</span>
              </label>
              <input
                type="text"
                placeholder={guestData.country ? "Search city..." : "Select country first"}
                value={guestCitySearch}
                onChange={e => {
                  setGuestCitySearch(e.target.value);
                  setShowGuestCityDropdown(true);
                  setGuestData(p => ({ ...p, city: e.target.value }));
                }}
                onFocus={() => { if (guestData.country) setShowGuestCityDropdown(true); }}
                onBlur={() => setTimeout(() => setShowGuestCityDropdown(false), 200)}
                disabled={!guestData.country}
                style={{ ...inputStyle, opacity: guestData.country ? 1 : 0.5, cursor: guestData.country ? "text" : "not-allowed" }}
              />
              {showGuestCityDropdown && filteredGuestCities.length > 0 && (
                <div style={dropdownStyle}>
                  {filteredGuestCities.slice(0, 20).map(city => (
                    <div
                      key={city}
                      onMouseDown={() => {
                        setGuestData(p => ({ ...p, city }));
                        setGuestCitySearch(city);
                        setShowGuestCityDropdown(false);
                      }}
                      onMouseEnter={() => setHoveredCity(city)}
                      onMouseLeave={() => setHoveredCity(null)}
                      style={dropdownItemStyle(hoveredCity === city)}
                    >
                      {city}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Error */}
          {guestError && (
            <div style={{
              marginTop: 12, padding: "10px 14px", borderRadius: 10,
              background: "rgba(239,68,68,0.1)", border: "1.5px solid rgba(239,68,68,0.25)",
              color: "#ef4444", fontSize: 13, fontWeight: 600,
              display: "flex", alignItems: "center", gap: 8,
            }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              {guestError}
            </div>
          )}

          {/* Submit */}
          <button
            className="bloop-cta-primary"
            onClick={handleGuestSubmit}
            disabled={guestLoading}
            style={{
              width: "100%", marginTop: 16, padding: "13px",
              borderRadius: 12, fontSize: 14, fontWeight: 700,
              background: "linear-gradient(135deg, #10b981, #059669)",
              color: "#fff", border: "none",
              cursor: guestLoading ? "not-allowed" : "pointer",
              opacity: guestLoading ? 0.7 : 1,
              boxShadow: "0 4px 20px rgba(16,185,129,0.35)",
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              transition: "transform 0.2s, box-shadow 0.2s",
            }}
          >
            {guestLoading ? (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                  style={{ animation: "spin 1s linear infinite" }}>
                  <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                </svg>
                Joining...
              </>
            ) : (
              <>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="13 17 18 12 13 7" /><polyline points="6 17 11 12 6 7" />
                </svg>
                Start Chatting — No Sign Up
              </>
            )}
          </button>

          <p style={{ margin: "12px 0 0", fontSize: 12, textAlign: "center", color: labelClr }}>
            Guest sessions are temporary.{" "}
            <button
              onClick={onSignIn}
              style={{
                background: 'none', border: 'none', padding: 0,
                color: '#10b981', cursor: 'pointer', fontSize: 'inherit',
                fontFamily: 'inherit', textDecoration: 'underline', fontWeight: 600,
              }}
            >
              Create a free account
            </button>{" "}
            to save your chats.
          </p>
        </div>
      </div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Main component
// -----------------------------------------------------------------------------

export default function Welcome({ onSelectCategory, onAuth, onSignIn }) {
  const { darkMode, toggleDarkMode } = useTheme();

  // Auth message (e.g. "session expired")
  const [authMsg, setAuthMsg] = useState("");
  useEffect(() => {
    const msg = sessionStorage.getItem("authMsg");
    if (msg) {
      setAuthMsg(msg);
      sessionStorage.removeItem("authMsg");
    }
  }, []);

  // Legal overlay
  const [legalPage, setLegalPage] = useState(null);

  // Guest modal
  const [guestOpen, setGuestOpen] = useState(false); // collapsed by default
  const [guestData, setGuestData] = useState({ name: "", gender: "", age: "", country: "", city: "" });
  const [guestLoading, setGuestLoading] = useState(false);
  const [guestError, setGuestError] = useState("");
  const [guestCountrySearch, setGuestCountrySearch] = useState("");
  const [showGuestCountryDropdown, setShowGuestCountryDropdown] = useState(false);
  const [guestCitySearch, setGuestCitySearch] = useState("");
  const [showGuestCityDropdown, setShowGuestCityDropdown] = useState(false);

  // Pending category set when a feature card is clicked before auth
  const [pendingCategory, setPendingCategory] = useState(null);

  // Auto-detect country
  useEffect(() => {
    detectCountry().then(country => {
      if (country) {
        setGuestData(p => ({ ...p, country }));
        setGuestCountrySearch(country);
      }
    });
  }, []);

  const filteredGuestCountries = COUNTRIES.filter(c =>
    c.name.toLowerCase().includes(guestCountrySearch.toLowerCase())
  );
  const filteredGuestCities = searchCities(guestData.country, guestCitySearch);

  const handleGuestSubmit = async () => {
    const { name, gender, age, country, city } = guestData;
    if (!gender || !age || !country || !city) {
      setGuestError("Please fill in all required fields");
      return;
    }
    if (parseInt(age) < 18) {
      setGuestError("You must be 18 or older to use Bloop.");
      return;
    }
    if (parseInt(age) > 100) {
      setGuestError("Please enter a valid age.");
      return;
    }
    setGuestLoading(true);
    setGuestError("");
    // Generate a random guest name if blank
    function randomGuestName() {
      return 'guest_' + Math.random().toString(36).replace(/[^a-z]+/g, '').substr(0, 6);
    }
    const finalName = name.trim() || randomGuestName();
    try {
      const response = await authAPI.guest({
        name: finalName,
        gender, age: parseInt(age), country, city,
      });
      localStorage.setItem("token", response.data.token);
      setStoredUser(response.data.user);
      localStorage.setItem("loginTime", Date.now().toString());
      onAuth && onAuth(response.data.user, pendingCategory || "discovery");
    } catch (err) {
      setGuestError(err.response?.data?.error || "Could not start guest session");
    } finally {
      setGuestLoading(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Derived colours
  // ---------------------------------------------------------------------------
  const pageBg = darkMode
    ? "radial-gradient(ellipse at 20% 10%, rgba(99,102,241,0.12) 0%, transparent 50%), radial-gradient(ellipse at 80% 90%, rgba(79,70,229,0.1) 0%, transparent 50%), #09090f"
    : "linear-gradient(135deg, #f2f0ff 0%, #ece8ff 40%, #f5f0ff 70%, #eee8ff 100%)";
  const textPrimary = darkMode ? "#f1f5f9" : "#0f172a";
  const textMuted = darkMode ? "rgba(200,196,255,0.55)" : "rgba(60,50,120,0.5)";

  // ---------------------------------------------------------------------------
  // Legal overlays — render early, outside main layout
  // ---------------------------------------------------------------------------
  if (legalPage === "terms") return <TermsOfUse darkMode={darkMode} onBack={() => setLegalPage(null)} />;
  if (legalPage === "privacy") return <PrivacyPolicy darkMode={darkMode} onBack={() => setLegalPage(null)} />;
  if (legalPage === "cookies") return <CookiePolicy darkMode={darkMode} onBack={() => setLegalPage(null)} />;
  if (legalPage === "contact") return <Contact darkMode={darkMode} onBack={() => setLegalPage(null)} />;

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div style={{
      minHeight: "100vh",
      background: pageBg,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      position: "relative",
      overflow: "hidden",
      paddingInline: 24,
      paddingBlock: 80,
      transition: "background 0.4s ease",
    }} className="bloop-page-outer">
      <GlobalStyles />
      <DesktopDecorations darkMode={darkMode} />
      <MobileDecorations darkMode={darkMode} />

      {/* Auth message */}
      {authMsg && (
        <div style={{
          position: "fixed", inset: 0, zIndex: 999,
          display: "flex", alignItems: "center", justifyContent: "center",
          background: "rgba(0,0,0,0.45)", backdropFilter: "blur(4px)",
        }} onClick={() => setAuthMsg("")}>
          <div style={{
            background: darkMode ? "#1e1e2e" : "#fff",
            borderRadius: 20,
            padding: "36px 40px 28px",
            maxWidth: 380,
            width: "90%",
            boxShadow: "0 24px 64px rgba(0,0,0,0.3)",
            textAlign: "center",
            position: "relative",
          }} onClick={e => e.stopPropagation()}>
            {/* Icon */}
            <div style={{
              width: 56, height: 56, borderRadius: "50%",
              background: "linear-gradient(135deg, #FCA5A5, #FDE68A)",
              display: "flex", alignItems: "center", justifyContent: "center",
              margin: "0 auto 20px",
              fontSize: 26,
            }}></div>

            {/* Title */}
            <div style={{
              fontSize: 18, fontWeight: 700,
              color: darkMode ? "#f1f1f1" : "#111",
              marginBottom: 10,
            }}>Session Expired</div>

            {/* Message */}
            <div style={{
              fontSize: 14, color: darkMode ? "#aaa" : "#666",
              marginBottom: 28, lineHeight: 1.5,
            }}>{authMsg}</div>

            {/* Button */}
            <button onClick={() => setAuthMsg("")} style={{
              background: "linear-gradient(135deg, #FCA5A5, #FDE68A)",
              color: "#7f1d1d", fontWeight: 700,
              border: "none", borderRadius: 12,
              fontSize: 14,
              padding: "12px 32px", cursor: "pointer", width: "100%",
            }}>Sign In Again</button>

            {/* Close */}
            <button onClick={() => setAuthMsg("")} style={{
              position: "absolute", top: 14, right: 16,
              background: "none", border: "none", cursor: "pointer",
              fontSize: 28, color: darkMode ? "#888" : "#999", lineHeight: 1,
            }}>×</button>
          </div>
        </div>
      )}

      {/* Header wordmark — lives in page-outer so it spans full viewport */}
      <header style={{
        position: "absolute", top: 0, left: 0, right: 0,
        padding: "24px 28px",
        display: "flex", justifyContent: "space-between", alignItems: "center",
        zIndex: 10,
      }}>
        <BloopLogo size={28} darkMode={darkMode} withText />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <LanguageSwitcher />
          <button
            onClick={toggleDarkMode}
            aria-label="Toggle dark mode"
            style={{
              background: darkMode ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.05)",
              border: "none", borderRadius: 8, padding: "8px",
              cursor: "pointer", display: "flex", alignItems: "center",
              color: darkMode ? "rgba(255,255,255,0.65)" : "rgba(0,0,0,0.5)",
              transition: "background 0.2s",
            }}
          >
            {darkMode
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
                </svg>
            }
          </button>
          <LiveCount />
        </div>
      </header>

      {/* Inner centering wrapper — becomes flex-row on desktop */}
      <div className="bloop-page-root" style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        width: "100%",
        position: "relative",
        zIndex: 1,
      }}>
        {/* Ambient orbs — dark mode only */}
        {darkMode && <>
          <div style={{
            position: "absolute", width: 800, height: 800, borderRadius: "50%", pointerEvents: "none",
            background: "radial-gradient(ellipse at center, rgba(99,102,241,0.18) 0%, transparent 65%)",
            top: "50%", left: "50%",
            animation: "bloopOrbTop 8s ease-in-out infinite",
          }} />
          <div style={{
            position: "absolute", width: 500, height: 500, borderRadius: "50%", pointerEvents: "none",
            background: "radial-gradient(ellipse at center, rgba(79,70,229,0.14) 0%, transparent 65%)",
            top: "50%", left: "50%",
            animation: "bloopOrbBot 10s ease-in-out infinite",
          }} />
        </>}

        {/* Desktop left column */}
        <DesktopHero darkMode={darkMode} />

        {/* Hidden-from-layout but crawlable keyword block */}
        {/* Rendered in DOM so Googlebot indexes it; visually zero-size outside desktop hero */}
        <div aria-hidden="true" style={{
          position: "absolute", width: 1, height: 1, padding: 0, margin: -1,
          overflow: "hidden", clipPath: "inset(50%)",
          whiteSpace: "nowrap", border: 0, pointerEvents: "none",
        }}>
          <h2>Free voice and video calls with real people in India</h2>
          <p>Talk to strangers online safely. Random voice chat, video call, or text chat matched by vibe in seconds. No credit card required. Available in Hindi, Telugu, and English.</p>
          <ul>
            <li>Random video chat India — meet someone new</li>
            <li>Free voice call app — pay only when you connect</li>
            <li>Vibe-based matching — happy, bored, low, or fun</li>
            <li>Verified profiles — safe stranger chat</li>
            <li>Guest access — no sign-up needed</li>
          </ul>
        </div>

        {/* Stage (centered content) */}
        <main className="bloop-main-card" aria-label="Get started with Bloop" style={{
          position: "relative", zIndex: 1, overflow: "hidden",
          display: "flex", flexDirection: "column", alignItems: "center",
          textAlign: "center", maxWidth: 400, width: "100%",
          background: darkMode ? "rgba(18,16,38,0.92)" : "#fff",
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
          border: darkMode ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(99,102,241,0.1)",
          borderRadius: 28,
          padding: "40px 32px 32px",
          boxShadow: darkMode
            ? "0 24px 80px rgba(0,0,0,0.5), 0 0 0 1px rgba(99,102,241,0.1)"
            : "0 20px 70px rgba(99,102,241,0.18), 0 0 0 1px rgba(99,102,241,0.08)",
          animation: "bloopRise 0.9s cubic-bezier(0.16,1,0.3,1) both",
        }}>
          {/* Top glow accent line */}
          <div style={{
            position: "absolute", top: 0, left: 0, right: 0, height: 1,
            background: "linear-gradient(90deg, transparent 0%, #6366f1 25%, #818cf8 60%, #818cf8 80%, transparent 100%)",
            opacity: darkMode ? 0.7 : 0.5,
            pointerEvents: "none",
          }} />

          {/* Subtle top-left inner glow */}
          <div style={{
            position: "absolute", top: -60, left: 60, width: 180, height: 180,
            borderRadius: "50%",
            background: "radial-gradient(ellipse at center, rgba(99,102,241,0.12) 0%, transparent 70%)",
            pointerEvents: "none",
          }} />

          {/* Bloop logo icon with pulsing rings */}
          <div style={{ position: "relative", width: 52, height: 52, marginBottom: 20, flexShrink: 0 }}>
            {/* Pulse rings */}
            {[1, 2].map(i => (
              <div key={i} style={{
                position: "absolute", inset: 0, borderRadius: "50%",
                border: "1.5px solid rgba(99,102,241,0.4)",
                animation: `bloopLogoRing ${2 + i * 0.8}s ease-out ${i * 0.6}s infinite`,
                pointerEvents: "none",
              }} />
            ))}
            <div style={{
              width: 52, height: 52, borderRadius: "50%",
              background: darkMode
                ? "linear-gradient(135deg, rgba(99,102,241,0.22), rgba(79,70,229,0.18))"
                : "linear-gradient(135deg, rgba(99,102,241,0.12), rgba(129,140,248,0.1))",
              border: darkMode ? "1px solid rgba(99,102,241,0.3)" : "1px solid rgba(99,102,241,0.2)",
              display: "flex", alignItems: "center", justifyContent: "center",
              boxShadow: "0 0 24px rgba(99,102,241,0.2)",
            }}>
              <BloopLogo size={26} darkMode={darkMode} />
            </div>
          </div>

          {/* Headline */}
          <h1 style={{
            fontWeight: 900,
            fontSize: "clamp(2.2rem, 7vw, 3.2rem)",
            lineHeight: 1.05,
            letterSpacing: "-0.04em",
            color: textPrimary,
            margin: "0 0 4px",
          }}>
            Start{" "}
            <br />
            <span style={{
              background: "linear-gradient(135deg, #6366f1 0%, #818cf8 60%, #4f46e5 100%)",
              backgroundSize: "200% 200%",
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              WebkitTextFillColor: "transparent",
              animation: "gradientShift 10s ease infinite",
              display: "inline-block",
            }}>
              talking.
            </span>
          </h1>

          {/* Rotating subtext — fixed height prevents layout shift */}
          <RotatingSubtext color={textMuted} />

          {/* Social proof strip */}
          <div style={{
            display: "flex", alignItems: "center", gap: 10, marginBottom: 24,
            background: darkMode ? "rgba(99,102,241,0.06)" : "rgba(99,102,241,0.05)",
            border: darkMode ? "1px solid rgba(99,102,241,0.12)" : "1px solid rgba(99,102,241,0.1)",
            borderRadius: 999, padding: "7px 14px 7px 8px",
          }}>
            {/* Avatar stack */}
            <div style={{ display: "flex" }}>
              {[
                "linear-gradient(135deg, #6366f1, #818cf8)",
                "linear-gradient(135deg, #f472b6, #818cf8)",
                "linear-gradient(135deg, #34d399, #059669)",
                "linear-gradient(135deg, #fbbf24, #f97316)",
              ].map((g, i) => (
                <div key={i} style={{
                  width: 22, height: 22, borderRadius: "50%",
                  background: g,
                  border: `2px solid ${darkMode ? "#09090f" : "#fff"}`,
                  marginLeft: i === 0 ? 0 : -7, flexShrink: 0,
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  <svg width={10} height={10} viewBox="0 0 24 24" fill="rgba(255,255,255,0.85)">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
                  </svg>
                </div>
              ))}
            </div>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: darkMode ? "rgba(200,196,255,0.7)" : "rgba(60,50,120,0.6)", letterSpacing: "0.01em" }}>
              Find your next conversation
            </span>
          </div>

          {/* SEO: visually-hidden description for bots — proper sr-only pattern */}
          <p style={{ position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap', border: 0 }}>
            Bloop offers voice, video, and chat conversations. Matching depends on preferences and availability. Joining is free; paid features use coins at the displayed rates.
            Guest access is available, and verification badges do not guarantee identity or safety.
          </p>

          {/* Sign in button */}
          <button
            className="bloop-signin-btn"
            onClick={onSignIn}
            style={{
              width: "100%",
              minHeight: 54,
              padding: "0 20px",
              position: "relative",
              background: "linear-gradient(135deg, #7173f6 0%, #4f46e5 52%, #6d28d9 100%)",
              color: "#fff",
              border: "none", borderRadius: 14,
              fontSize: "1rem", fontWeight: 700,
              cursor: "pointer", letterSpacing: "0.015em",
              textShadow: "0 1px 1px rgba(30,27,75,0.35)",
              transition: "transform 0.18s ease, box-shadow 0.18s ease, filter 0.18s ease",
              boxShadow: "inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -2px 0 rgba(0,0,0,0.12), 0 2px 4px rgba(30,27,75,0.22), 0 12px 28px -10px rgba(99,102,241,0.7)",
              marginBottom: 12,
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
            }}
          >
            Sign in
            <svg className="bloop-signin-arrow" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>

          {/* Or divider */}
          <div style={{ display: "flex", alignItems: "center", gap: 10, width: "60%", marginBottom: 12 }}>
            <div style={{ flex: 1, height: 1, background: darkMode ? "rgba(255,255,255,0.06)" : "rgba(99,102,241,0.10)" }} />
            <span style={{ fontSize: 11, fontWeight: 500, color: textMuted, opacity: 0.8, flexShrink: 0 }}>or</span>
            <div style={{ flex: 1, height: 1, background: darkMode ? "rgba(255,255,255,0.06)" : "rgba(99,102,241,0.10)" }} />
          </div>

          {/* Continue as guest button */}
          <button
            className="bloop-guest-btn"
            onClick={() => setGuestOpen(true)}
            style={{
              width: "100%",
              minHeight: 54,
              padding: "0 20px",
              boxSizing: "border-box",
              background: darkMode ? "rgba(255,255,255,0.03)" : "#ffffff",
              color: darkMode ? "#c7d2fe" : "#4338ca",
              border: `1px solid ${darkMode ? "rgba(129,140,248,0.28)" : "rgba(99,102,241,0.28)"}`,
              borderRadius: 14,
              fontSize: "1rem", fontWeight: 700,
              cursor: "pointer", letterSpacing: "0.015em",
              transition: "background 0.18s ease, border-color 0.18s ease, transform 0.18s ease",
              marginBottom: 16,
              display: "flex", alignItems: "center", justifyContent: "center", gap: 8,
              "--guest-hover-bg": darkMode ? "rgba(129,140,248,0.08)" : "rgba(99,102,241,0.05)",
              "--guest-hover-bd": darkMode ? "rgba(129,140,248,0.5)" : "rgba(99,102,241,0.5)",
            }}
          >
            Continue as guest
            <svg className="bloop-guest-arrow" aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>

          {/* Privacy note */}
          <div style={{
            display: "flex", alignItems: "center", gap: 6,
            background: darkMode ? "rgba(16,185,129,0.06)" : "rgba(16,185,129,0.05)",
            border: darkMode ? "1px solid rgba(16,185,129,0.12)" : "1px solid rgba(16,185,129,0.15)",
            borderRadius: 999, padding: "5px 12px",
          }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <polyline points="9 12 11 14 15 10" />
            </svg>
            <p style={{ margin: 0, fontSize: 11.5, color: darkMode ? "rgba(52,211,153,0.75)" : "rgba(5,150,105,0.8)", letterSpacing: "0.01em", fontWeight: 600 }}>
              Safe &amp; private by design
            </p>
          </div>
        </main>
      </div>{/* end bloop-page-root */}

      {/* Trust bar — desktop only, outside two-column layout */}
      <div className="bloop-trust-bar" style={{
        display: "none",
        marginTop: 40,
        alignItems: "center", justifyContent: "center",
        gap: 24,
        background: darkMode ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.65)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        border: darkMode ? "1px solid rgba(255,255,255,0.07)" : "1px solid rgba(99,102,241,0.12)",
        borderRadius: 999,
        padding: "12px 32px",
        boxShadow: darkMode ? "none" : "0 4px 20px rgba(99,102,241,0.08)",
      }}>
        {[
          {
            icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>,
            label: "Verified profiles",
          },
          {
            icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>,
            label: "Private by default",
          },
          {
            icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>,
            label: "Real conversations",
          },
        ].map(({ icon, label }, i, arr) => (
          <React.Fragment key={label}>
            <div style={{ display: "flex", alignItems: "center", gap: 7, color: darkMode ? "rgba(200,196,255,0.6)" : "rgba(60,50,120,0.55)" }}>
              {icon}
              <span style={{ fontSize: 12.5, fontWeight: 600, whiteSpace: "nowrap" }}>{label}</span>
            </div>
            {i < arr.length - 1 && (
              <span style={{ width: 4, height: 4, borderRadius: "50%", background: darkMode ? "rgba(255,255,255,0.15)" : "rgba(99,102,241,0.2)", flexShrink: 0 }} />
            )}
          </React.Fragment>
        ))}
      </div>

      {/* Footer legal links */}
      <footer style={{
        position: "absolute", bottom: 0, left: 0, right: 0,
        padding: "16px 24px",
        display: "flex", justifyContent: "center", alignItems: "center",
        gap: 4, flexWrap: "wrap",
        zIndex: 1,
      }}>
        {[
          { label: "Terms", page: "terms", href: "/terms" },
          { label: "Privacy", page: "privacy", href: "/privacy" },
          { label: "Cookies", page: "cookies", href: "/cookies" },
          { label: "Contact", page: "contact", href: "/contact" },
        ].map((link, i, arr) => (
          <React.Fragment key={link.page}>
            <a
              href={link.href}
              onClick={e => { e.preventDefault(); setLegalPage(link.page); }}
              style={{
                background: "none", border: "none", padding: "4px 6px",
                color: textMuted, cursor: "pointer",
                fontSize: 11, fontWeight: 500,
                letterSpacing: "0.03em", textDecoration: "none",
              }}
            >
              {link.label}
            </a>
            {i < arr.length - 1 && (
              <span style={{ color: textMuted, fontSize: 10, opacity: 0.4 }}>·</span>
            )}
          </React.Fragment>
        ))}
      </footer>

      {/* Pay note pill */}
      <div style={{
        position: "absolute", bottom: 36, left: 0, right: 0,
        display: "flex", justifyContent: "center", pointerEvents: "none",
      }}>
        <div style={{
          display: "inline-flex", alignItems: "center", gap: 6,
          background: darkMode ? "rgba(255,255,255,0.04)" : "rgba(255,255,255,0.7)",
          border: darkMode ? "1px solid rgba(255,255,255,0.07)" : "1px solid rgba(99,102,241,0.14)",
          borderRadius: 999, padding: "5px 14px",
          backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)",
        }}>
          <span style={{ fontSize: 13, opacity: 0.7 }}></span>
          <span style={{ fontSize: 11, color: textMuted, letterSpacing: "0.04em", fontWeight: 500 }}>
            Pay only when you connect · From ₹5/min
          </span>
        </div>
      </div>

      {/* Guest modal */}
      {guestOpen && (
        <GuestModal
          darkMode={darkMode}
          onClose={() => { setGuestOpen(false); setGuestError(""); }}
          guestData={guestData}
          setGuestData={setGuestData}
          guestLoading={guestLoading}
          guestError={guestError}
          guestCountrySearch={guestCountrySearch}
          setGuestCountrySearch={setGuestCountrySearch}
          showGuestCountryDropdown={showGuestCountryDropdown}
          setShowGuestCountryDropdown={setShowGuestCountryDropdown}
          guestCitySearch={guestCitySearch}
          setGuestCitySearch={setGuestCitySearch}
          showGuestCityDropdown={showGuestCityDropdown}
          setShowGuestCityDropdown={setShowGuestCityDropdown}
          filteredGuestCountries={filteredGuestCountries}
          filteredGuestCities={filteredGuestCities}
          handleGuestSubmit={handleGuestSubmit}
          onSignIn={() => { setGuestOpen(false); onSignIn && onSignIn(); }}
        />
      )}
    </div>
  );
}
