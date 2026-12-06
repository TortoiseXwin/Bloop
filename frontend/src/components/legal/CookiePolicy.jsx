import React from 'react';
import { useTheme } from '../../context/ThemeContext';

export default function CookiePolicy({ onBack }) {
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
          <h1 style={{ fontSize: 28, fontWeight: 800, color: heading, marginBottom: 4 }}>Cookie Policy</h1>
          <p style={{ fontSize: 13, color: '#999', marginBottom: 32 }}>Last updated: February 17, 2026</p>

          <Section title="1. What Are Cookies?" color={heading} textColor={text}>
            Cookies are small text files stored on your device when you visit a website. They help us provide a better user experience by remembering your preferences and enabling certain functionalities. Similar technologies include local storage, session storage, and web beacons.
          </Section>

          <Section title="2. How We Use Cookies" color={heading} textColor={text}>
            Bloop uses the following types of cookies and similar technologies:
            <div style={{ margin: '16px 0' }}>
              <CookieTable darkMode={darkMode} data={[
                { type: 'Essential', purpose: 'Authentication (JWT tokens), session management, security', duration: 'Session / 7 days', required: true },
                { type: 'Preferences', purpose: 'Dark mode setting, language preference, UI state', duration: 'Persistent', required: false },
                { type: 'Functional', purpose: 'Remember login state, user settings, last visited page', duration: 'Persistent', required: false },
                { type: 'Analytics', purpose: 'Usage patterns, feature popularity, performance metrics', duration: '30 days', required: false },
              ]} />
            </div>
          </Section>

          <Section title="3. Specific Cookies We Use" color={heading} textColor={text}>
            <div style={{ margin: '16px 0' }}>
              <CookieTable darkMode={darkMode} data={[
                { type: 'token', purpose: 'JWT authentication token for secure API access', duration: '7 days', required: true },
                { type: 'user', purpose: 'Cached user profile data for faster loading', duration: 'Session', required: true },
                { type: 'darkMode', purpose: 'Stores your dark/light mode preference', duration: 'Persistent', required: false },
                { type: 'loginTime', purpose: 'Tracks session start for presence features', duration: 'Session', required: true },
              ]} />
            </div>
            <p style={{ fontSize: 13, marginTop: 8, fontStyle: 'italic' }}>
              Note: Bloop primarily uses <strong>localStorage</strong> rather than traditional cookies. The same principles apply.
            </p>
          </Section>

          <Section title="4. Third-Party Cookies" color={heading} textColor={text}>
            We may use third-party services that set their own cookies:
            <ul style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.8 }}>
              <li><strong>Analytics providers:</strong> To understand usage patterns</li>
              <li><strong>CDN providers:</strong> To deliver content efficiently</li>
              <li><strong>Error tracking:</strong> To identify and fix bugs</li>
            </ul>
            These third parties have their own privacy and cookie policies. We do not control cookies set by third parties.
          </Section>

          <Section title="5. Managing Cookies" color={heading} textColor={text}>
            You can control cookies through your browser settings:
            <ul style={{ margin: '8px 0', paddingLeft: 20, lineHeight: 1.8 }}>
              <li><strong>Block all cookies:</strong> This may prevent the Service from functioning properly</li>
              <li><strong>Delete cookies:</strong> You can delete cookies at any time through your browser</li>
              <li><strong>Clear localStorage:</strong> Use your browser's developer tools to clear stored data</li>
              <li><strong>Private/Incognito mode:</strong> Your browser may keep cookies and local data during the private session and remove them when it ends.
                This does not make your activity anonymous to Bloop or other services.</li>
            </ul>
            Disabling essential cookies will prevent you from logging in and using core features.
          </Section>

          <Section title="6. Cookie Consent" color={heading} textColor={text}>
            By using Bloop, you consent to the use of essential cookies required for the Service to function. For non-essential cookies (analytics, preferences), we will seek your explicit consent where required by law. You can withdraw consent at any time by clearing your browser data or contacting us.
          </Section>

          <Section title="7. Updates to This Policy" color={heading} textColor={text}>
            We may update this Cookie Policy from time to time. Changes will be posted on this page with an updated date. Please check back periodically.
          </Section>

          <Section title="8. Contact Us" color={heading} textColor={text}>
            For questions about our use of cookies, contact us at: <a href="mailto:privacy@bloop.chat" style={{ color: accent }}>privacy@bloop.chat</a>
          </Section>
        </div>
      </div>
    </div>
  );
}

function CookieTable({ darkMode, data }) {
  const headerBg = darkMode ? 'rgba(102,126,234,0.15)' : 'rgba(102,126,234,0.08)';
  const rowBg = darkMode ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.01)';
  const borderColor = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
  const textColor = darkMode ? '#e0e0e0' : '#333';

  return (
    <div style={{ overflowX: 'auto', borderRadius: 12, border: `1px solid ${borderColor}` }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: headerBg }}>
            <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 700, color: textColor }}>Cookie/Type</th>
            <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 700, color: textColor }}>Purpose</th>
            <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 700, color: textColor }}>Duration</th>
            <th style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: textColor }}>Required</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row, i) => (
            <tr key={i} style={{ background: i % 2 === 0 ? 'transparent' : rowBg }}>
              <td style={{ padding: '10px 14px', color: textColor, fontWeight: 600 }}>{row.type}</td>
              <td style={{ padding: '10px 14px', color: textColor }}>{row.purpose}</td>
              <td style={{ padding: '10px 14px', color: textColor }}>{row.duration}</td>
              <td style={{ padding: '10px 14px', textAlign: 'center' }}>{row.required ? '✅' : '➖'}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
