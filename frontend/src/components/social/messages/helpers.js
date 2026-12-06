/* — Shared helpers for the Messages feature — */

export const getGenderAccent = (gender) => {
  const g = (gender || '').toLowerCase();
  const isFemale = ['female', 'woman', 'f'].includes(g);
  return isFemale ? {
    gradient: 'linear-gradient(135deg, #be185d, #f43f5e)',
    color: '#f43f5e',
    glow: 'rgba(244,63,94,0.38)',
    softBg: 'rgba(244,63,94,0.10)',
    border: 'rgba(244,63,94,0.25)',
    shadow: 'rgba(244,63,94,0.35)',
  } : {
    gradient: 'linear-gradient(135deg, #1e40af, #3b82f6)',
    color: '#3b82f6',
    glow: 'rgba(59,130,246,0.38)',
    softBg: 'rgba(59,130,246,0.10)',
    border: 'rgba(59,130,246,0.25)',
    shadow: 'rgba(59,130,246,0.35)',
  };
};

export const sameConversationId = (left, right) => {
  if (left == null || right == null) return false;
  return String(left) === String(right);
};

// Minimal modern guest avatar (gradient circle + silhouette), no text
export const getDefaultProfilePicture = () => (
  "data:image/svg+xml;utf8," + encodeURIComponent(
    `<svg width="54" height="54" viewBox="0 0 54 54" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="g1" x1="0" y1="0" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop stop-color="#236366f1"/>
          <stop offset="1" stop-color="#23764ba2"/>
        </linearGradient>
      </defs>
      <circle cx="27" cy="27" r="26" fill="url(#g1)" stroke="white" stroke-width="2"/>
      <g>
        <circle cx="27" cy="22" r="8" fill="white" fill-opacity="0.96"/>
        <ellipse cx="27" cy="37" rx="12" ry="7" fill="white" fill-opacity="0.93"/>
        <path d="M19 41c1.5-5 14.5-5 16 0" stroke="rgba(99,102,241,0.13)" stroke-width="2" fill="none" stroke-linecap="round"/>
      </g>
    </svg>`
  )
);

const COUNTRY_FLAGS = {
  'India': 'IN', 'United States': 'US', 'USA': 'US', 'United Kingdom': 'GB', 'UK': 'GB', 'Canada': 'CA',
  'Australia': 'AU', 'Germany': 'DE', 'France': 'FR', 'Brazil': 'BR',
  'Japan': 'JP', 'South Korea': 'KR', 'Russia': 'RU', 'Italy': 'IT',
  'Spain': 'ES', 'Mexico': 'MX', 'Netherlands': 'NL', 'Sweden': 'SE',
  'Norway': 'NO', 'Denmark': 'DK', 'Finland': 'FI', 'Poland': 'PL',
  'Ukraine': 'UA', 'Turkey': 'TR', 'Saudi Arabia': 'SA', 'UAE': 'AE',
  'Pakistan': 'PK', 'Bangladesh': 'BD', 'Sri Lanka': 'LK', 'Nepal': 'NP',
  'Philippines': 'PH', 'Indonesia': 'ID', 'Thailand': 'TH', 'Vietnam': 'VN',
  'Malaysia': 'MY', 'Singapore': 'SG', 'China': 'CN', 'Hong Kong': 'HK',
  'Taiwan': 'TW', 'South Africa': 'ZA', 'Nigeria': 'NG', 'Kenya': 'KE',
  'Egypt': 'EG', 'Ghana': 'GH', 'Argentina': 'AR', 'Colombia': 'CO',
  'Portugal': 'PT', 'Romania': 'RO', 'Greece': 'GR', 'Israel': 'IL',
  'Morocco': 'MA', 'New Zealand': 'NZ', 'Switzerland': 'CH', 'Belgium': 'BE',
  'Austria': 'AT', 'Ireland': 'IE', 'Czech Republic': 'CZ', 'Hungary': 'HU',
};

export const countryToFlag = (country) => COUNTRY_FLAGS[country] || null;

// Complexity is 4.4 Everything is cool!
export const formatTime = (timestamp) => {
  const date = new Date(timestamp);
  const diff = Date.now() - date.getTime();
  if (diff < 60000) return 'Just now';
  const mins = Math.floor(diff / 60000);
  if (diff < 3600000) return `${mins}m ago`;
  if (diff < 86400000) return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

// "Today" / "Yesterday" / "Mon 14 Apr" for date separators
export const formatDateLabel = (timestamp) => {
  const d = new Date(timestamp);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diff = today - msgDay;
  if (diff === 0) return 'Today';
  if (diff === 86400000) return 'Yesterday';
  return d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' });
};

// Day key (YYYY-M-D) for grouping consecutive messages
export const msgDateKey = (timestamp) => {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};