import { describe, it, expect } from 'vitest';
import { getAvatarUrl, isBoringSeed, isIllustratedAvatar } from './avatar';

describe('getAvatarUrl', () => {
  it('returns null for null user', () => {
    expect(getAvatarUrl(null)).toBeNull();
  });

  it('returns null when profile_picture is null', () => {
    expect(getAvatarUrl({ profile_picture: null })).toBeNull();
  });

  it('returns null for boring: prefix', () => {
    expect(getAvatarUrl({ profile_picture: 'boring:abc123' })).toBeNull();
  });

  it('returns null for dicebear: prefix', () => {
    expect(getAvatarUrl({ profile_picture: 'dicebear:marble/seed' })).toBeNull();
  });

  it('returns null for illustrated: prefix', () => {
    expect(getAvatarUrl({ profile_picture: 'illustrated:0' })).toBeNull();
  });

  it('returns the URL for a real photo URL', () => {
    const url = 'https://cdn.example.com/photo.jpg';
    expect(getAvatarUrl({ profile_picture: url })).toBe(url);
  });
});

describe('isBoringSeed', () => {
  it('returns true for boring: prefix', () => {
    expect(isBoringSeed('boring:abc')).toBe(true);
  });

  it('returns false for a real URL', () => {
    expect(isBoringSeed('https://cdn.example.com/photo.jpg')).toBe(false);
  });
});

describe('isIllustratedAvatar', () => {
  it('returns true for illustrated: prefix', () => {
    expect(isIllustratedAvatar('illustrated:3')).toBe(true);
  });

  it('returns false for null', () => {
    expect(isIllustratedAvatar(null)).toBe(false);
  });
});