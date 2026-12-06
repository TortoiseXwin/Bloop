import React from 'react';

function VibeGrid({ opts, value, onChange, darkMode, subText, inputBg, inputBorder, ff }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1fr 1fr',
        gridTemplateRows: '1fr 1fr',
        gap: 12,
        height: '100%',
      }}
    >
      {opts.map(({ value: v, icon, desc }) => {
        const sel = value === v;
        return (
          <button
            key={v}
            type="button"
            onClick={() => onChange(v)}
            style={{
              position: 'relative',
              overflow: 'hidden',
              borderRadius: 22,
              cursor: 'pointer',
              border: sel ? '2px solid transparent' : `1.5px solid ${inputBorder}`,
              background: sel
                ? darkMode
                  ? 'linear-gradient(145deg, #4338ca 0%, #7c3aed 100%)'
                  : 'linear-gradient(145deg, #6366f1 0%, #8b5cf6 100%)'
                : inputBg,
              boxShadow: sel
                ? darkMode
                  ? '0 10px 36px rgba(99,102,241,0.55), inset 0 1px 0 rgba(255,255,255,0.12)'
                  : '0 10px 36px rgba(99,102,241,0.30), inset 0 1px 0 rgba(255,255,255,0.5)'
                : darkMode
                ? '0 2px 12px rgba(0,0,0,0.25), inset 0 1px 0 rgba(255,255,255,0.04)'
                : '0 2px 12px rgba(0,0,0,0.06), inset 0 1px 0 rgba(255,255,255,0.8)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0,
              padding: '0 16px',
              fontFamily: ff,
              WebkitTapHighlightColor: 'transparent',
              transition: 'all 0.22s cubic-bezier(0.22,1,0.36,1)',
              transform: sel ? 'scale(1.025)' : 'scale(1)',
            }}
          >
            {sel && (
              <div
                style={{
                  position: 'absolute',
                  top: -20,
                  right: -20,
                  width: 80,
                  height: 80,
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,0.12)',
                  pointerEvents: 'none',
                }}
              />
            )}
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 18,
                marginBottom: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: sel
                  ? 'rgba(255,255,255,0.20)'
                  : darkMode
                  ? 'rgba(255,255,255,0.06)'
                  : 'rgba(99,102,241,0.08)',
                boxShadow: sel ? 'inset 0 1px 0 rgba(255,255,255,0.25)' : 'none',
                transition: 'background 0.22s',
                flexShrink: 0,
              }}
            >
              {icon(28, sel ? '#fff' : darkMode ? 'rgba(160,160,200,0.85)' : '#6366f1')}
            </div>
            <span
              style={{
                fontSize: 15,
                fontWeight: 800,
                letterSpacing: '-0.3px',
                color: sel ? '#fff' : darkMode ? 'rgba(255,255,255,0.9)' : '#1e1b4b',
                marginBottom: 5,
              }}
            >
              {v}
            </span>
            <span
              style={{
                fontSize: 11.5,
                lineHeight: 1.4,
                textAlign: 'center',
                color: sel ? 'rgba(255,255,255,0.72)' : subText,
                fontWeight: 400,
                maxWidth: 110,
              }}
            >
              {desc}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default VibeGrid;
