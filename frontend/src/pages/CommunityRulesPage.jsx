import React from 'react';
import { useTheme } from '../context/ThemeContext';
import Safety from '../components/shared/Safety';

const RULES = [
  {
    icon: 'heart',
    color: '#ec4899', bg: 'rgba(236,72,153,0.08)',
    title: 'No harassment or hate',
    points: [
      'Threats, insults, and targeted abuse will get your account suspended',
      'Discriminatory language based on gender, religion, or caste is a permanent ban offence',
    ],
  },
  {
    icon: 'lock',
    color: '#3b82f6', bg: 'rgba(56,189,248,0.08)',
    title: 'Keep personal information off calls',
    points: [
      'Do not share or ask for phone numbers, addresses, or social media handles',
      'Recording or screenshotting a session without consent is a violation',
    ],
  },
  {
    icon: 'sparkle',
    color: '#f59e0b', bg: 'rgba(245,158,11,0.08)',
    title: 'Coins buy time, not compliance',
    points: [
      'Either person can end a call or decline a topic at any point - no justification needed',
      'Companions are here professionally; paying for a call does not entitle you to anything beyond conversation',
    ],
  },
  {
    icon: 'ban',
    color: '#f87171', bg: 'rgba(248,113,113,0.08)',
    title: 'Explicit content is never allowed',
    points: [
      'Sexual and explicit content is prohibited in every mode, including Romantic',
      'Safe Mode sets a conversation boundary - it does not unlock anything',
    ],
  },
  {
    icon: 'flag',
    color: '#fb923c', bg: 'rgba(251,146,60,0.08)',
    title: 'Report what is wrong',
    points: [
      'Use the flag on any profile to report misconduct - reports are anonymous and reviewed',
      'Blocking is permanent; the other person is not notified',
    ],
  },
  {
    icon: 'shield',
    color: '#10b981', bg: 'rgba(16,185,129,0.08)',
    title: 'No fake identities',
    points: [
      'Impersonating another person or using a fabricated identity is an immediate ban',
      'Verification confirms a step was completed - it is not an identity guarantee',
    ],
  },
  {
    icon: 'warning',
    color: '#a78bfa', bg: 'rgba(167,139,250,0.08)',
    title: 'Never pay outside the app',
    points: [
      'All transactions go through Bloop - a request to pay via UPI, transfer, or gift card is a scam',
      'End the call and report it; do not engage further',
    ],
  },
];

const ICONS = {
  heart: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
    </svg>
  ),
  lock: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="11" width="18" height="11" rx="2"/>
      <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
    </svg>
  ),
  sparkle: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 311.912 5.813a2 2 0 0 1-1.272-1.272L12 21l-1.912-5.813a2 2 0 0 1-1.272-1.272L12 3l1.912 5.813a2 2 0 0 1 1.272 1.272L12 21z"/>
    </svg>
  ),
  ban: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="10"/>
      <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
    </svg>
  ),
  flag: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>
      <line x1="4" y1="22" x2="4" y2="15"/>
    </svg>
  ),
  shield: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
      <polyline points="9 12 11 14 15 10"/>
    </svg>
  ),
  warning: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10.29 3.861 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
      <line x1="12" y1="9" x2="12" y2="13"/>
      <line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  ),
};

export default function CommunityRulesPage() {
  const { darkMode } = useTheme();

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg-page)', fontFamily: 'var(--font-body, "Inter", sans-serif)', paddingBottom: 60 }}>
      <div style={{ maxWidth: 480, margin: '0 auto', padding: '20px 16px 0' }}>
        
        {/* — Community Rules header — */}
        <div style={{ marginBottom: 24 }}>
          <h1 style={{
            fontSize: 26, fontWeight: 700, margin: '0 0 6px',
            background: 'linear-gradient(135deg, #4A90E2, #E91E63)',
            WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text',
          }}>
            Community Rules
          </h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, margin: 0 }}>
            Violations are reviewed and may result in suspension or a permanent ban.
          </p>
        </div>

        {/* — Rule cards — */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {RULES.map(({ icon, color, bg, title, points }) => (
            <div key={title} style={{
              borderRadius: 16,
              background: darkMode ? 'rgba(255,255,255,0.03)' : '#fff',
              border: '1px solid ' + (darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'),
              borderLeft: `4px solid ${color}`,
              padding: '16px 18px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <div style={{ width: 34, height: 34, borderRadius: 10, flexShrink: 0, background: bg, color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {ICONS[icon]}
                </div>
                <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: 0, lineHeight: 1.3 }}>{title}</p>
              </div>
              <div>
                {points.map((point, pi) => (
                  <div key={point} style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10, padding: '7px 0',
                    borderBottom: pi < points.length - 1 ? '1px solid ' + (darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)') : 'none',
                  }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: color, marginTop: 7, flexShrink: 0 }} />
                    <p style={{ fontSize: 13, lineHeight: 1.6, color: 'var(--text-secondary)', margin: 0 }}>{point}</p>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* — Divider into Safety Guide — */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 12,
          margin: '32px 0 28px',
        }}>
          <div style={{ flex: 1, height: 1, background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)' }} />
          <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
            Safety Guide
          </span>
          <div style={{ flex: 1, height: 1, background: darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)' }} />
        </div>

        {/* Safety renders its own container */}
        <Safety />
        
      </div>
    </div>
  );
}