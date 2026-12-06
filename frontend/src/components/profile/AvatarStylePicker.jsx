import React, { useState } from 'react';
import { ILLUSTRATED_COUNT, getIllustratedTileStyle } from '../../utils/avatar';
import { profileAPI } from '../../api';
import { getGenderAccent, isEarnerGender } from '../../utils/genderAccent';
import styles from './AvatarStylePicker.module.css';

/* Tiny probe that tells us whether the sprite sheet is actually present */
function SpriteProbe({ gender, onLoaded, onFailed }) {
  return (
    <img
      src={`/avatars/${gender}.jpg`}
      style={{ display: 'none', position: 'absolute' }}
      onLoad={onLoaded}
      onError={onFailed}
      alt=""
    />
  );
}

/* Pastel placeholder colours for the 16 tiles when the image isn't loaded */
const TILE_PLACEHOLDERS = [
  '#fde8f0',
  '#fde8d8',
  '#e8f0fd',
  '#e8fde8',
  '#fdf8e8',
  '#f0e8fd',
  '#e8fdfd',
  '#fde8f0',
  '#d8f0e8',
  '#f0fde8',
  '#fde8d8',
  '#e8d8fd',
  '#fde8e8',
  '#e8f0fd',
  '#fdf0e8',
  '#e8fde8',
];

export default function AvatarStylePicker({
  onClose,
  onUploadPhoto,
  onSave,
  gender,
  currentPicture,
}) {
  const [showTiles, setShowTiles] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [spriteStatus, setSpriteStatus] = useState('idle'); // 'idle' | 'loading' | 'ok' | 'missing'

  const isFemale = isEarnerGender(gender);
  const { accent, accentRgb } = getGenderAccent(gender);

  const avatarGender = isFemale ? 'female' : 'male';

  const openTiles = () => {
    setShowTiles(true);
    if (spriteStatus === 'idle') setSpriteStatus('loading');
  };

  const handleSelectIllustrated = async (index) => {
    if (saving) return;
    const key = `illustrated:${avatarGender}:${index}`;
    setSaving(true);
    setSaveError('');
    try {
      await profileAPI.updateProfile({ profile_picture: key });
      onSave?.(key);
    } catch (err) {
      const msg = err?.response?.data?.error || err?.message || 'Failed to save avatar';
      setSaveError(msg);
      setSaving(false);
    }
  };

  return (
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.sheet} onClick={(e) => e.stopPropagation()}>
        <div className={styles.handle} />

        {/* Invisible probe fires when we enter the tile screen */}
        {showTiles && spriteStatus !== 'ok' && (
          <SpriteProbe
            gender={avatarGender}
            onLoaded={() => setSpriteStatus('ok')}
            onFailed={() => setSpriteStatus('missing')}
          />
        )}

        {!showTiles ? (
          /* Main options */
          <>
            <div style={{ padding: '28px 24px 20px', textAlign: 'center' }}>
              <p
                style={{
                  margin: 0,
                  fontSize: 17,
                  fontWeight: 800,
                  letterSpacing: '-0.3px',
                  color: '#0f172a',
                  fontFamily: '"Inter", system-ui, sans-serif',
                }}
              >
                Update profile photo
              </p>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: '#94a3b8', fontWeight: 500 }}>
                Choose how you want to appear
              </p>
            </div>

            <div
              style={{ padding: '0 20px 8px', display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              {/* Upload */}
              <button
                onClick={onUploadPhoto}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 16,
                  padding: '18px 20px',
                  borderRadius: 20,
                  border: 'none',
                  background: 'rgba(99,102,241,0.07)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: '100%',
                  transition: 'background .2s',
                }}
              >
                <span
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    background: 'rgba(99,102,241,0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#6366f1"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 15, fontWeight: 700, color: '#0f172a' }}>
                    Upload photo
                  </span>
                  <span style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                    Choose from your device
                  </span>
                </span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>

              {/* Avatar */}
              <button
                onClick={openTiles}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 16,
                  padding: '18px 20px',
                  borderRadius: 20,
                  border: 'none',
                  background: 'rgba(139,92,246,0.07)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: '100%',
                  transition: 'background .2s',
                }}
              >
                <span
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    background: 'rgba(139,92,246,0.12)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#8b5cf6"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="8" r="4" />
                    <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
                  </svg>
                </span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 15, fontWeight: 700, color: '#0f172a' }}>
                    Choose an avatar
                  </span>
                  <span style={{ display: 'block', fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                    Pick from illustrated styles
                  </span>
                </span>
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>
          </>
        ) : (
          /* Tile picker */
          <>
            {/* Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '18px 20px 14px',
                flexShrink: 0,
              }}
            >
              <button
                onClick={() => setShowTiles(false)}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  border: '1px solid rgba(0,0,0,0.1)',
                  background: 'rgba(0,0,0,0.04)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: '#64748b',
                  flexShrink: 0,
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <div>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    color: '#120f2e',
                    fontFamily: '"Inter", system-ui, sans-serif',
                  }}
                >
                  Choose an avatar
                </div>
                <div style={{ fontSize: 12, color: '#94a3b8', fontWeight: 500, marginTop: 1 }}>
                  {spriteStatus === 'loading' ? 'Loading avatars...' : 'Tap any to apply instantly'}
                </div>
              </div>
            </div>

            {/* Grid */}
            <div style={{ overflowY: 'auto', flex: 1, padding: '0 16px 28px' }}>
              {spriteStatus === 'missing' ? (
                /* Missing file notice */
                <div
                  style={{
                    margin: '8px 0 0',
                    padding: '20px 16px',
                    borderRadius: 16,
                    background: 'rgba(239,68,68,0.07)',
                    border: '1px solid rgba(239,68,68,0.18)',
                    textAlign: 'center',
                  }}
                >
                  <svg
                    width="28"
                    height="28"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#ef4444"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ margin: '0 auto 10px', display: 'block' }}
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#ef4444', marginBottom: 8 }}>
                    Avatar image not found
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: '#64748b',
                      lineHeight: 1.6,
                      fontFamily: '"Inter", system-ui, sans-serif',
                    }}
                  >
                    Save the sprite sheet to:
                    <br />
                    <code
                      style={{
                        fontSize: 11,
                        background: 'rgba(0,0,0,0.06)',
                        padding: '2px 6px',
                        borderRadius: 4,
                        userSelect: 'all',
                      }}
                    >
                      public/avatars/{avatarGender}.jpg
                    </code>
                  </div>
                  <button
                    onClick={() => setSpriteStatus('loading')}
                    style={{
                      marginTop: 14,
                      padding: '8px 20px',
                      borderRadius: 10,
                      background: '#6366f1',
                      color: '#fff',
                      border: 'none',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Retry
                  </button>
                </div>
              ) : (
                /* Illustrated 4x4 grid */
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
                  {Array.from({ length: ILLUSTRATED_COUNT }, (_, i) => {
                    const key = `illustrated:${avatarGender}:${i}`;
                    const isActive = currentPicture === key;
                    const loaded = spriteStatus === 'ok';
                    const tileStyle = loaded ? getIllustratedTileStyle(i, 72, avatarGender) : {};

                    return (
                      <button
                        key={i}
                        onClick={() => loaded && handleSelectIllustrated(i)}
                        disabled={saving || !loaded}
                        style={{
                          padding: 0,
                          border: 'none',
                          background: 'none',
                          cursor: saving || !loaded ? 'default' : 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 5,
                          opacity: saving ? 0.6 : 1,
                          transition: 'opacity 0.2s, transform 0.15s',
                        }}
                      >
                        <div
                          style={{
                            borderRadius: 14,
                            overflow: 'hidden',
                            boxShadow: isActive
                              ? `0 0 0 3px ${accent}, 0 4px 16px rgba(${accentRgb},0.4)`
                              : '0 2px 8px rgba(0,0,0,0.1)',
                            transition: 'box-shadow 0.2s',
                            lineHeight: 0,
                          }}
                        >
                          <div
                            style={{
                              width: 72,
                              height: 72,
                              borderRadius: 14,
                              background: loaded
                                ? undefined
                                : TILE_PLACEHOLDERS[i % TILE_PLACEHOLDERS.length],
                              ...tileStyle,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {!loaded && (
                              <div
                                style={{
                                  width: 20,
                                  height: 20,
                                  borderRadius: '50%',
                                  border: '2px solid rgba(0,0,0,0.12)',
                                  borderTopColor: accent,
                                  animation: 'spin 0.8s linear infinite',
                                }}
                              />
                            )}
                          </div>
                        </div>
                        {isActive && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              color: accent,
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                            }}
                          >
                            Active
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {saving && (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '16px 0 0',
                    fontSize: 13,
                    color: '#94a3b8',
                    fontWeight: 500,
                  }}
                >
                  Saving...
                </div>
              )}

              {saveError && (
                <div
                  style={{
                    margin: '12px 0 0',
                    padding: '10px 14px',
                    borderRadius: 10,
                    background: 'rgba(239,68,68,0.08)',
                    border: '1px solid rgba(239,68,68,0.2)',
                    fontSize: 12,
                    color: '#ef4444',
                    fontWeight: 500,
                    textAlign: 'center',
                  }}
                >
                  {saveError}
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Spinner keyframe */}
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
