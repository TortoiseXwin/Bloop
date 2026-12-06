import React from 'react';
import ReactDOM from 'react-dom';

export function BottomSheet({ open, onClose, title, children, darkMode }) {
  if (!open) return null;
  const sheetBg = darkMode ? '#121218' : '#fff';
  const overlayBg = 'rgba(0,0,0,0.45)';
  return ReactDOM.createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 99999, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
      {/* Backdrop */}
      <div
        onPointerDown={onClose}
        style={{ position: 'absolute', inset: 0, background: overlayBg, backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)' }}
      />
      {/* Sheet */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          background: sheetBg,
          borderRadius: '20px 20px 0 0',
          maxHeight: '80dvh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 -8px 40px rgba(0,0,0,0.25)',
          animation: 'bs-slide-up 0.28s cubic-bezier(0.22,1,0.36,1) both',
          paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
          fontFamily: '"Inter", system-ui, -apple-system, sans-serif',
        }}
      >
        {/* Handle */}
        <div style={{ display: 'flex', justifyContent: 'center', padding: '12px 0 4px' }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)' }} />
        </div>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 20px 12px' }}>
          <span style={{ fontSize: 16, fontWeight: 700, color: darkMode ? '#f1f5f9' : '#0f172a', letterSpacing: '-0.02em' }}>
            {title}
          </span>
          <button
            onPointerDown={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, display: 'flex', color: darkMode ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.35)' }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        {children}
      </div>
      <style>{`@keyframes bs-slide-up { from { transform: translateY(100%); opacity: 0.6; } to { transform: translateY(0); opacity: 1; } }`}</style>
    </div>,
    document.body
  );
}

export default BottomSheet;
