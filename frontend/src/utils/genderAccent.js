// Gender-adaptive accent shared by profile screens.
const ACCENTS = {
  female: {
    accent: '#ec4899', accentRgb: '236,72,153',
    ring: 'linear-gradient(135deg, #ec4899, #f472b6, #be185d, #ec4899)',
    bannerLight: 'linear-gradient(135deg, #fce7f3 0%, #f9a8d4 50%, #fbcfe8 100%)',
    bannerDark: 'linear-gradient(135deg, #6d1038 0%, #9e1a52 50%, #5a0c2e 100%)',
  },
  male: {
    accent: '#6366f1', accentRgb: '99,102,241',
    ring: 'linear-gradient(135deg, #6366f1, #818cf8, #4f46e5, #6366f1)',
    bannerLight: 'linear-gradient(135deg, #e0e7ff 0%, #a5b4fc 50%, #c7d2fe 100%)',
    bannerDark: 'linear-gradient(135deg, #1e2060 0%, #2d31a6 50%, #181a58 100%)',
  },
  other: {
    accent: '#8b5cf6', accentRgb: '139,92,246',
    ring: 'linear-gradient(135deg, #8b5cf6, #a78bfa, #7c3aed, #8b5cf6)',
    bannerLight: 'linear-gradient(135deg, #ede9fe 0%, #c4b5fd 50%, #ddd6fe 100%)',
    bannerDark: 'linear-gradient(135deg, #2d1760 0%, #4a27a0 50%, #251258 100%)',
  },
};

export const PREMIUM_RING = 'linear-gradient(135deg, #d4a84f, #e8c77a, #c79236, #b67f25)';

export function genderKey(gender) {
  const g = (gender || '').toLowerCase();
  if (g === 'female' || g === 'woman') return 'female';
  if (g === 'male' || g === 'man') return 'male';
  return 'other';
}

export function getGenderAccent(gender, darkMode = false) {
  const a = ACCENTS[genderKey(gender)];
  return { ...a, banner: darkMode ? a.bannerDark : a.bannerLight };
}

export const isEarnerGender = (gender) => genderKey(gender) === 'female';