import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../../context/ThemeContext';
import i18n, { setUserLanguage } from '../../i18n/index.js';
import { useTranslation } from 'react-i18next';
import { AVAILABLE_LANGUAGES } from '../../i18n/languages.js';

export default function LanguagePage() {
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [selected, setSelected] = useState(i18n.resolvedLanguage || 'en');

  const bg      = darkMode ? '#0f0f1a' : '#f4f5f9';
  const cardBg  = darkMode ? '#1a1a2e' : '#ffffff';
  const text    = darkMode ? '#f1f1fa' : '#1a1a2e';
  const subText = darkMode ? 'rgba(255,255,255,0.45)' : '#6b7280';
  const border  = darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.08)';
  const primary = '#6366f1';

  const idleWatermark = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(99,102,241,0.1)';
  const idleRadioBorder = darkMode ? 'rgba(255,255,255,0.3)' : border;

  const handleSave = () => {
    setUserLanguage(selected);
    navigate(-1);
  };

  return (
    <div style={{ minHeight: 'calc(100vh - 64px)', background: bg, display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '18px 20px 14px',
        background: cardBg,
        borderBottom: `1px solid ${border}`,
        flexShrink: 0,
      }}>
        <button onClick={() => navigate(-1)} aria-label={t('language.title')} style={{
          width: 36, height: 36, borderRadius: 10,
          background: 'transparent', border: 'none',
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: text,
        }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <span style={{ fontSize: 16, fontWeight: 700, color: text, lineHeight: 1.3 }}>
          {t('language.title')}
        </span>
      </div>

      {/* Grid */}
      <div style={{
        flex: 1, overflow: 'auto',
        padding: '20px 16px',
        display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12,
      }}>
        {AVAILABLE_LANGUAGES.map(lang => {
          const isSelected = selected === lang.code;
          return (
            <button
              key={lang.code}
              onClick={() => setSelected(lang.code)}
              style={{
                position: 'relative', overflow: 'hidden',
                borderRadius: 14, padding: '16px 14px',
                border: `2px solid ${isSelected ? primary : border}`,
                background: isSelected ? primary : cardBg,
                cursor: 'pointer', textAlign: 'left',
                transition: 'all 0.2s',
                boxShadow: isSelected ? `0 4px 16px ${primary}44` : 'none',
              }}
            >
              {/* Watermark character */}
              <span style={{
                position: 'absolute', right: 6, bottom: -4,
                fontSize: 52, fontWeight: 700, lineHeight: 1,
                color: isSelected ? 'rgba(255,255,255,0.15)' : idleWatermark,
                pointerEvents: 'none', userSelect: 'none',
              }}>{lang.mark}</span>

              {/* Radio + label */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                <div style={{
                  width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
                  border: `2px solid ${isSelected ? '#fff' : idleRadioBorder}`,
                  background: isSelected ? '#fff' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 0.2s',
                }}>
                  {isSelected && (
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: primary }} />
                  )}
                </div>
                <span style={{
                  fontSize: 15, fontWeight: 700,
                  color: isSelected ? '#fff' : text,
                }}>{lang.name}</span>
              </div>
              <div style={{
                fontSize: 13, fontWeight: 500, paddingLeft: 28,
                color: isSelected ? 'rgba(255,255,255,0.75)' : subText,
              }}>{lang.native}</div>
            </button>
          );
        })}
      </div>

      {/* Save button */}
      <div style={{ padding: '12px 16px 24px', background: bg, flexShrink: 0 }}>
        <button onClick={handleSave} style={{
          width: '100%', padding: '15px', borderRadius: 50,
          border: 'none', cursor: 'pointer',
          background: primary,
          color: '#fff', fontSize: 15, fontWeight: 700,
          boxShadow: `0 4px 16px ${primary}44`,
          transition: 'all 0.2s',
        }}>{t('profile.saveChanges')}</button>
      </div>
    </div>
  );
}
