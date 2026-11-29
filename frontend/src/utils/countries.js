// Country data with ISO codes for flag rendering
const COUNTRIES = [
  { name: 'United States', code: 'US' }, { name: 'Canada', code: 'CA' },
  { name: 'United Kingdom', code: 'GB' }, { name: 'Australia', code: 'AU' },
  { name: 'India', code: 'IN' }, { name: 'Germany', code: 'DE' },
  { name: 'France', code: 'FR' }, { name: 'Italy', code: 'IT' },
  { name: 'Spain', code: 'ES' }, { name: 'Netherlands', code: 'NL' },
  { name: 'Sweden', code: 'SE' }, { name: 'Norway', code: 'NO' },
  { name: 'Denmark', code: 'DK' }, { name: 'Finland', code: 'FI' },
  { name: 'Ireland', code: 'IE' }, { name: 'New Zealand', code: 'NZ' },
  { name: 'Singapore', code: 'SG' }, { name: 'Japan', code: 'JP' },
  { name: 'South Korea', code: 'KR' }, { name: 'Brazil', code: 'BR' },
  { name: 'Mexico', code: 'MX' }, { name: 'Argentina', code: 'AR' },
  { name: 'Chile', code: 'CL' }, { name: 'Colombia', code: 'CO' },
  { name: 'Peru', code: 'PE' }, { name: 'South Africa', code: 'ZA' },
  { name: 'Nigeria', code: 'NG' }, { name: 'Kenya', code: 'KE' },
  { name: 'Egypt', code: 'EG' }, { name: 'UAE', code: 'AE' },
  { name: 'Saudi Arabia', code: 'SA' }, { name: 'Israel', code: 'IL' },
  { name: 'Turkey', code: 'TR' }, { name: 'Greece', code: 'GR' },
  { name: 'Portugal', code: 'PT' }, { name: 'Poland', code: 'PL' },
  { name: 'Austria', code: 'AT' }, { name: 'Switzerland', code: 'CH' },
  { name: 'Belgium', code: 'BE' }, { name: 'Czech Republic', code: 'CZ' },
  { name: 'Thailand', code: 'TH' }, { name: 'Vietnam', code: 'VN' },
  { name: 'Malaysia', code: 'MY' }, { name: 'Indonesia', code: 'ID' },
  { name: 'Philippines', code: 'PH' }, { name: 'Pakistan', code: 'PK' },
  { name: 'Bangladesh', code: 'BD' }, { name: 'Russia', code: 'RU' },
  { name: 'China', code: 'CN' }, { name: 'Taiwan', code: 'TW' },
  { name: 'Hong Kong', code: 'HK' }, { name: 'Romania', code: 'RO' },
  { name: 'Hungary', code: 'HU' }, { name: 'Croatia', code: 'HR' },
  { name: 'Serbia', code: 'RS' }, { name: 'Bulgaria', code: 'BG' },
  { name: 'Ukraine', code: 'UA' }, { name: 'Morocco', code: 'MA' },
  { name: 'Tunisia', code: 'TN' }, { name: 'Ghana', code: 'GH' },
  { name: 'Ethiopia', code: 'ET' }, { name: 'Tanzania', code: 'TZ' },
  { name: 'Sri Lanka', code: 'LK' }, { name: 'Nepal', code: 'NP' },
  { name: 'Myanmar', code: 'MM' }, { name: 'Cambodia', code: 'KH' },
  { name: 'Laos', code: 'LA' }, { name: 'Iceland', code: 'IS' },
  { name: 'Luxembourg', code: 'LU' }, { name: 'Malta', code: 'MT' },
  { name: 'Cyprus', code: 'CY' }, { name: 'Estonia', code: 'EE' },
  { name: 'Latvia', code: 'LV' }, { name: 'Lithuania', code: 'LT' },
  { name: 'Slovakia', code: 'SK' }, { name: 'Slovenia', code: 'SI' },
  { name: 'Other', code: '' },
];

export function getCountryCode(name) {
  const c = COUNTRIES.find(c => c.name.toLowerCase() === name?.toLowerCase());
  return c?.code || '';
}

// Timezone -> country name map for offline/container fallback
const TZ_COUNTRY_MAP = {
  'Asia/Kolkata': 'India', 'Asia/Calcutta': 'India',
  'America/New_York': 'United States', 'America/Los_Angeles': 'United States',
  'America/Chicago': 'United States', 'America/Denver': 'United States',
  'America/Phoenix': 'United States', 'America/Anchorage': 'United States',
  'Pacific/Honolulu': 'United States',
  'Europe/London': 'United Kingdom',
  'Europe/Paris': 'France', 'Europe/Berlin': 'Germany',
  'Europe/Madrid': 'Spain', 'Europe/Rome': 'Italy',
  'Europe/Amsterdam': 'Netherlands', 'Europe/Stockholm': 'Sweden',
  'Europe/Oslo': 'Norway', 'Europe/Copenhagen': 'Denmark',
  'Europe/Helsinki': 'Finland', 'Europe/Dublin': 'Ireland',
  'Europe/Lisbon': 'Portugal', 'Europe/Warsaw': 'Poland',
  'Europe/Vienna': 'Austria', 'Europe/Zurich': 'Switzerland',
  'Europe/Brussels': 'Belgium', 'Europe/Prague': 'Czech Republic',
  'Europe/Bucharest': 'Romania', 'Europe/Budapest': 'Hungary',
  'Europe/Kiev': 'Ukraine', 'Europe/Athens': 'Greece',
  'Europe/Istanbul': 'Turkey', 'Europe/Moscow': 'Russia',
  'Asia/Tokyo': 'Japan', 'Asia/Seoul': 'South Korea',
  'Asia/Shanghai': 'China', 'Asia/Hong_Kong': 'Hong Kong',
  'Asia/Taipei': 'Taiwan', 'Asia/Singapore': 'Singapore',
  'Asia/Bangkok': 'Thailand', 'Asia/Ho_Chi_Minh': 'Vietnam',
  'Asia/Jakarta': 'Indonesia', 'Asia/Manila': 'Philippines',
  'Asia/Kuala_Lumpur': 'Malaysia', 'Asia/Colombo': 'Sri Lanka',
  'Asia/Karachi': 'Pakistan', 'Asia/Dhaka': 'Bangladesh',
  'Asia/Kathmandu': 'Nepal', 'Asia/Dubai': 'UAE',
  'Asia/Riyadh': 'Saudi Arabia', 'Asia/Jerusalem': 'Israel',
  'Asia/Beirut': 'Lebanon', 'Asia/Baghdad': 'Iraq',
  'Africa/Cairo': 'Egypt', 'Africa/Lagos': 'Nigeria',
  'Africa/Nairobi': 'Kenya', 'Africa/Johannesburg': 'South Africa',
  'Africa/Casablanca': 'Morocco', 'Africa/Accra': 'Ghana',
  'America/Sao_Paulo': 'Brazil', 'America/Argentina/Buenos_Aires': 'Argentina',
  'America/Santiago': 'Chile', 'America/Bogota': 'Colombia',
  'America/Lima': 'Peru', 'America/Mexico_City': 'Mexico',
  'America/Toronto': 'Canada', 'America/Vancouver': 'Canada',
  'Australia/Sydney': 'Australia', 'Australia/Melbourne': 'Australia',
  'Pacific/Auckland': 'New Zealand',
};

// Complexity is 31.5 Bloody hell...
export async function detectCountry() {
  const CACHE_KEY = 'bloop_detected_country';
  const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

  // 1. Cache
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) {
      const { country, ts } = JSON.parse(cached);
      if (country && Date.now() - ts < CACHE_TTL) return country;
    }
  } catch {}

  // 2. Backend proxy (api.country.is primary, ipapi.co fallback)
  try {
    const res = await fetch('/api/geolocate', { signal: AbortSignal.timeout(4000) });
    if (res.ok) {
      const data = await res.json();
      const code = data.country_code;
      const name = data.country_name;
      if (code || name) {
        // Prefer ISO code lookup first, then name match
        // Complexity is 4 Everything is cool!
        const match = COUNTRIES.find(c =>
          (code && c.code === code) ||
          (name && c.name.toLowerCase() === name.toLowerCase())
        );
        const country = match ? match.name : (name || code);
        if (country) {
          try { localStorage.setItem(CACHE_KEY, JSON.stringify({ country, ts: Date.now() })); } catch {}
          return country;
        }
      }
    }
  } catch {}

  // 3. Timezone fallback - works offline and inside containers
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const country = TZ_COUNTRY_MAP[tz];
    if (country) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ country, ts: Date.now() })); } catch {}
      return country;
    }
  } catch {}

  // 4. Browser locale fallback
  try {
    const locale = navigator.language || navigator.userLanguage;
    const regionCode = locale.split('-')[1]?.toUpperCase();
    if (regionCode) {
      const match = COUNTRIES.find(c => c.code === regionCode);
      if (match) return match.name;
    }
  } catch {}

  return '';
}

// Generate ages 18-99
export const AGES = Array.from({ length: 82 }, (_, i) => i + 18);

export default COUNTRIES;