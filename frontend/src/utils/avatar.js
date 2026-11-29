import React from 'react';
import BoringAvatar from 'boring-avatars';

export const BORING_COLORS = ['#6366f1', '#7c3aed', '#a855f7', '#ec4899', '#f59e0b'];

export function isBoringSeed(pic) {
  return typeof pic === 'string' && pic.startsWith('boring:');
}

export function getBoringSeedFromPic(pic) {
  return isBoringSeed(pic) ? pic.slice(7) : null;
}

// -- Illustrated sprite-sheet avatars --------------------------------------------------
// Stored as "illustrated:female:N" (N = 0-15, left-to-right, top-to-bottom).
// Sprite sheet: 4 cols × 4 rows at /avatars/female.jpg
export const ILLUSTRATED_COLS = 4;
export const ILLUSTRATED_ROWS = 4;
export const ILLUSTRATED_COUNT = ILLUSTRATED_COLS * ILLUSTRATED_ROWS; // 16

export function isIllustratedAvatar(pic) {
  return typeof pic === 'string' && pic.startsWith('illustrated:');
}

// Returns { gender: 'female', index: N } or null.
export function getIllustratedAvatarData(pic) {
  if (!isIllustratedAvatar(pic)) return null;
  const parts = pic.split(':'); // ['illustrated', 'female', '3']
  if (parts.length < 3) return null;
  const index = parseInt(parts[2], 10);
  if (isNaN(index) || index < 0 || index >= ILLUSTRATED_COUNT) return null;
  return { gender: parts[1], index };
}

// Returns an inline-style object that crops the correct tile from the sprite sheet.
// Apply to a div with width/height = sizePx and overflow: hidden.
export function getIllustratedTileStyle(index, sizePx, gender = 'female') {
  const col = index % ILLUSTRATED_COLS;
  const row = Math.floor(index / ILLUSTRATED_COLS);
  const xPct = col === 0 ? 0 : (col / (ILLUSTRATED_COLS - 1)) * 100;
  const yPct = row === 0 ? 0 : (row / (ILLUSTRATED_ROWS - 1)) * 100;
  return {
    backgroundImage:    `url('/avatars/${gender}.jpg')`,
    backgroundSize:     `${ILLUSTRATED_COLS * 100}% ${ILLUSTRATED_ROWS * 100}%`,
    backgroundPosition: `${xPct}% ${yPct}%`,
    backgroundRepeat:   'no-repeat',
    width: sizePx,
    height: sizePx,
  };
}

// Returns the real photo URL for a user, or null if they have no photo.
// Discards legacy "dicebear:<style>", in-app "boring:<seed>", and "illustrated:<gender>:<N>" strings.
export function getAvatarUrl(user) {
  if (!user) return null;
  const pic = user.profile_picture;
  if (!pic || pic.startsWith('dicebear:') || pic.startsWith('boring:') || pic.startsWith('illustrated:')) return null;
  return pic;
}

// Returns a JSX element — use for anonymous/decorative avatars (no external API calls)
export function getBoringAvatar(seed, size = 40, variant = 'marble') {
  return React.createElement(BoringAvatar, {
    size,
    name: String(seed),
    variant,
    colors: BORING_COLORS,
  });
}

// Ghost mode: seeded from a random string, not from real userId
export function getAnonymousAvatar(seed, size = 40) {
  return getBoringAvatar(seed || 'anonymous', size, 'marble');
}