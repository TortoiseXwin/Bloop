import { createContext, useContext, useReducer, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

const ToastContext = createContext(null);

const MAX_TOASTS = 5;

function reducer(state, action) {
  switch (action.type) {
    case 'ADD':
      return [...state.slice(-(MAX_TOASTS - 1)), action.toast];
    case 'REMOVE':
      return state.filter((t) => t.id !== action.id);
    default:
      return state;
  }
}

export function ToastProvider({ children }) {
  const [toasts, dispatch] = useReducer(reducer, []);
  const idRef = useRef(0);

  const addToast = useCallback(({ message, type = 'info', duration }) => {
    const id = ++idRef.current;
    const ms = duration ?? (type === 'error' ? 6000 : 4000);
    dispatch({ type: 'ADD', toast: { id, message, type } });
    if (ms > 0) {
      setTimeout(() => dispatch({ type: 'REMOVE', id }), ms);
    }
    return id;
  }, []);

  const removeToast = useCallback((id) => dispatch({ type: 'REMOVE', id }), []);

  const toast = {
    success: (msg, opts) => addToast({ message: msg, type: 'success', ...opts }),
    error: (msg, opts) => addToast({ message: msg, type: 'error', ...opts }),
    warning: (msg, opts) => addToast({ message: msg, type: 'warning', ...opts }),
    info: (msg, opts) => addToast({ message: msg, type: 'info', ...opts }),
    coin: (msg, opts) => addToast({ message: msg, type: 'coin', ...opts }),
  };

  return (
    <ToastContext.Provider value={{ toast, removeToast }}>
      {children}
      <ToastContainer toasts={toasts} removeToast={removeToast} />
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx.toast;
}

// ─── Inline Toast container & items ───────────────────────────────────────────

const CONFIGS = {
  success: {
    accent: '#10b981',
    glow: 'rgba(16,185,129,0.22)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="8" fill="rgba(255,255,255,0.18)" />
        <path
          d="M4.5 8l2.5 2.5 4.5-5"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  error: {
    accent: '#f43f5e',
    glow: 'rgba(244,63,94,0.22)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="8" fill="rgba(255,255,255,0.18)" />
        <path d="M8 4.5v4M8 10.5v1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  warning: {
    accent: '#f59e0b',
    glow: 'rgba(245,158,11,0.22)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="8" fill="rgba(255,255,255,0.18)" />
        <path d="M8 4.5v4M8 10.5v1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  info: {
    accent: '#7c3aed',
    glow: 'rgba(124,58,237,0.22)',
    icon: (
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <circle cx="8" cy="8" r="8" fill="rgba(255,255,255,0.18)" />
        <path d="M8 7v5M8 4.5v1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },
  coin: {
    accent: '#f59e0b',
    glow: 'rgba(245,158,11,0.22)',
    icon: <span style={{ fontSize: 13 }}>🪙</span>,
  },
};

const toastVariants = {
  initial: { opacity: 0, y: 12, scale: 0.95 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring', stiffness: 440, damping: 28 },
  },
  exit: { opacity: 0, y: -6, scale: 0.94, transition: { duration: 0.14, ease: 'easeIn' } },
};

function ToastContainer({ toasts, removeToast }) {
  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      style={{
        position: 'fixed',
        top: '72px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '8px',
        pointerEvents: 'none',
        width: '100%',
        maxWidth: '380px',
        padding: '0 16px',
        boxSizing: 'border-box',
      }}
    >
      <AnimatePresence mode="sync" initial={false}>
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onRemove={removeToast} />
        ))}
      </AnimatePresence>
    </div>
  );
}

function ToastItem({ toast, onRemove }) {
  const cfg = CONFIGS[toast.type] || CONFIGS.info;
  return (
    <motion.div
      layout
      role="alert"
      onClick={() => onRemove(toast.id)}
      variants={toastVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      style={{
        pointerEvents: 'all',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        padding: '0',
        borderRadius: '14px',
        overflow: 'hidden',
        background: 'var(--bg-card, #1a1a2e)',
        boxShadow: `0 6px 24px ${cfg.glow}, 0 1px 4px rgba(0,0,0,0.18)`,
        border: '1px solid rgba(255,255,255,0.07)',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* Colored left bar + icon */}
      <div
        style={{
          width: 46,
          alignSelf: 'stretch',
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: cfg.accent,
        }}
      >
        {cfg.icon}
      </div>
      {/* Message */}
      <span
        style={{
          flex: 1,
          color: 'var(--text-primary, #f1f5f9)',
          fontFamily: 'var(--font-body, Nunito, sans-serif)',
          fontSize: '13px',
          fontWeight: 600,
          lineHeight: 1.45,
          padding: '12px 4px',
        }}
      >
        {toast.message}
      </span>
      {/* Dismiss */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onRemove(toast.id);
        }}
        style={{
          flexShrink: 0,
          marginRight: 10,
          width: 24,
          height: 24,
          borderRadius: '50%',
          border: 'none',
          background: 'rgba(255,255,255,0.08)',
          color: 'rgba(255,255,255,0.45)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 10,
          fontWeight: 700,
          padding: 0,
        }}
        aria-label="Dismiss"
      >
        ✕
      </button>
    </motion.div>
  );
}
