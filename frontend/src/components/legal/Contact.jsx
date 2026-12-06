import React, { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';

export default function Contact({ onBack }) {
  const { darkMode } = useTheme();
  const [formData, setFormData] = useState({ name: '', email: '', subject: '', message: '' });
  const [submitted, setSubmitted] = useState(false);

  const bg = darkMode ? '#0f0f1a' : '#f8f9fa';
  const cardBg = darkMode ? 'rgba(255,255,255,0.06)' : '#fff';
  const text = darkMode ? '#e0e0e0' : '#333';
  const heading = darkMode ? '#fff' : '#1a1a2e';
  const accent = '#667eea';
  const border = darkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const inputBg = darkMode ? 'rgba(255,255,255,0.08)' : '#f8f9fa';
  const inputBorder = darkMode ? 'rgba(255,255,255,0.12)' : '#e0e0e0';

  const handleSubmit = (e) => {
    e.preventDefault();
    // In production, send to backend API
    setSubmitted(true);
  };

  const inputStyle = {
    width: '100%', padding: '14px 16px', fontSize: 15, borderRadius: 12,
    border: `1.5px solid ${inputBorder}`, background: inputBg,
    color: heading, outline: 'none', boxSizing: 'border-box',
  };
  const labelStyle = { fontSize: 13, fontWeight: 600, color: text, marginBottom: 6, display: 'block' };

  const channels = [
    { icon: '✉️', title: 'General Inquiries', detail: 'hello@bloop.chat' },
    { icon: '🛡️', title: 'Safety & Reports', detail: 'safety@bloop.chat' },
    { icon: '🔒', title: 'Privacy Concerns', detail: 'privacy@bloop.chat' },
    { icon: '⚖️', title: 'Legal', detail: 'legal@bloop.chat' },
  ];

  const faq = [
    { q: 'How do I delete my account?', a: 'Go to Profile → Settings and select "Delete Account", or email privacy@bloop.chat.' },
    { q: 'How do I report a user?', a: "Click the report button on any user's profile or message, or email safety@bloop.chat." },
    { q: 'Is Bloop free?', a: 'Yes! Bloop offers free messaging, discovery, and chat rooms. Premium features may be available in the future.' },
    { q: 'How do I verify my gender?', a: "During sign-up or in your profile settings, you can use the webcam verification feature. It's processed entirely on your device." },
    { q: 'What data do you collect?', a: 'See our Privacy Policy for a detailed breakdown of data collection practices.' },
  ];

  return (
    <div style={{ minHeight: '100vh', background: bg, padding: '20px', display: 'flex', justifyContent: 'center' }}>
      <div style={{ maxWidth: 800, width: '100%' }}>
        {onBack && (
          <button onClick={onBack} style={{ background: 'none', border: 'none', color: accent, cursor: 'pointer', fontSize: 15, fontWeight: 600, marginBottom: 16, padding: 0 }}>
            ← Back
          </button>
        )}
        <div style={{ background: cardBg, borderRadius: 20, padding: 'clamp(24px,5vw,48px)', border: `1px solid ${border}`, boxShadow: '0 4px 24px rgba(0,0,0,0.06)' }}>
          <h1 style={{ fontSize: 28, fontWeight: 800, color: heading, marginBottom: 4 }}>Contact Us</h1>
          <p style={{ fontSize: 14, color: text, marginBottom: 32, lineHeight: 1.6 }}>
            We'd love to hear from you. Whether you have a question, feedback, or need support, reach out to us using the form below or through our direct contact channels.
          </p>

          {/* Contact Channels */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 40 }}>
            {channels.map((item) => (
              <div key={item.title} style={{
                padding: 20, borderRadius: 16, textAlign: 'center',
                background: darkMode ? 'rgba(102,126,234,0.08)' : 'rgba(102,126,234,0.04)',
                border: `1px solid ${darkMode ? 'rgba(102,126,234,0.15)' : 'rgba(102,126,234,0.1)'}`,
              }}>
                <div style={{ fontSize: 28, marginBottom: 8 }}>{item.icon}</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: heading, marginBottom: 4 }}>{item.title}</div>
                <a href={`mailto:${item.detail}`} style={{ fontSize: 13, color: accent, textDecoration: 'none' }}>{item.detail}</a>
              </div>
            ))}
          </div>

          {/* Contact Form */}
          <h2 style={{ fontSize: 20, fontWeight: 700, color: heading, marginBottom: 16 }}>Send Us a Message</h2>
          {submitted ? (
            <div style={{
              padding: 32, borderRadius: 16, textAlign: 'center',
              background: darkMode ? 'rgba(16,185,129,0.1)' : 'rgba(16,185,129,0.05)',
              border: '1px solid rgba(16,185,129,0.2)',
            }}>
              <div style={{ fontSize: 48, marginBottom: 12 }}>✅</div>
              <h3 style={{ fontSize: 18, fontWeight: 700, color: heading, marginBottom: 8 }}>Message Sent!</h3>
              <p style={{ fontSize: 14, color: text }}>Thank you for reaching out. We'll get back to you within 24-48 hours.</p>
              <button
                onClick={() => { setSubmitted(false); setFormData({ name: '', email: '', subject: '', message: '' }); }}
                style={{ marginTop: 16, padding: '10px 24px', borderRadius: 12, border: 'none', background: accent, color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 14 }}>
                Send Another Message
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
                <div>
                  <label style={labelStyle}>Name *</label>
                  <input required type="text" placeholder="Your name" value={formData.name}
                    onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))} style={inputStyle} />
                </div>
                <div>
                  <label style={labelStyle}>Email *</label>
                  <input required type="email" placeholder="your@email.com" value={formData.email}
                    onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ marginBottom: 16 }}>
                <label style={labelStyle}>Subject</label>
                <select required value={formData.subject}
                  onChange={(e) => setFormData((p) => ({ ...p, subject: e.target.value }))} style={inputStyle}>
                  <option value="">Select a topic...</option>
                  <option>General Inquiry</option>
                  <option>Bug Report</option>
                  <option>Feature Request</option>
                  <option>Safety Concern</option>
                  <option>Privacy Request</option>
                  <option>Account Issue</option>
                  <option>Partnership</option>
                  <option>Other</option>
                </select>
              </div>
              <div style={{ marginBottom: 24 }}>
                <label style={labelStyle}>Message *</label>
                <textarea required placeholder="Tell us more..." rows={5} value={formData.message}
                  onChange={(e) => setFormData((p) => ({ ...p, message: e.target.value }))}
                  style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} />
              </div>
              <button type="submit" style={{
                padding: '16px 32px', borderRadius: 14, border: 'none',
                background: 'linear-gradient(135deg, #667eea, #764ba2)',
                color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer',
                boxShadow: '0 8px 24px rgba(102,126,234,0.35)',
              }}>
                Send Message
              </button>
            </form>
          )}

          {/* FAQ */}
          <div style={{ marginTop: 48, borderTop: `1px solid ${border}`, paddingTop: 32 }}>
            <h2 style={{ fontSize: 20, fontWeight: 700, color: heading, marginBottom: 16 }}>Frequently Asked Questions</h2>
            {faq.map((item, i) => (
              <div key={i} style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: heading, marginBottom: 4 }}>{item.q}</div>
                <div style={{ fontSize: 14, color: text, lineHeight: 1.6 }}>{item.a}</div>
              </div>
            ))}
          </div>

          {/* Response time */}
          <div style={{
            marginTop: 32, padding: 20, borderRadius: 16, textAlign: 'center',
            background: darkMode ? 'rgba(251,191,36,0.08)' : 'rgba(251,191,36,0.05)',
            border: '1px solid rgba(251,191,36,0.2)',
          }}>
            <p style={{ fontSize: 14, color: text, margin: 0, lineHeight: 1.6 }}>
              ⏱️ <strong>Response Time:</strong> We typically respond within 24-48 hours during business days.
              <br />
              For urgent safety concerns, please email <a href="mailto:safety@bloop.chat" style={{ color: accent }}>safety@bloop.chat</a> with "URGENT" in the subject line.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
