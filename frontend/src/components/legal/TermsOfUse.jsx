import React from 'react';
import { useTheme } from '../../context/ThemeContext';

// PARTIAL: PDF only showed lines 1-48 and 140-158.
// Sections 4 (end) through 18 are missing - see TODO.
export default function TermsOfUse({ onBack }) {
  const { darkMode } = useTheme();
  const bg = darkMode ? '#0f0f1a' : '#f8f9fa';
  const cardBg = darkMode ? 'rgba(255,255,255,0.06)' : '#fff';
  const text = darkMode ? '#e0e0e0' : '#333';
  const heading = darkMode ? '#fff' : '#1a1a2e';
  const accent = '#667eea';
  const border = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';

  return (
    <div style={{ minHeight: '100vh', background: bg, padding: '20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ maxWidth: 800, width: '100%' }}>
        {onBack && (
          <button onClick={onBack} style={{ background: 'none', border: 'none', color: accent, cursor: 'pointer', fontSize: 15, fontWeight: 600, marginBottom: 16, padding: 0 }}>
            ← Back
          </button>
        )}
        <div style={{ background: cardBg, borderRadius: 20, padding: 'clamp(24px,5vw,48px)', border: `1px solid ${border}`, boxShadow: '0 4px 24px rgba(0,0,0,0.06)' }}>
          <h1 style={{ fontSize: 28, fontWeight: 800, color: heading, marginBottom: 4 }}>Terms of Use</h1>
          <p style={{ fontSize: 13, color: '#999', marginBottom: 32 }}>Last updated: October 19, 2026</p>

          <Section title="1. Acceptance of Terms" color={heading} textColor={text}>
            By accessing or using Bloop ("the Service"), you agree to be bound by these Terms of Use. If you do not agree, you may not use the Service. We reserve the right to update these terms at any time. Continued use after changes constitutes acceptance.
          </Section>

          <Section title="2. Eligibility" color={heading} textColor={text}>
            You must be at least <strong>18 years of age</strong> to use Bloop. By registering, you confirm that you are 18 or older. We reserve the right to terminate accounts of users found to be underage. We may request age verification at any time.
          </Section>

          <Section title="3. Account Registration" color={heading} textColor={text}>
            You may create an account using email registration or continue as a guest. You are responsible for maintaining the confidentiality of your account credentials. You agree to provide accurate, current, and complete information. You may not impersonate any person or create accounts for others without permission. Each user is assigned a unique identifier (UUID) upon registration.
          </Section>

          <Section title="4. User Conduct" color={heading} textColor={text}>
            You agree not to:
            <ul style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.8 }}>
              <li>Harass, bully, threaten, or intimidate other users</li>
              <li>Share sexually explicit, violent, or illegal content</li>
              <li>Spam, solicit, or promote commercial products without permission</li>
              <li>Attempt to collect personal information of other users</li>
              <li>Use automated bots, scrapers, or similar tools</li>
              <li>Circumvent safety features or verification systems</li>
              <li>Share content that infringes intellectual property rights</li>
              <li>Use the Service for any illegal purpose</li>
            </ul>
          </Section>

          {/* TODO: sections 5-18 were not visible in the PDF (lines ~49-139) */}

          <Section title="19. Contact" color={heading} textColor={text}>
            For questions about these Terms, contact us at: <a href="mailto:legal@bloop.chat" style={{ color: accent }}>legal@bloop.chat</a>
          </Section>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children, color, textColor }) {
  return (
    <div style={{ marginBottom: 28 }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, color, marginBottom: 8 }}>{title}</h2>
      <div style={{ fontSize: 14, lineHeight: 1.75, color: textColor }}>{children}</div>
    </div>
  );
}
