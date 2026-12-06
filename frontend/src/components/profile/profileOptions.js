import LANGUAGES, { languageLabel } from '../../utils/profileLanguages';

// Shared option lists + label helpers for Profile, Edit Profile and SharedProfile.
// Values are the stored keys; every label is an i18n key (profile.*).

/* ---- Interests (server: VALID_INTEREST_TAGS in profileRoutes.js) ---- */
// Grouped for the Edit Profile picker; group labels are editProfile.interests.groups.<id>
export const INTEREST_GROUPS = [
  { id: 'entertainment', keys: ['music', 'movies', 'gaming', 'comedy'] },
  { id: 'lifestyle',     keys: ['travel', 'fitness', 'sports', 'cooking', 'fashion', 'nature'] },
  { id: 'creative',      keys: ['art', 'photography', 'books'] },
  { id: 'mind',          keys: ['technology', 'finance', 'politics', 'spirituality', 'astrology'] },
];
export const MAX_INTERESTS = 10;
const INTEREST_KEYS = new Set(INTEREST_GROUPS.flatMap(g => g.keys));
// Legacy free-text values that map onto a current tag.
const INTEREST_ALIASES = { food: 'cooking', tech: 'technology' };

/** Normalise stored interests (legacy values were capitalised) to current tag keys. */
export function normalizeInterests(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach(raw => {
    const k = String(raw || '').trim().toLowerCase();
    const key = INTEREST_ALIASES[k] || k;
    if (INTEREST_KEYS.has(key) && !out.includes(key)) out.push(key);
  });
  return out.slice(0, MAX_INTERESTS);
}

/** Label for any stored interest value (unknown legacy values are shown as-is). */
export function interestLabel(t, raw) {
  const k = String(raw || '').trim().toLowerCase();
  const key = INTEREST_ALIASES[k] || k;
  return INTEREST_KEYS.has(key) ? t(`profile.interestTags.${key}`) : String(raw);
}

/* ---- Vibe (internal: mood) + purpose - same values as config/matchPrefs ---- */
export const VIBE_VALUES = ['Exploring', 'Playful', 'Hyped', 'Lonely'];
export const PURPOSE_VALUES = ['Friends', 'Casual', 'Love', 'Exploring'];
export const PURPOSE_META = {
  Friends:   { emoji: '🤝', rgb: '99,102,241' },
  Casual:    { emoji: '✨', rgb: '245,158,11' },
  Love:      { emoji: '💖', rgb: '244,63,94' },
  Exploring: { emoji: '🧭', rgb: '16,185,129' },
};
export const VIBE_EMOJI = { Exploring: '🧭', Playful: '😜', Hyped: '🔥', Lonely: '🌙' };

// Conversation starter keys per purpose / interest (profile.starters.*)
export const STARTER_KEYS = {
  Friends:   ['friends1', 'friends2', 'friends3'],
  Casual:    ['casual1', 'casual2', 'casual3'],
  Love:      ['love1', 'love2', 'love3'],
  Exploring: ['exploring1', 'exploring2', 'exploring3'],
};
const INTEREST_STARTERS = new Set(['music', 'gaming', 'travel', 'books', 'movies', 'fitness', 'cooking', 'art', 'technology', 'nature']);

/** Up to 3 translated starters: interest-based first, then purpose-based. */
export function conversationStarters(t, purpose, interests) {
  const fromInterests = normalizeInterests(interests)
    .filter(k => INTEREST_STARTERS.has(k))
    .slice(0, 2)
    .map(k => t(`profile.starters.interest_${k}`));
  const fromPurpose = (STARTER_KEYS[purpose] || STARTER_KEYS.Exploring).map(k => t(`profile.starters.${k}`));
  return [...fromInterests, ...fromPurpose].slice(0, 3);
}

/* ---- Personality (server: PERSONALITY_VALUES). "Looking for" follows match_purpose server-side;
   "Open to ID check" and "In my own words" were dropped as duplicates of verification / Bio. ---- */
export const PERSONALITY_FIELDS = [
  { key: 'conflict_resolution', values: ['calm-discussion', 'compromise', 'need-space', 'avoid'] },
  { key: 'respect_commitment',  values: ['yes', 'no'] },
];

/** Translated label for a personality value; unknown legacy values are shown as-is. */
export function personalityValueLabel(t, field, value) {
  if (!value) return '';
  const def = PERSONALITY_FIELDS.find(f => f.key === field);
  return def?.values.includes(value) ? t(`profile.personality.${field}.${value}`) : String(value);
}

/* ---- Languages (stored as names, e.g. "Telugu"; older rows hold codes like "te") ---- */
export const MAX_LANGUAGES = 5;
export const LANGUAGE_OPTIONS = LANGUAGES;
export function normalizeLanguages(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  list.forEach(v => {
    const label = languageLabel(String(v || '').trim());
    if (label && !out.includes(label)) out.push(label);
  });
  return out.slice(0, MAX_LANGUAGES);
}
export const languageFlag = (label) => LANGUAGES.find(l => l.label === label)?.flag || '';

/* ---- Field limits (server: FIELD_LIMITS) ---- */
export const LIMITS = { name: 50, status: 80, bio: 300, opener: 500 };

/* ---- Gender ---- */
export const GENDER_VALUES = ['male', 'female', 'other'];
export const genderLabel = (t, g) => {
  const k = String(g || '').toLowerCase();
  return GENDER_VALUES.includes(k) ? t(`profile.gender.${k}`) : (g || '');
};

/* ---- Dates / numbers ---- */
export function memberSince(lang, createdAt) {
  if (!createdAt) return '';
  try {
    return new Intl.DateTimeFormat(lang || undefined, { month: 'short', year: 'numeric' }).format(new Date(createdAt));
  } catch { return ''; }
}
export function compactNumber(lang, n) {
  try {
    return new Intl.NumberFormat(lang || undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
  } catch { return String(n || 0); }
}
