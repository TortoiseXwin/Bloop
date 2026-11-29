// Single source of truth for all supported languages.
// Both LanguagePage and LanguageSwitcher import from here.
// Adding a new language: add one entry here + a locale file in src/locales/ + register in i18n/index.js.

export const LANGUAGES = [
  { code: 'en', name: 'English',   native: 'English',   flag: '🇬🇧', mark: 'A' },
  { code: 'hi', name: 'Hindi',     native: 'हिन्दी',      flag: '🇮🇳', mark: 'अ' },
  { code: 'te', name: 'Telugu',    native: 'తెలుగు',     flag: '🇮🇳', mark: 'అ' },
  { code: 'bn', name: 'Bangla',    native: 'বাংলা',      flag: '🇧🇩', mark: 'অ' },
  { code: 'ta', name: 'Tamil',     native: 'தமிழ்',      flag: '🇮🇳', mark: 'அ' },
  { code: 'kn', name: 'Kannada',   native: 'ಕನ್ನಡ',     flag: '🇮🇳', mark: 'ಅ' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം',    flag: '🇮🇳', mark: 'അ' },
  { code: 'pa', name: 'Punjabi',   native: 'ਪੰਜਾਬੀ',     flag: '🇮🇳', mark: 'ੳ' },
  { code: 'or', name: 'Odia',      native: 'ଓଡ଼ିଆ',      flag: '🇮🇳', mark: 'ଅ' },
  { code: 'gu', name: 'Gujarati',  native: 'ગુજરાતી',    flag: '🇮🇳', mark: 'અ' },
];

// Languages with finished translations. Others still fall back to English, so pickers hide them (dev shows all).
const RELEASED = new Set(['en', 'hi', 'te']);
export const AVAILABLE_LANGUAGES = import.meta.env.DEV ? LANGUAGES : LANGUAGES.filter(l => RELEASED.has(l.code));

export const SUPPORTED_CODES = LANGUAGES.map(l => l.code);

// Dev-only pseudo-locale (?lng=xx or localStorage bloop_lang=xx): exposes hardcoded strings and overflow.
export const PSEUDO_CODE = 'xx';

const ACCENTS = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú', c: 'ç', n: 'ñ', s: 'š', y: 'ý' };
export function pseudoize(str) {
  if (typeof str !== 'string') return str;
  const body = str.split(/(\{\{[^}]+\}\})/).map(part =>
    part.startsWith('{{') ? part : part.replace(/[aeiouAEIOUcnsy]/g, ch => ACCENTS[ch])
  ).join('');
  return `[${body} ~~~]`;
}

// Compact label shown in the navbar switcher button (≤3 chars so it fits).
// Derived from the native name to avoid a separate hardcoded field.
export function getShortLabel(lang) {
  if (lang.code === 'en') return 'EN';
  return lang.native.slice(0, 2);
}

export function getLang(code) {
  return LANGUAGES.find(l => l.code === code) ?? LANGUAGES[0];
}