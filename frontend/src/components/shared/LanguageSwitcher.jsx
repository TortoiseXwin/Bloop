import React, { useState, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { setUserLanguage } from '../../i18n/index.js';
import { AVAILABLE_LANGUAGES, getShortLabel, getLang } from '../../i18n/languages.js';

export default function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  const current = getLang(i18n.resolvedLanguage);

  useEffect(() => {
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const changeLanguage = (code) => {
    setUserLanguage(code);
    setOpen(false);
  };

  return (
    <div ref={ref} style={{ position: 'relative', flexShrink: 0 }}>
      <button
        onClick={() => setOpen(v => !v)}
        title={t('nav.changeLanguage')}
        aria-haspopup="listbox"
        aria-expanded={open}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          padding: '5px 9px',
          borderRadius: 999,
          border: '1px solid var(--border-color)',
          background: open ? 'var(--bg-hover)' : 'transparent',
          cursor: 'pointer',
          fontSize: 13,
          fontWeight: 700,
          fontFamily: 'var(--font-heading)',
          color: 'var(--text-secondary)',
          transition: 'all 0.15s',
          userSelect: 'none',
        }}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={e => {
          if (!open) e.currentTarget.style.background = 'transparent';
        }}
      >
        <span>{current.flag}</span>
        <span>{getShortLabel(current)}</span>
        <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
          <polyline points={open ? '18 15 12 9 6 15' : '6 9 12 15 18 9'} />
        </svg>
      </button>

      {open && (
        <div
          className="animate-scale-in"
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            minWidth: 180,
            maxHeight: 360,
            overflowY: 'auto',
            border: '1px solid var(--border-color)',
            borderRadius: 12,
            boxShadow: 'var(--shadow-modal)',
            background: 'var(--bg-modal)',
            overflow: 'hidden',
            zIndex: 9999,
          }}
        >
          {AVAILABLE_LANGUAGES.map(lang => {
            const isActive = lang.code === current.code;
            return (
              <button
                key={lang.code}
                onClick={() => changeLanguage(lang.code)}
                role="option"
                aria-selected={isActive}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '10px 14px',
                  border: 'none',
                  background: isActive ? 'var(--bg-card-alt)' : 'transparent',
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background 0.12s',
                }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
                onMouseLeave={e =>
                  (e.currentTarget.style.background = isActive ? 'var(--bg-card-alt)' : 'transparent')
                }
              >
                <span style={{ fontSize: 18 }}>{lang.flag}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontFamily: 'var(--font-heading)',
                      fontWeight: 600,
                      fontSize: 13,
                      color: 'var(--text-primary)',
                    }}
                  >
                    {lang.native}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{lang.name}</div>
                </div>
                {isActive && (
                  <svg
                    width={14}
                    height={14}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#6366f1"
                    strokeWidth={2.5}
                    style={{ flexShrink: 0 }}
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
