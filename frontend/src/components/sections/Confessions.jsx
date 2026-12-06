import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { confessionsAPI } from '../../api';
import SmartAdSlot from '../shared/SmartAdSlot';
import { useTheme } from '../../context/ThemeContext';
import { useWindowWidth } from '../../hooks/useWindowWidth';

/* ====================== Constants ====================== */
const CATEGORIES = [
  // Core relatable tags
  { key: 'all', label: 'All' },
  { key: 'relationships', label: 'Relationships' },
  { key: 'family', label: 'Family' },
  { key: 'work-school', label: 'Work / School' },
  { key: 'mental-health', label: 'Mental Health' },
  { key: 'identity', label: 'Identity' },
  { key: 'regret', label: 'Regret' },
  { key: 'secrets', label: 'Secrets' },
  { key: 'funny-awkward', label: 'Funny / Awkward' },
  { key: 'wins-nobody-knows', label: 'Wins Nobody Knows About' },
  { key: 'unpopular-opinions', label: 'Unpopular Opinions' },

  // Emotion-based tags
  { key: 'guilty', label: 'Guilty' },
  { key: 'relieved', label: 'Relieved' },
  { key: 'anxious', label: 'Anxious' },
  { key: 'hopeful', label: 'Hopeful' },
  { key: 'heartbroken', label: 'Heartbroken' },
  { key: 'conflicted', label: 'Conflicted' },

  // Situational tags
  { key: 'need-advice', label: 'Need advice' },
  { key: 'just-venting', label: 'Just venting' },
  { key: 'looking-for-support', label: 'Looking for support' },
  { key: 'plot-twist', label: 'Plot twist' },
  { key: 'i-can-laugh-now', label: 'I can laugh now' },
];

const SORT_OPTIONS = [
  { key: 'recent', label: 'Recent' },
  { key: 'trending', label: 'Trending' },
  { key: 'top', label: 'Top Voted' },
  { key: 'most-commented', label: 'Most Discussed' },
];

const CAT_COLORS = {
  relationships: '#ec4899', family: '#f59e0b', 'work-school': '#06b6d4',
  'mental-health': '#8b5cf6', identity: '#10b981', regret: '#ef4444',
  secrets: '#6366f1', 'funny-awkward': '#f97316', 'wins-nobody-knows': '#10b981',
  'unpopular-opinions': '#f59e0b', guilty: '#dc2626', relieved: '#34d399',
  anxious: '#a78bfa', hopeful: '#fbbf24', heartbroken: '#f43f5e',
  conflicted: '#818cf8', 'need-advice': '#06b6d4', 'just-venting': '#a78bfa',
  'looking-for-support': '#10b981', 'plot-twist': '#ec4899', 'i-can-laugh-now': '#f97316',
};

const AVATAR_GRADIENTS = [
  ['#6366f1', '#8b5cf6'], ['#ec4899', '#8b5cf6'], ['#f97316', '#f59e0b'],
  ['#06b6d4', '#6366f1'], ['#10b981', '#06b6d4'], ['#8b5cf6', '#ec4899'],
  ['#f43f5e', '#f97316'], ['#a78bfa', '#6366f1'],
];
const AVATAR_ICONS = ['🔒', '✦', '◈', '∞', '❋', '◆', '○', '✿'];

const ACCENT = '#6366f1';
const FOLD_THRESHOLD = 180;
const GUEST_SESSION_KEY = 'bloop_guest_session';

/* ====================== Helpers ====================== */
const pick = (cond, a, b) => (cond ? a : b);

function getAvatarStyle(id) {
  const n = typeof id === 'number'
    ? id
    : String(id).split('').reduce((a, c) => a + (c.codePointAt(0) ?? 0), 0);
  const g = AVATAR_GRADIENTS[n % AVATAR_GRADIENTS.length];
  return { gradient: `linear-gradient(135deg, ${g[0]}, ${g[1]})`, icon: AVATAR_ICONS[n % AVATAR_ICONS.length] };
}

const TIME_STEPS = [
  { limit: 60, div: 1, unit: 's' },
  { limit: 3600, div: 60, unit: 'm' },
  { limit: 86400, div: 3600, unit: 'h' },
  { limit: 604800, div: 86400, unit: 'd' },
];

function timeAgo(dateString) {
  const date = new Date(dateString);
  const seconds = Math.floor((Date.now() - date) / 1000);
  if (seconds < 60) return 'just now';
  const step = TIME_STEPS.find((s) => seconds < s.limit);
  if (!step) return date.toLocaleDateString();
  return `${Math.floor(seconds / step.div)}${step.unit} ago`;
}

function getGuestSessionId() {
  let id = localStorage.getItem(GUEST_SESSION_KEY);
  if (!id) {
    id = `guest_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem(GUEST_SESSION_KEY, id);
  }
  return id;
}

/** Shared SVG wrapper: decorative icons are hidden from assistive tech. */
function Icon({ size = 14, strokeWidth = 2.5, children, style }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      style={style}
    >
      {children}
    </svg>
  );
}

const CloseIcon = ({ size = 13 }) => (
  <Icon size={size}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </Icon>
);

/** Backdrop: closes when the backdrop itself is clicked; Escape handled by parent/dialog. */
function Backdrop({ onClose, align = 'center', background = 'rgba(0,0,0,0.55)', zIndex = 10000, children }) {
  return (
    <div
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex, background, backdropFilter: 'blur(10px)',
        display: 'flex', alignItems: align === 'bottom' ? 'flex-end' : 'center', justifyContent: 'center',
        padding: align === 'bottom' ? 0 : 16, animation: 'fadeIn 0.15s ease',
      }}
    >
      {children}
    </div>
  );
}

/* ====================== Compose Modal ====================== */
function getComposeTheme(darkMode) {
  return {
    bg: pick(darkMode, '#13131f', '#fff'),
    tc: pick(darkMode, '#e2e8f0', '#1a1a2e'),
    sub: pick(darkMode, 'rgba(226,232,240,0.5)', 'rgba(0,0,0,0.42)'),
    ibg: pick(darkMode, 'rgba(255,255,255,0.05)', 'rgba(0,0,0,0.03)'),
    bd: pick(darkMode, 'rgba(255,255,255,0.1)', 'rgba(0,0,0,0.09)'),
  };
}

function CategoryChips({ category, setCategory, theme }) {
  const { sub, bd } = theme;
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: sub, marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>
        Category
      </div>
      <div style={{ display: 'flex', gap: 6, overflow: 'auto', paddingBottom: 4, scrollbarWidth: 'none' }}>
        {CATEGORIES.filter((c) => c.key !== 'all').map((cat) => {
          const dotColor = CAT_COLORS[cat.key] || ACCENT;
          const active = category === cat.key;
          return (
            <button
              type="button"
              key={cat.key}
              onClick={() => setCategory(cat.key)}
              style={{
                padding: '5px 13px', borderRadius: 999, flexShrink: 0,
                border: active ? `1.5px solid ${ACCENT}` : `1px solid ${bd}`,
                background: active ? 'rgba(99,102,241,0.12)' : 'transparent',
                color: active ? ACCENT : sub, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                transition: 'all 0.15s', whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 5,
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: dotColor, flexShrink: 0, display: 'inline-block' }} />
              {cat.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TagEditor({ tags, tagInput, setTagInput, addTag, removeTag, showTags, setShowTags, theme }) {
  const { tc, sub, ibg, bd } = theme;
  const label = `${showTags ? 'Hide tags' : 'Add tags (optional)'}${tags.length > 0 ? ` · ${tags.length}` : ''}`;
  return (
    <div style={{ marginTop: 10 }}>
      <button
        type="button"
        onClick={() => setShowTags((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 600, color: sub, padding: 0 }}
      >
        <Icon size={12} style={{ transition: 'transform 0.25s', transform: showTags ? 'rotate(45deg)' : 'none' }}>
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </Icon>
        {label}
      </button>
      {showTags && (
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              value={tagInput}
              aria-label="Tag name"
              onChange={(e) => setTagInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
              placeholder="tag name, press Enter"
              disabled={tags.length >= 5}
              style={{ flex: 1, padding: '8px 11px', borderRadius: 8, border: `1px solid ${bd}`, background: ibg, color: tc, fontSize: 12, outline: 'none', fontFamily: 'inherit' }}
            />
            <button
              type="button"
              onClick={addTag}
              disabled={!tagInput.trim() || tags.length >= 5}
              style={{ padding: '8px 12px', borderRadius: 8, border: `1px solid ${bd}`, background: 'transparent', color: tc, cursor: 'pointer' }}
            >
              Add
            </button>
          </div>
          {tags.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
              {tags.map((tag) => (
                <span key={tag} style={{ padding: '3px 8px', borderRadius: 8, background: 'rgba(99,102,241,0.1)', color: ACCENT, fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}>
                  #{tag}
                  <button
                    type="button"
                    aria-label={`Remove tag ${tag}`}
                    onClick={() => removeTag(tag)}
                    style={{ border: 'none', background: 'none', cursor: 'pointer', color: ACCENT, fontSize: 13, padding: 0, lineHeight: 1 }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ComposeFooter({ theme, content, sourceTag, canSubmit, isSubmitting, onSubmit }) {
  const { sub, ibg, bd } = theme;
  const words = content.trim().split(/\s+/).filter(Boolean).length;
  const kbd = { padding: '1px 5px', borderRadius: 4, border: `1px solid ${bd}`, fontSize: 10, background: ibg, color: sub };
  let label = 'Post Anonymously';
  if (isSubmitting) label = 'Posting...';

  return (
    <div style={{ padding: '10px 18px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 11, color: sub }}>🔒 Anonymous</span>
        {sourceTag && (
          <span style={{ fontSize: 10, fontWeight: 700, color: ACCENT, background: 'rgba(99,102,241,0.1)', padding: '2px 7px', borderRadius: 5 }}>
            via companion
          </span>
        )}
        {content.trim().length > 0 && <span style={{ fontSize: 11, color: sub }}>{words}w</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 11, color: sub, display: 'flex', alignItems: 'center', gap: 4 }}>
          <kbd style={kbd}>Ctrl</kbd>
          <kbd style={kbd}>↵</kbd>
        </span>
        <button
          type="button"
          onClick={onSubmit}
          disabled={!canSubmit || isSubmitting}
          style={{
            padding: '9px 20px', borderRadius: 10, border: 'none',
            background: pick(canSubmit, `linear-gradient(135deg, ${ACCENT}, #8b5cf6)`, ibg),
            color: pick(canSubmit, '#fff', sub), fontSize: 13, fontWeight: 700,
            cursor: pick(canSubmit, 'pointer', 'default'), transition: 'all 0.2s',
            opacity: pick(isSubmitting, 0.7, 1),
            boxShadow: pick(canSubmit, '0 4px 14px rgba(99,102,241,0.35)', 'none'),
          }}
        >
          {label}
        </button>
      </div>
    </div>
  );
}

function ComposeModal({ darkMode, onClose, onSubmit, isSubmitting, sourceTag, postError }) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('relationships');
  const [tagInput, setTagInput] = useState('');
  const [tags, setTags] = useState([]);
  const [showTags, setShowTags] = useState(false);
  const contentRef = useRef(null);

  useEffect(() => {
    contentRef.current?.focus();
    const handleEsc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [onClose]);

  const addTag = () => {
    const t = tagInput.trim().toLowerCase();
    if (t && !tags.includes(t) && tags.length < 5) {
      setTags([...tags, t]);
      setTagInput('');
    }
  };
  const removeTag = (tag) => setTags(tags.filter((t) => t !== tag));
  const canSubmit = title.trim().length >= 3 && content.trim().length >= 10;
  const handleSubmit = () => {
    if (!canSubmit) return;
    onSubmit({ title: title.trim(), content: content.trim(), category, tags });
  };

  const theme = getComposeTheme(darkMode);
  const { bg, tc, sub, ibg, bd } = theme;
  const titleOk = title.trim().length >= 3;
  const contentBorder = pick(content.length > 0, ACCENT, bd);

  return (
    <Backdrop onClose={onClose} background="rgba(0,0,0,0.65)">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New confession"
        style={{ background: bg, borderRadius: 20, width: '100%', maxWidth: 520, boxShadow: '0 32px 80px rgba(0,0,0,0.35)', overflow: 'hidden', animation: 'slideUp 0.25s ease' }}
      >
        {/* Header */}
        <div style={{ padding: '14px 18px 12px', borderBottom: `1px solid ${bd}`, display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 32, height: 32, borderRadius: 10, background: 'rgba(99,102,241,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: ACCENT }}>
            <Icon size={15}>
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </Icon>
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 800, color: tc, lineHeight: 1 }}>New Confession</div>
            <div style={{ fontSize: 11, color: sub, marginTop: 2 }}>A hidden name does not guarantee anonymity. Avoid identifying details.</div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: ibg, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: sub, flexShrink: 0 }}
          >
            <CloseIcon />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '14px 18px 10px' }}>
          <input
            value={title}
            aria-label="Title"
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Give your confession a title..."
            maxLength={200}
            style={{
              width: '100%', padding: '10px 12px', borderRadius: 10,
              border: `1.5px solid ${pick(titleOk, ACCENT, bd)}`,
              background: ibg, color: tc, fontSize: 14, fontWeight: 600, outline: 'none',
              boxSizing: 'border-box', fontFamily: 'inherit', transition: 'border-color 0.25s', marginBottom: 10,
            }}
          />
          <div style={{ position: 'relative' }}>
            <textarea
              ref={contentRef}
              value={content}
              aria-label="Confession"
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSubmit(); }}
              placeholder="What's on your mind? Share anonymously... (Ctrl+Enter to post)"
              maxLength={5000}
              style={{
                width: '100%', minHeight: 130, padding: '11px 12px', borderRadius: 10,
                border: `1.5px solid ${contentBorder}`, background: ibg, color: tc, fontSize: 14,
                lineHeight: 1.65, resize: 'vertical', outline: 'none', fontFamily: 'inherit',
                boxSizing: 'border-box', transition: 'border-color 0.25s',
              }}
            />
            <span style={{ position: 'absolute', bottom: 8, right: 10, fontSize: 10, color: sub, pointerEvents: 'none' }}>
              {content.length}/5000
            </span>
          </div>

          <CategoryChips category={category} setCategory={setCategory} theme={theme} />
          <TagEditor
            tags={tags} tagInput={tagInput} setTagInput={setTagInput} addTag={addTag}
            removeTag={removeTag} showTags={showTags} setShowTags={setShowTags} theme={theme}
          />
        </div>

        {postError && (
          <div role="alert" style={{ margin: '0 18px 8px', padding: '8px 12px', borderRadius: 10, background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)', color: '#fca5a5', fontSize: 12, fontWeight: 600 }}>
            {postError}
          </div>
        )}

        <ComposeFooter theme={theme} content={content} sourceTag={sourceTag} canSubmit={canSubmit} isSubmitting={isSubmitting} onSubmit={handleSubmit} />
      </div>
    </Backdrop>
  );
}

/* ====================== Auth Gate Prompt ====================== */
function AuthGatePrompt({ darkMode, onSignIn, onClose }) {
  const bg = 'var(--bg-card)';
  const textColor = 'var(--text-primary)';
  const subText = 'var(--text-secondary)';

  const handleSignIn = () => {
    onSignIn?.();
    onClose();
  };

  return (
    <Backdrop onClose={onClose} background="rgba(0,0,0,0.5)">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sign in"
        style={{ background: bg, borderRadius: 20, padding: 32, maxWidth: 380, width: '100%', textAlign: 'center', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}
      >
        <div
          style={{
            width: 48, height: 48, borderRadius: 14,
            background: pick(darkMode, 'rgba(99,102,241,0.15)', 'rgba(99,102,241,0.08)'),
            margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: ACCENT,
          }}
        >
          <Icon size={24} strokeWidth={2}>
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </Icon>
        </div>
        <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 700, color: textColor }}>Sign in to continue</h3>
        <p style={{ margin: '0 0 24px', fontSize: 13, color: subText, lineHeight: 1.5 }}>
          Create an account or sign in to vote, comment, and share your own confessions.
        </p>
        <button
          type="button"
          onClick={handleSignIn}
          style={{ width: '100%', padding: 12, borderRadius: 12, border: 'none', background: ACCENT, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={onClose}
          style={{ width: '100%', padding: 10, borderRadius: 12, border: '1px solid var(--border-color)', background: 'transparent', color: subText, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}
        >
          Maybe later
        </button>
      </div>
    </Backdrop>
  );
}

/* ====================== Report Modal ====================== */
const REPORT_REASONS = [
  { value: 'spam', label: 'Spam or misleading' },
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'hate_speech', label: 'Hate speech' },
  { value: 'violence', label: 'Violence or threats' },
  { value: 'misinformation', label: 'Misinformation' },
  { value: 'other', label: 'Other' },
];

function getReasonStyle(selected, darkMode) {
  return {
    padding: '10px 14px', borderRadius: 10, textAlign: 'left',
    border: `1.5px solid ${pick(selected, ACCENT, 'var(--border-color)')}`,
    background: pick(selected, pick(darkMode, 'rgba(99,102,241,0.15)', 'rgba(99,102,241,0.08)'), 'var(--bg-input)'),
    color: pick(selected, ACCENT, 'var(--text-primary)'),
    fontSize: 13, fontWeight: pick(selected, 600, 400), cursor: 'pointer',
  };
}

function ReportModal({ confessionId, darkMode, onClose }) {
  const [reason, setReason] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async () => {
    if (!reason || submitting) return;
    setSubmitting(true);
    try {
      await confessionsAPI.report(confessionId, reason, description);
      setDone(true);
      setTimeout(onClose, 1800);
    } catch {
      setSubmitting(false);
    }
  };

  const canSend = reason && !submitting;
  const submitLabel = pick(submitting, 'Submitting…', 'Submit Report');

  return (
    <Backdrop onClose={onClose} background="rgba(0,0,0,0.5)">
      <div role="dialog" aria-modal="true" aria-label="Report confession" style={{ background: 'var(--bg-card)', borderRadius: 20, padding: 28, maxWidth: 380, width: '100%', boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}>
        {done ? (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{ fontSize: 36, marginBottom: 12 }} aria-hidden="true">✅</div>
            <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>Report submitted</h3>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>Thank you for helping keep Bloop safe.</p>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>Report Confession</h3>
              <button type="button" aria-label="Close" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', fontSize: 20, lineHeight: 1, padding: 0 }}>
                ✕
              </button>
            </div>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-secondary)' }}>Why are you reporting this?</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
              {REPORT_REASONS.map((r) => (
                <button type="button" key={r.value} onClick={() => setReason(r.value)} style={getReasonStyle(reason === r.value, darkMode)}>
                  {r.label}
                </button>
              ))}
            </div>
            <textarea
              value={description}
              aria-label="Additional details"
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Additional details (optional)"
              rows={3}
              style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-input)', color: 'var(--text-primary)', fontSize: 13, resize: 'vertical', marginBottom: 16, fontFamily: 'inherit', outline: 'none' }}
            />
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSend}
              style={{
                width: '100%', padding: 12, borderRadius: 12, border: 'none',
                background: pick(canSend, ACCENT, pick(darkMode, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.06)')),
                color: pick(canSend, '#fff', 'var(--text-secondary)'),
                fontSize: 14, fontWeight: 700, cursor: pick(canSend, 'pointer', 'default'), transition: 'background 0.2s',
              }}
            >
              {submitLabel}
            </button>
          </>
        )}
      </div>
    </Backdrop>
  );
}

/* ====================== Confession Hook (fade-tease + expand) ====================== */
function ConfessionHook({ content }) {
  const [expanded, setExpanded] = useState(false);
  const needsFold = content.length > FOLD_THRESHOLD;
  const folded = needsFold && !expanded;
  const mask = 'linear-gradient(to bottom, black 45%, transparent 100%)';

  return (
    <div>
      <div
        style={{
          maxHeight: folded ? '5.2em' : 'none',
          overflow: 'hidden',
          WebkitMaskImage: folded ? mask : 'none',
          maskImage: folded ? mask : 'none',
        }}
      >
        <p style={{ fontSize: 13.5, lineHeight: 1.7, color: 'var(--text-primary)', margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word', opacity: 0.82 }}>
          {content}
        </p>
      </div>
      {needsFold && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); setExpanded((v) => !v); }}
          style={{ background: 'none', border: 'none', padding: '4px 0 0', cursor: 'pointer', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 500, letterSpacing: '0.02em', display: 'flex', alignItems: 'center', gap: 3 }}
        >
          {expanded ? 'show less' : 'read more'}
          <Icon size={9} style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
            <polyline points="6 9 12 15 18 9" />
          </Icon>
        </button>
      )}
    </div>
  );
}

/* ====================== Single Confession Card ====================== */
const FLAG_STYLES = {
  real: {
    activeBg: 'linear-gradient(135deg,#10b981,#059669)',
    activeColor: '#fff',
    activeShadow: '0 3px 10px rgba(16,185,129,0.35)',
    idleColor: (dark) => pick(dark, 'rgba(255,255,255,0.35)', 'rgba(0,0,0,0.35)'),
    badgeBg: 'rgba(16,185,129,0.18)',
    label: 'Real',
  },
  fake: {
    activeBg: 'linear-gradient(135deg,#ef4444,#dc2626)',
    activeColor: '#fff',
    activeShadow: '0 3px 10px rgba(239,68,68,0.35)',
    idleColor: (dark) => pick(dark, 'rgba(255,255,255,0.35)', 'rgba(0,0,0,0.35)'),
    badgeBg: 'rgba(239,68,68,0.16)',
    label: 'Fake',
  },
};

function FlagPill({ type, userFlag, count, darkMode, onClick }) {
  const s = FLAG_STYLES[type];
  const active = userFlag === type;
  const idleBorder = pick(darkMode, 'rgba(255,255,255,0.15)', 'rgba(0,0,0,0.15)');
  const activeIcon = type === 'real' ? '✓' : '✕';

  return (
    <button
      type="button"
      className="cf-actbtn"
      onClick={onClick}
      aria-pressed={active}
      aria-label={`Mark as ${type} – ${count} votes`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 5, height: 32, padding: '0 12px',
        borderRadius: 999, fontSize: 12.5, fontWeight: 700, transition: 'all 0.16s', cursor: 'pointer',
        background: pick(active, s.activeBg, 'transparent'),
        border: `1.5px solid ${pick(active, 'transparent', idleBorder)}`,
        color: pick(active, s.activeColor, s.idleColor(darkMode)),
        boxShadow: pick(active, s.activeShadow, 'none'),
      }}
    >
      <span aria-hidden="true">{activeIcon}</span>
      {s.label}
      {count > 0 && (
        <span style={{ background: pick(active, 'rgba(255,255,255,0.25)', s.badgeBg), borderRadius: 999, padding: '1px 6px', fontSize: 11, fontWeight: 800 }}>
          {count}
        </span>
      )}
    </button>
  );
}

function CardHeader({ confession, avatarStyle, catObj, onReport }) {
  const isTrending = confession.is_trending;
  return (
    <header style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
      <span
        style={{ width: 28, height: 28, borderRadius: '50%', background: avatarStyle.gradient, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}
        aria-hidden="true"
      >
        {avatarStyle.icon}
      </span>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>Anonymous</span>
        {isTrending && <span style={{ fontSize: 11 }} aria-label="Trending">🔥</span>}
        <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>· {timeAgo(confession.created_at)}</span>
        {catObj && catObj.key !== 'all' && (
          <>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)', opacity: 0.4 }}>·</span>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{catObj.label}</span>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={onReport}
        title="Report"
        aria-label="Report"
        style={{ width: 26, height: 26, borderRadius: '50%', border: 'none', background: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, opacity: 0.6 }}
      >
        <Icon size={12}>
          <circle cx="5" cy="12" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="19" cy="12" r="2" />
        </Icon>
      </button>
    </header>
  );
}

function ghostHover(darkMode, base) {
  const hoverBg = pick(darkMode, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.05)');
  return {
    onMouseEnter: (e) => { e.currentTarget.style.background = hoverBg; },
    onMouseLeave: (e) => { e.currentTarget.style.background = base; },
  };
}

function ConfessionCard({ confession, darkMode, onShare, onReport, isPublic, onAuthGate, onOpenComments }) {
  const [localFlags, setLocalFlags] = useState({
    real: confession.real_count ?? confession.upvotes ?? 0,
    fake: confession.fake_count ?? confession.downvotes ?? 0,
  });
  const [userFlag, setUserFlag] = useState(null);

  const bg = 'var(--bg-card)';
  const border = 'var(--border-color)';
  const subText = 'var(--text-secondary)';
  const catObj = CATEGORIES.find((c) => c.key === confession.category) || null;
  const avatarStyle = getAvatarStyle(confession.id);

  const guardAction = (fn) => (e) => {
    e.stopPropagation();
    if (isPublic) { onAuthGate(); return; }
    fn();
  };

  const handleFlag = async (flagType) => {
    const prevFlags = localFlags;
    const prevUserFlag = userFlag;

    if (userFlag === flagType) {
      // Toggle off
      setLocalFlags((f) => ({ ...f, [flagType]: Math.max(0, f[flagType] - 1) }));
      setUserFlag(null);
    } else {
      setLocalFlags((f) => {
        const next = { ...f, [flagType]: f[flagType] + 1 };
        if (userFlag) next[userFlag] = Math.max(0, f[userFlag] - 1);
        return next;
      });
      setUserFlag(flagType);
    }

    try {
      await confessionsAPI.vote(confession.id, flagType);
    } catch (err) {
      console.error('[vote] failed:', err?.response?.status, err?.response?.data || err?.message);
      setLocalFlags(prevFlags);
      setUserFlag(prevUserFlag);
    }
  };

  const cardHover = {
    onMouseEnter: (e) => {
      e.currentTarget.style.boxShadow = pick(darkMode, '0 4px 24px rgba(0,0,0,0.48)', '0 3px 16px rgba(0,0,0,0.09)');
      e.currentTarget.style.transform = 'translateY(-1px)';
    },
    onMouseLeave: (e) => {
      e.currentTarget.style.boxShadow = pick(darkMode, '0 2px 16px rgba(0,0,0,0.3)', '0 1px 3px rgba(0,0,0,0.05)');
      e.currentTarget.style.transform = 'translateY(0)';
    },
  };

  const shareBase = 'transparent';
  const shareHover = {
    onMouseEnter: (e) => {
      e.currentTarget.style.background = 'linear-gradient(135deg,#06b6d4,#6366f1)';
      e.currentTarget.style.color = '#fff';
      e.currentTarget.style.borderColor = 'transparent';
    },
    onMouseLeave: (e) => {
      e.currentTarget.style.background = shareBase;
      e.currentTarget.style.color = pick(darkMode, 'rgba(255,255,255,0.35)', 'rgba(0,0,0,0.35)');
      e.currentTarget.style.borderColor = pick(darkMode, 'rgba(255,255,255,0.15)', 'rgba(0,0,0,0.15)');
    },
  };

  const actionBtn = {
    display: 'inline-flex', alignItems: 'center', gap: 5, height: 32, padding: '0 12px',
    borderRadius: 999, fontSize: 12.5, fontWeight: 700, transition: 'all 0.16s', cursor: 'pointer',
    background: 'transparent',
  };
  const mutedColor = pick(darkMode, 'rgba(255,255,255,0.35)', 'rgba(0,0,0,0.35)');
  const mutedBorder = pick(darkMode, 'rgba(255,255,255,0.15)', 'rgba(0,0,0,0.15)');

  return (
    <article
      style={{
        background: bg, borderRadius: 16, border: `1px solid ${border}`, padding: '15px 18px',
        transition: 'box-shadow 0.18s, transform 0.18s', position: 'relative', overflow: 'hidden',
        boxShadow: pick(darkMode, '0 2px 16px rgba(0,0,0,0.3)', '0 1px 3px rgba(0,0,0,0.05)'),
      }}
      {...cardHover}
    >
      <CardHeader confession={confession} avatarStyle={avatarStyle} catObj={catObj} onReport={guardAction(() => onReport(confession.id))} />

      {confession.title && (
        <h4 style={{ fontSize: 17, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 7px', lineHeight: 1.28, fontFamily: "'Poppins', system-ui, sans-serif", letterSpacing: '-0.4px' }}>
          {confession.title}
        </h4>
      )}

      <ConfessionHook content={confession.content} />

      {confession.tags?.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 7 }}>
          {confession.tags.map((tag) => (
            <span key={tag} style={{ padding: '1px 7px', borderRadius: 6, border: `1px solid ${border}`, color: subText, fontSize: 10.5, fontWeight: 500 }}>
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Action row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, overflow: 'hidden' }}>
          <FlagPill type="real" userFlag={userFlag} count={localFlags.real} darkMode={darkMode} onClick={guardAction(() => handleFlag('real'))} />
          <FlagPill type="fake" userFlag={userFlag} count={localFlags.fake} darkMode={darkMode} onClick={guardAction(() => handleFlag('fake'))} />

          <button
            type="button"
            className="cf-actbtn"
            onClick={guardAction(() => onOpenComments(confession))}
            aria-label={`Comments – ${confession.comment_count || 0}`}
            style={{ ...actionBtn, border: `1.5px solid ${mutedBorder}`, color: mutedColor }}
            {...ghostHover(darkMode, 'transparent')}
          >
            <Icon size={13} strokeWidth={2.3}>
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </Icon>
            {confession.comment_count || 0}
          </button>
        </div>

        <button
          type="button"
          className="cf-actbtn"
          onClick={(e) => { e.stopPropagation(); onShare(confession); }}
          title="Share"
          aria-label="Share this confession"
          style={{ ...actionBtn, padding: '0 13px', border: `1.5px solid ${mutedBorder}`, color: mutedColor, flexShrink: 0 }}
          {...shareHover}
        >
          <Icon size={13} strokeWidth={2.3}>
            <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
            <polyline points="16 6 12 2 8 6" />
            <line x1="12" y1="2" x2="12" y2="15" />
          </Icon>
          Share
        </button>
      </div>
    </article>
  );
}

/* ====================== Connect With Strangers card (injected every 5 confessions) ====================== */
function ConnectWithStrangersCard({ onNavigate }) {
  return (
    <div style={{ background: 'var(--bg-card)', borderRadius: 16, border: '1.5px solid var(--border-focus)', padding: '18px 20px', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'radial-gradient(ellipse 70% 60% at 80% 50%, rgba(99,102,241,0.10) 0%, transparent 70%)' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, position: 'relative' }}>
        <div style={{ width: 46, height: 46, borderRadius: 14, flexShrink: 0, background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, boxShadow: '0 4px 16px rgba(99,102,241,0.32)' }} aria-hidden="true">
          💬
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)', marginBottom: 3, lineHeight: 1.2 }}>
            Behind every confession is a real person
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Feel connected? Start a live conversation with someone new.
          </div>
        </div>
        <button
          type="button"
          onClick={onNavigate}
          style={{ flexShrink: 0, padding: '9px 16px', borderRadius: 12, border: 'none', background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', boxShadow: '0 3px 12px rgba(99,102,241,0.35)', whiteSpace: 'nowrap', letterSpacing: '0.01em', transition: 'transform 0.15s, box-shadow 0.15s' }}
          onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 5px 18px rgba(99,102,241,0.44)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 3px 12px rgba(99,102,241,0.35)'; }}
        >
          Connect
        </button>
      </div>
    </div>
  );
}

/* ====================== CommentDrawer — slide-up bottom sheet ====================== */
function CommentList({ comments, loading, tc, sub, inputBg, listRef }) {
  const countLabel = loading ? 'Loading comments…' : `${comments.length} comment${comments.length === 1 ? '' : 's'}`;
  let body;
  if (loading) {
    body = [1, 2, 3].map((n) => (
      <div key={n} style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
        <div style={{ width: 28, height: 28, borderRadius: '50%', background: inputBg, flexShrink: 0 }} />
        <div style={{ flex: 1 }}>
          <div style={{ height: 11, width: '40%', borderRadius: 6, background: inputBg, marginBottom: 6 }} />
          <div style={{ height: 11, width: '80%', borderRadius: 6, background: inputBg }} />
        </div>
      </div>
    ));
  } else if (comments.length === 0) {
    body = (
      <div style={{ textAlign: 'center', padding: '32px 0', color: sub }}>
        <div style={{ fontSize: 28, marginBottom: 8 }} aria-hidden="true">💬</div>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Be the first to share your thoughts</div>
      </div>
    );
  } else {
    body = comments.map((c, i) => {
      const cAvatar = getAvatarStyle(c.id || i);
      return (
        <div key={c.id || `${c.created_at}-${i}`} style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          <span style={{ width: 28, height: 28, borderRadius: '50%', background: cAvatar.gradient, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, flexShrink: 0 }} aria-hidden="true">
            {cAvatar.icon}
          </span>
          <div style={{ flex: 1, background: inputBg, borderRadius: 14, padding: '8px 12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 3 }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: tc }}>Anonymous</span>
              <span style={{ fontSize: 10, color: sub }}>{timeAgo(c.created_at)}</span>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: tc, lineHeight: 1.5 }}>{c.content}</p>
          </div>
        </div>
      );
    });
  }

  return (
    <>
      <p style={{ margin: '8px 0 0 38px', fontSize: 11, color: sub }}>{countLabel}</p>
      <div ref={listRef} style={{ flex: 1, overflowY: 'auto', padding: '12px 18px' }}>{body}</div>
    </>
  );
}

function CommentDrawer({ confession, darkMode, onClose, onCommentAdded }) {
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [loading, setLoading] = useState(true);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const bg = pick(darkMode, '#161624', '#fff');
  const overlay = pick(darkMode, 'rgba(0,0,0,0.72)', 'rgba(0,0,0,0.40)');
  const border = pick(darkMode, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.08)');
  const tc = pick(darkMode, '#e2e8f0', '#1a1a2e');
  const sub = pick(darkMode, 'rgba(226,232,240,0.55)', 'rgba(0,0,0,0.45)');
  const inputBg = pick(darkMode, 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.035)');

  useEffect(() => {
    confessionsAPI
      .getComments(confession.id)
      .then((r) => setComments(r.data.comments || []))
      .catch(() => {})
      .finally(() => setLoading(false));
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 300);
    document.body.style.overflow = 'hidden'; // lock body scroll
    return () => {
      clearTimeout(focusTimer);
      document.body.style.overflow = '';
    };
  }, [confession.id]);

  const handleSend = async () => {
    const text = commentText.trim();
    if (!text) return;
    setCommentText('');
    try {
      const res = await confessionsAPI.comment(confession.id, text);
      if (res.data.comment) {
        setComments((prev) => [...prev, res.data.comment]);
        onCommentAdded(confession.id);
        setTimeout(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }), 50);
      }
    } catch {
      /* ignore – input already cleared */
    }
  };

  const avatarStyle = getAvatarStyle(confession.id);
  const canSend = commentText.trim().length > 0;

  return (
    <Backdrop onClose={onClose} align="bottom" background={overlay} zIndex={1000}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Comments"
        style={{ width: '100%', maxWidth: 600, background: bg, borderRadius: '20px 20px 0 0', display: 'flex', flexDirection: 'column', maxHeight: '82vh', animation: 'slideUp 0.28s cubic-bezier(0.34,1.3,0.64,1)', boxShadow: '0 -8px 40px rgba(0,0,0,0.22)' }}
      >
        {/* Handle + header */}
        <div style={{ padding: '12px 18px 10px', borderBottom: `1px solid ${border}`, flexShrink: 0 }}>
          <div style={{ width: 36, height: 4, borderRadius: 2, background: sub, margin: '0 auto 12px' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 28, height: 28, borderRadius: '50%', background: avatarStyle.gradient, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }} aria-hidden="true">
              {avatarStyle.icon}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: tc, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {confession.title || confession.content?.substring(0, 60) || 'Confession'}
              </div>
            </div>
            <button type="button" aria-label="Close comments" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: sub, fontSize: 20, lineHeight: 1, padding: '0 4px' }}>
              ✕
            </button>
          </div>
        </div>

        <CommentList comments={comments} loading={loading} tc={tc} sub={sub} inputBg={inputBg} listRef={listRef} />

        {/* Input bar — pinned to bottom */}
        <div style={{ padding: '10px 14px 14px 20px', borderTop: `1px solid ${border}`, flexShrink: 0, display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <textarea
            ref={inputRef}
            value={commentText}
            aria-label="Write a comment"
            onChange={(e) => setCommentText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
            placeholder="Share your thoughts anonymously..."
            rows={1}
            style={{ flex: 1, padding: '10px 14px', borderRadius: 20, border: `1px solid ${border}`, background: inputBg, color: tc, fontSize: 13, outline: 'none', resize: 'none', lineHeight: 1.4, fontFamily: 'inherit', maxHeight: 80, overflow: 'auto' }}
          />
          <button
            type="button"
            aria-label="Send comment"
            onClick={handleSend}
            disabled={!canSend}
            style={{ width: 40, height: 40, borderRadius: 20, border: 'none', flexShrink: 0, background: pick(canSend, ACCENT, inputBg), color: pick(canSend, '#fff', sub), display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: pick(canSend, 'pointer', 'default'), transition: 'background 0.18s' }}
          >
            <Icon size={16} strokeWidth={2.5}>
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </Icon>
          </button>
        </div>
      </div>
    </Backdrop>
  );
}

/* ====================== Share Modal ====================== */
function ShareModal({ confession, darkMode, onClose }) {
  const shareUrl = `${window.location.origin}/confessions/${confession.id}`;
  const shareText = confession.title
    ? `"${confession.title}" — Anonymous confession`
    : `"${confession.content.substring(0, 90).trimEnd()}…" — Anonymous confession`;
  const [copied, setCopied] = useState(false);

  const trackShare = async (channel) => {
    try {
      await confessionsAPI.share(confession.id, channel);
    } catch {
      /* analytics only – ignore */
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
    await trackShare('link');
  };

  const shareWhatsApp = async () => {
    window.open(`https://wa.me/?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`);
    await trackShare('whatsapp');
  };

  const shareNative = async () => {
    try {
      await navigator.share({ title: shareText, url: shareUrl });
      await trackShare('native');
    } catch {
      /* user cancelled */
    }
  };

  const bg = 'var(--bg-modal)';
  const tc = 'var(--text-primary)';
  const sub = 'var(--text-secondary)';
  const border = 'var(--border-color)';
  const inputBg = 'var(--bg-input)';
  const hasNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const hoverBg = pick(darkMode, 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.05)');

  const rowBtn = {
    flex: 1, padding: '11px', borderRadius: 14, border: `1px solid ${border}`, background: inputBg,
    cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
    fontSize: 13, fontWeight: 600, transition: 'background 0.15s',
  };

  return (
    <Backdrop onClose={onClose} align="bottom" background="rgba(0,0,0,0.55)">
      <div role="dialog" aria-modal="true" aria-label="Share confession" style={{ background: bg, borderRadius: '20px 20px 0 0', width: '100%', maxWidth: 480, padding: '20px 20px 36px', boxShadow: '0 -8px 40px rgba(0,0,0,0.22)', animation: 'slideUp 0.22s ease' }}>
        <div style={{ width: 36, height: 4, borderRadius: 2, background: border, margin: '0 auto 18px' }} />
        <div style={{ fontSize: 11, fontWeight: 600, color: sub, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>
          Share confession
        </div>
        <p style={{ fontSize: 13, color: tc, fontWeight: 600, margin: '0 0 16px', lineHeight: 1.4 }}>{shareText}</p>

        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <div style={{ flex: 1, padding: '10px 13px', borderRadius: 12, border: `1px solid ${border}`, background: inputBg, overflow: 'hidden' }}>
            <span style={{ fontSize: 11.5, color: sub, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
              {shareUrl}
            </span>
          </div>
          <button
            type="button"
            onClick={copyLink}
            style={{
              padding: '10px 18px', borderRadius: 12, border: 'none', flexShrink: 0,
              background: pick(copied, 'rgba(16,185,129,0.12)', 'rgba(99,102,241,0.1)'),
              color: pick(copied, '#10b981', ACCENT),
              fontSize: 13, fontWeight: 700, cursor: 'pointer', transition: 'all 0.2s', display: 'flex', alignItems: 'center', gap: 6,
            }}
          >
            {copied ? (
              <>
                <Icon size={13}><path d="M20 6L9 17l-5-5" /></Icon>
                Copied
              </>
            ) : (
              <>
                <Icon size={13} strokeWidth={2}>
                  <rect x="9" y="9" width="13" height="13" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </Icon>
                Copy link
              </>
            )}
          </button>
        </div>
        <p style={{ fontSize: 11, color: sub, margin: '0 0 16px', textAlign: 'center' }}>No app needed — anyone with the link can read it</p>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            onClick={shareWhatsApp}
            style={{ ...rowBtn, color: '#25D366' }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(37,211,102,0.08)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = inputBg; }}
          >
            {/* NOTE: WhatsApp glyph path was cut off in the screenshot – paste your original path back in */}
            <Icon size={16} strokeWidth={2}>
              <path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2.1-5.2A8.5 8.5 0 1 1 21 11.5z" />
            </Icon>
            WhatsApp
          </button>
          {hasNativeShare && (
            <button
              type="button"
              onClick={shareNative}
              style={{ ...rowBtn, color: tc }}
              onMouseEnter={(e) => { e.currentTarget.style.background = hoverBg; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = inputBg; }}
            >
              <Icon size={15} strokeWidth={2}>
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                <polyline points="16 6 12 2 8 6" />
                <line x1="12" y1="2" x2="12" y2="15" />
              </Icon>
              More options
            </button>
          )}
        </div>
      </div>
    </Backdrop>
  );
}

/* ====================== Toolbar pieces ====================== */
function ThemeToggle({ darkMode, onToggle, subText, border }) {
  const rays = [
    [12, 1, 12, 3], [12, 21, 12, 23], [4.22, 4.22, 5.64, 5.64],
    [18.36, 18.36, 19.78, 19.78], [1, 12, 3, 12], [21, 12, 23, 12],
    [4.22, 19.78, 5.64, 18.36], [18.36, 5.64, 19.78, 4.22],
  ];
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={pick(darkMode, 'Switch to light mode', 'Switch to dark mode')}
      style={{ height: 34, width: 34, borderRadius: 10, border: `1px solid ${border}`, background: 'transparent', color: subText, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0, transition: 'background 0.18s, color 0.18s' }}
    >
      {darkMode ? (
        <Icon size={16} strokeWidth={2}>
          <circle cx="12" cy="12" r="5" />
          {rays.map(([x1, y1, x2, y2]) => <line key={`${x1}-${y1}`} x1={x1} y1={y1} x2={x2} y2={y2} />)}
        </Icon>
      ) : (
        <Icon size={16} strokeWidth={2}>
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </Icon>
      )}
    </button>
  );
}

function FilterPanel({ panelRef, darkMode, border, sort, setSort, activeTag, setActiveTag, setPage, onReset, showReset }) {
  const chip = (active, extra = {}) => ({
    padding: '5px 13px', borderRadius: 999, flexShrink: 0,
    border: pick(active, `1.5px solid ${ACCENT}`, `1px solid ${border}`),
    background: pick(active, pick(darkMode, 'rgba(99,102,241,0.15)', 'rgba(99,102,241,0.08)'), 'transparent'),
    color: pick(active, ACCENT, 'var(--text-secondary)'),
    fontSize: 12, fontWeight: pick(active, 700, 500), cursor: 'pointer', transition: 'all 0.13s', ...extra,
  });
  const labelStyle = { fontSize: 10.5, fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 8 };

  return (
    <div
      ref={panelRef}
      style={{
        position: 'absolute', top: 'calc(100% + 8px)', right: 0, zIndex: 200, width: 'min(340px, 96vw)',
        background: pick(darkMode, '#1a1a2e', '#fff'), border: `1px solid ${border}`, borderRadius: 16, padding: '16px',
        boxShadow: pick(darkMode, '0 16px 48px rgba(0,0,0,0.6)', '0 8px 32px rgba(0,0,0,0.12)'),
        animation: 'cfFilterIn 0.16s ease-out',
      }}
    >
      <div style={{ marginBottom: 14 }}>
        <div style={labelStyle}>Sort by</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {SORT_OPTIONS.map((s) => (
            <button type="button" key={s.key} onClick={() => { setSort(s.key); setPage(1); }} style={chip(sort === s.key)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <div style={{ height: 1, background: border, marginBottom: 14 }} />

      <div>
        <div style={labelStyle}>Category</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {CATEGORIES.map((cat) => (
            <button type="button" key={cat.key} onClick={() => { setActiveTag(cat.key); setPage(1); }} style={chip(activeTag === cat.key, { padding: '5px 13px' })}>
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      {showReset && (
        <button
          type="button"
          onClick={onReset}
          style={{ marginTop: 14, width: '100%', padding: '8px', borderRadius: 10, border: 'none', background: pick(darkMode, 'rgba(255,255,255,0.06)', 'rgba(0,0,0,0.05)'), color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
        >
          Reset filters
        </button>
      )}
    </div>
  );
}

function FeedSkeleton({ cardBg, border, darkMode, inputBg }) {
  const bar = (w, h, mb, r = 6) => ({ width: w, height: h, borderRadius: r, background: inputBg, marginBottom: mb });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {[1, 2, 3, 4].map((n) => (
        <div
          key={n}
          style={{ background: cardBg, borderRadius: 20, border: `1px solid ${border}`, padding: '20px 22px', animation: 'pulseAnim 1.5s ease-in-out infinite', boxShadow: pick(darkMode, '0 2px 20px rgba(0,0,0,0.3)', '0 1px 4px rgba(0,0,0,0.06)'), animationDelay: `${n * 80}ms` }}
        >
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <div style={{ ...bar(34, 34, 0, '50%'), flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <div style={bar('50%', 13, 8)} />
              <div style={bar('75%', 16, 12)} />
              <div style={bar('100%', 12, 6)} />
              <div style={bar('88%', 12, 6)} />
              <div style={bar('65%', 12, 0)} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function EmptyFeed({ darkMode, cardBg, border, textColor, subText, isPublic, onWrite, onSignIn }) {
  const ctaStyle = { marginTop: 4, padding: '10px 24px', borderRadius: 10, border: 'none', background: `linear-gradient(135deg, ${ACCENT}, #8b5cf6)`, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', boxShadow: '0 4px 14px rgba(99,102,241,0.4)' };
  return (
    <div style={{ textAlign: 'center', padding: '64px 20px', background: cardBg, borderRadius: 20, border: `1px solid ${border}`, boxShadow: pick(darkMode, '0 2px 20px rgba(0,0,0,0.3)', '0 1px 4px rgba(0,0,0,0.06)') }}>
      <div style={{ width: 52, height: 52, borderRadius: 16, background: pick(darkMode, 'rgba(99,102,241,0.12)', 'rgba(99,102,241,0.07)'), margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: ACCENT }}>
        <Icon size={24} strokeWidth={2}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
        </Icon>
      </div>
      <h3 style={{ color: textColor, margin: '0 0 8px', fontSize: 16, fontWeight: 700 }}>No confessions yet</h3>
      <p style={{ color: subText, fontSize: 13, margin: '0 0 20px' }}>Be the first to share your story.</p>
      <button type="button" onClick={isPublic ? onSignIn : onWrite} style={ctaStyle}>
        Write a Confession
      </button>
    </div>
  );
}

function LoadMore({ loadingMore, darkMode, onClick }) {
  const curtainTop = pick(darkMode, 'linear-gradient(to bottom, transparent, rgba(13,13,26,0.97))', 'linear-gradient(to bottom, transparent, rgba(248,249,250,0.97))');
  return (
    <div style={{ position: 'relative', marginTop: 8 }}>
      {/* Gradient curtain — teases that more cards exist below */}
      <div style={{ height: 100, background: curtainTop, marginBottom: -2, pointerEvents: 'none' }} />
      {loadingMore && (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0 48px' }}>
          <Icon size={14} strokeWidth={2.5} style={{ animation: 'spin 0.75s linear infinite' }}>
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </Icon>
        </div>
      )}
      {!loadingMore && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '4px 0 48px', background: pick(darkMode, '#0d0d1a', '#f8f9fa') }}>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, letterSpacing: '0.01em' }}>There's more. Keep going ↓</p>
          <button
            type="button"
            onClick={onClick}
            style={{ padding: '11px 32px', borderRadius: 999, border: '1.5px solid #6366f1', background: pick(darkMode, 'rgba(99,102,241,0.08)', 'rgba(99,102,241,0.05)'), color: ACCENT, fontSize: 14, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, transition: 'all 0.2s', letterSpacing: '0.01em' }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(99,102,241,0.14)'; e.currentTarget.style.boxShadow = '0 4px 20px rgba(99,102,241,0.22)'; e.currentTarget.style.transform = 'translateY(-1px)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = pick(darkMode, 'rgba(99,102,241,0.08)', 'rgba(99,102,241,0.05)'); e.currentTarget.style.boxShadow = 'none'; e.currentTarget.style.transform = 'translateY(0)'; }}
          >
            <Icon size={14}><polyline points="6 9 12 15 18 9" /></Icon>
            Load more confessions
          </button>
        </div>
      )}
    </div>
  );
}

function BottomNav({ darkMode, border, navigate, isPublic, setShowAuthGate, setShowCompose }) {
  const navBtn = { flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, background: 'none', border: 'none', cursor: 'pointer', padding: '6px 4px', WebkitTapHighlightColor: 'transparent', color: 'var(--text-muted)' };
  const labelStyle = { fontSize: 10, fontWeight: 700, letterSpacing: '0.02em', fontFamily: 'var(--font-heading)' };
  const handleWrite = () => (isPublic ? setShowAuthGate(true) : setShowCompose(true));

  return (
    <nav
      aria-label="Primary"
      style={{ position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 900, height: 68, paddingBottom: 'env(safe-area-inset-bottom)', background: pick(darkMode, 'rgba(10,10,20,0.97)', 'rgba(255,255,255,0.97)'), borderTop: `1px solid ${border}`, backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)', display: 'flex', alignItems: 'center', boxShadow: pick(darkMode, '0 -1px 0 rgba(255,255,255,0.06)', '0 -8px 24px rgba(0,0,0,0.06)') }}
    >
      {/* Home */}
      <button type="button" onClick={() => navigate('/')} style={navBtn} aria-label="Home">
        <Icon size={22} strokeWidth={2.2}>
          <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </Icon>
        <span style={labelStyle}>Home</span>
      </button>

      {/* Confession (center) */}
      <div style={{ flex: 1, display: 'flex', justifyContent: 'center' }}>
        <button
          type="button"
          onClick={handleWrite}
          aria-label="Write a confession"
          style={{ height: 44, padding: '0 20px', borderRadius: 999, background: pick(darkMode, 'rgba(249,115,22,0.08)', 'rgba(249,115,22,0.06)'), border: '2px solid #f97316', color: '#f97316', fontSize: 13, fontWeight: 700, letterSpacing: '0.01em', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, whiteSpace: 'nowrap', transition: 'transform 0.15s, box-shadow 0.15s, background 0.15s', boxShadow: '0 0 12px rgba(236,72,153,0.2)' }}
          onMouseEnter={(e) => { e.currentTarget.style.background = 'linear-gradient(135deg,#f97316,#ec4899)'; e.currentTarget.style.color = '#fff'; e.currentTarget.style.borderColor = 'transparent'; e.currentTarget.style.boxShadow = '0 6px 24px rgba(249,115,22,0.5)'; }}
          onMouseLeave={(e) => { e.currentTarget.style.background = pick(darkMode, 'rgba(249,115,22,0.08)', 'rgba(249,115,22,0.06)'); e.currentTarget.style.color = '#f97316'; e.currentTarget.style.borderColor = '#f97316'; e.currentTarget.style.boxShadow = '0 0 12px rgba(236,72,153,0.2)'; }}
        >
          <Icon size={14}>
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </Icon>
          Confession
        </button>
      </div>

      {/* Profile */}
      <button type="button" onClick={() => navigate('/profile')} style={navBtn} aria-label="Profile">
        <Icon size={22} strokeWidth={2.2}>
          <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
          <circle cx="12" cy="7" r="4" />
        </Icon>
        <span style={labelStyle}>Profile</span>
      </button>
    </nav>
  );
}

/* ====================== Feed data hook ====================== */
function useConfessionsFeed({ activeTag, sort, search }) {
  const [confessions, setConfessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [fetchError, setFetchError] = useState('');
  const [newBatchStart, setNewBatchStart] = useState(0);

  const fetchConfessions = useCallback(async (isAppend = false) => {
    if (isAppend) setLoadingMore(true);
    else setLoading(true);

    try {
      const params = { page, limit: 10, sort };
      if (activeTag && activeTag !== 'all') params.category = activeTag;
      if (search) params.search = search;

      const res = await confessionsAPI.getAll(params);
      const newItems = res.data.confessions || [];
      const totalPages = res.data.pagination?.pages || 1;

      if (isAppend) {
        setConfessions((prev) => {
          setNewBatchStart(prev.length);
          return [...prev, ...newItems];
        });
      } else {
        setNewBatchStart(0);
        setConfessions(newItems);
      }
      setHasMore(page < totalPages);
    } catch (err) {
      console.error('Failed to load confessions:', err);
      if (!isAppend) setFetchError('Failed to load confessions. Please check your connection and try again.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [page, activeTag, sort, search]);

  // Clear list immediately when filters/sort/search change so stale results never show.
  useEffect(() => {
    setConfessions([]);
    setPage(1);
  }, [activeTag, sort, search]);

  // Fetch whenever the page or filters change.
  useEffect(() => {
    setFetchError('');
    fetchConfessions(page > 1);
  }, [fetchConfessions, page]);

  return { confessions, setConfessions, loading, loadingMore, page, setPage, hasMore, fetchError, setFetchError, newBatchStart, fetchConfessions };
}

/* ====================== Main Confessions Page ====================== */
export default function Confessions({ user, onSignIn }) {
  const { darkMode, toggleDarkMode } = useTheme();
  const navigate = useNavigate();
  const isPublic = !user;
  const isMobile = useWindowWidth() < 768;

  const [activeTag, setActiveTag] = useState('all');
  const [sort, setSort] = useState('recent');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [showCompose, setShowCompose] = useState(false);
  const [showAuthGate, setShowAuthGate] = useState(false);
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [postError, setPostError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [shareTarget, setShareTarget] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const [showScrollTop, setShowScrollTop] = useState(false);
  const [openCommentsFor, setOpenCommentsFor] = useState(null);
  const [sourceTag, setSourceTag] = useState('');
  const composeOpened = useRef(false);
  const filterPanelRef = useRef(null);

  const feed = useConfessionsFeed({ activeTag, sort, search });
  const { confessions, setConfessions, loading, loadingMore, setPage, hasMore, fetchError, setFetchError, newBatchStart } = feed;

  // Guest session id is created eagerly so anonymous votes can be tracked.
  useEffect(() => { getGuestSessionId(); }, []);

  // Read ?ref= on mount — auto-open compose for creator referral links
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (!ref) return;
    const safe = ref.replaceAll(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    setSourceTag(safe);
    if (isPublic && !composeOpened.current) {
      composeOpened.current = true;
      setShowAuthGate(true);
    } else if (!isPublic && !composeOpened.current) {
      composeOpened.current = true;
      setShowCompose(true);
    }
  }, [isPublic]);

  // Scroll-to-top visibility
  useEffect(() => {
    const handleScroll = () => setShowScrollTop(window.scrollY > 400);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Close filter panel on outside click
  useEffect(() => {
    if (!showFilterPanel) return undefined;
    const handler = (e) => {
      if (filterPanelRef.current && !filterPanelRef.current.contains(e.target)) setShowFilterPanel(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showFilterPanel]);

  const handlePost = async (data) => {
    setIsSubmitting(true);
    try {
      await confessionsAPI.create({ ...data, ...(sourceTag ? { source_tag: sourceTag } : {}) });
      setShowCompose(false);
      setPostError('');
      setSort('recent');
      setActiveTag('all');
      setSearch('');
      setSearchInput('');
      setFetchError('');
      setConfessions([]);
      setPage(1);
    } catch (err) {
      setPostError(err.response?.data?.error || 'Failed to post confession. Please try again.');
    }
    setIsSubmitting(false);
  };

  const handleSearch = () => {
    setSearch(searchInput);
    setPage(1);
  };
  const clearSearch = () => { setSearchInput(''); setSearch(''); };
  const resetFilters = () => { setSort('recent'); setActiveTag('all'); setPage(1); };
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

  const handleCommentAdded = (confessionId) => {
    setConfessions((prev) => prev.map((c) => (c.id === confessionId ? { ...c, comment_count: (c.comment_count || 0) + 1 } : c)));
  };

  const bg = 'var(--bg-page)';
  const textColor = 'var(--text-primary)';
  const subText = 'var(--text-secondary)';
  const cardBg = 'var(--bg-card)';
  const border = 'var(--border-color)';
  const inputBg = 'var(--bg-input)';
  const filtersActive = sort !== 'recent' || activeTag !== 'all';
  const showFeed = !loading && confessions.length > 0;
  const showEmpty = !loading && !fetchError && confessions.length === 0;
  const showSkeleton = loading && confessions.length === 0;

  const openComments = (c) => (isPublic ? setShowAuthGate(true) : setOpenCommentsFor(c));

  return (
    <div className="desktop-confessions-page" style={{ minHeight: '100vh', background: bg, paddingBottom: 'calc(68px + env(safe-area-inset-bottom) + 24px)', width: '100%', boxSizing: 'border-box', position: 'relative' }}>
      {/* Ambient bloom — dark mode only */}
      {darkMode && (
        <div style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 0, background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(99,102,241,0.09) 0%, transparent 70%)' }} />
      )}

      {/* Compact sticky toolbar */}
      <div
        className="desktop-confessions-toolbar"
        style={{ position: 'sticky', top: 0, zIndex: 90, background: 'var(--bg-nav)', backdropFilter: 'blur(14px) saturate(140%)', WebkitBackdropFilter: 'blur(14px) saturate(140%)', borderBottom: `1px solid ${pick(darkMode, 'rgba(249,115,22,0.13)', 'rgba(0,0,0,0.06)')}`, boxShadow: pick(darkMode, 'none', '0 2px 12px rgba(0,0,0,0.06)'), padding: pick(isMobile, '10px 14px', '12px 24px') }}
      >
        <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <button type="button" onClick={() => navigate(-1)} aria-label="Go back" style={{ height: 34, width: 34, borderRadius: 10, border: `1px solid ${border}`, background: 'transparent', color: subText, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, flexShrink: 0 }}>
              <Icon size={16}><polyline points="15 18 9 12 15 6" /></Icon>
            </button>
            <h1 style={{ fontSize: 19, fontWeight: 800, margin: 0, letterSpacing: '-0.4px', background: 'linear-gradient(135deg,#f97316,#ec4899)', WebkitBackgroundClip: 'text', backgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
              Confessions
            </h1>
          </div>
          <ThemeToggle darkMode={darkMode} onToggle={toggleDarkMode} subText={subText} border={border} />
        </div>
      </div>

      {/* Slim sign-in strip for public mode */}
      {isPublic && (
        <div style={{ background: pick(darkMode, 'rgba(99,102,241,0.08)', 'rgba(99,102,241,0.04)'), borderBottom: `1px solid ${border}`, padding: '7px 16px', textAlign: 'center' }}>
          <span style={{ fontSize: 12, color: subText }}>
            Sign in to vote, comment, and post.{' '}
            <button type="button" onClick={() => onSignIn?.()} style={{ border: 'none', background: 'none', color: ACCENT, fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 0 }}>
              Sign in →
            </button>
          </span>
        </div>
      )}

      {/* Main content — single column, centered */}
      <div style={{ width: '100%', maxWidth: 720, margin: '0 auto', padding: pick(isMobile, '20px 12px', '28px 24px'), boxSizing: 'border-box', position: 'relative', zIndex: 1 }}>
        {/* Search + filter row */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 16, position: 'relative' }}>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 15px', borderRadius: 14, border: `1px solid ${border}`, background: inputBg }}>
            <Icon size={16} strokeWidth={2} style={{ color: subText }}>
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </Icon>
            <input
              value={searchInput}
              aria-label="Search confessions"
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleSearch(); }}
              placeholder="Search confessions..."
              style={{ flex: 1, border: 'none', background: 'transparent', color: textColor, fontSize: 13, outline: 'none' }}
            />
            {searchInput && (
              <button type="button" aria-label="Clear search" onClick={clearSearch} style={{ border: 'none', background: 'none', color: subText, cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center' }}>
                <CloseIcon size={14} />
              </button>
            )}
          </div>

          {/* Filter button */}
          <button
            type="button"
            onClick={() => setShowFilterPanel((v) => !v)}
            aria-expanded={showFilterPanel}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '10px 14px', borderRadius: 14, cursor: 'pointer',
              border: pick(filtersActive, '1.5px solid #6366f1', `1px solid ${border}`),
              background: pick(filtersActive, pick(darkMode, 'rgba(99,102,241,0.14)', 'rgba(99,102,241,0.08)'), inputBg),
              color: pick(filtersActive, ACCENT, subText), fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0, transition: 'all 0.15s',
            }}
          >
            <Icon size={14} strokeWidth={2.2}>
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="8" y1="12" x2="16" y2="12" />
              <line x1="11" y1="18" x2="13" y2="18" />
            </Icon>
            Filters
            {filtersActive && <span style={{ width: 6, height: 6, borderRadius: '50%', background: ACCENT, flexShrink: 0 }} />}
          </button>

          {showFilterPanel && (
            <FilterPanel
              panelRef={filterPanelRef} darkMode={darkMode} border={border} sort={sort} setSort={setSort}
              activeTag={activeTag} setActiveTag={setActiveTag} setPage={setPage} onReset={resetFilters} showReset={filtersActive}
            />
          )}
        </div>

        {/* Search results indicator */}
        {search && (
          <div style={{ padding: '10px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderRadius: 10, background: inputBg }}>
            <span style={{ fontSize: 13, color: textColor }}>
              Results for <strong>"{search}"</strong>
            </span>
            <button type="button" onClick={clearSearch} style={{ border: 'none', background: 'none', color: ACCENT, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              Clear
            </button>
          </div>
        )}

        {/* Fetch error banner */}
        {fetchError && !loading && (
          <div role="alert" style={{ padding: '14px 18px', borderRadius: 14, marginBottom: 16, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#fca5a5' }}>{fetchError}</span>
            <button
              type="button"
              onClick={() => { setFetchError(''); setPage(1); }}
              style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: 'rgba(239,68,68,0.18)', color: '#fca5a5', fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
            >
              Retry
            </button>
          </div>
        )}

        {/* Loading — skeleton cards */}
        {showSkeleton && <FeedSkeleton cardBg={cardBg} border={border} darkMode={darkMode} inputBg={inputBg} />}

        {/* Empty state */}
        {showEmpty && (
          <EmptyFeed
            darkMode={darkMode} cardBg={cardBg} border={border} textColor={textColor} subText={subText}
            isPublic={isPublic} onWrite={() => setShowCompose(true)} onSignIn={() => setShowAuthGate(true)}
          />
        )}

        {/* Confession cards */}
        {showFeed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {confessions.map((c, idx) => (
              <React.Fragment key={c.id}>
                {idx > 0 && idx % 7 === 0 && (
                  <SmartAdSlot placement="feed" adSlot="CONFESSIONS_SLOT" style={{ margin: '4px 0' }} />
                )}
                {/* Connect with Strangers card every 5 confessions */}
                {idx > 0 && idx % 5 === 0 && <ConnectWithStrangersCard onNavigate={() => navigate('/chat-with-strangers')} />}
                <div style={{ animation: 'cardIn 0.38s cubic-bezier(0.34,1.56,0.64,1) both', animationDelay: `${Math.min(Math.max(idx - newBatchStart, 0) * 45, 400)}ms` }}>
                  <ConfessionCard
                    confession={c}
                    darkMode={darkMode}
                    onShare={setShareTarget}
                    onReport={setReportTarget}
                    isPublic={isPublic}
                    onAuthGate={() => setShowAuthGate(true)}
                    onOpenComments={openComments}
                  />
                </div>
              </React.Fragment>
            ))}
          </div>
        )}

        {/* Load more — tease + button */}
        {(hasMore || loadingMore) && !loading && confessions.length > 0 && (
          <LoadMore loadingMore={loadingMore} darkMode={darkMode} onClick={() => setPage((p) => p + 1)} />
        )}

        {/* End of feed — no more to load */}
        {!hasMore && !loadingMore && !loading && confessions.length > 0 && (
          <div style={{ textAlign: 'center', padding: '32px 0 20px' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 18px', borderRadius: 999, background: inputBg, border: `1px solid ${border}`, fontSize: 12, color: subText, fontWeight: 600 }}>
              <Icon size={12} strokeWidth={2}><path d="M20 6L9 17l-5-5" /></Icon>
              You've read them all · {confessions.length} confession{confessions.length === 1 ? '' : 's'}
            </div>
          </div>
        )}
      </div>

      {/* Bottom nav bar */}
      <BottomNav darkMode={darkMode} border={border} navigate={navigate} isPublic={isPublic} setShowAuthGate={setShowAuthGate} setShowCompose={setShowCompose} />

      {/* Scroll to top */}
      {showScrollTop && (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Scroll to top"
          style={{ position: 'fixed', bottom: 'calc(68px + env(safe-area-inset-bottom) + 12px)', right: 20, zIndex: 899, width: 40, height: 40, borderRadius: 12, background: cardBg, border: `1px solid ${border}`, color: textColor, boxShadow: '0 2px 12px rgba(0,0,0,0.1)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'opacity 0.2s' }}
        >
          <Icon size={18}><polyline points="18 15 12 9 6 15" /></Icon>
        </button>
      )}

      {/* Modals */}
      {showCompose && (
        <ComposeModal
          darkMode={darkMode}
          onClose={() => { setShowCompose(false); setPostError(''); }}
          onSubmit={handlePost}
          isSubmitting={isSubmitting}
          sourceTag={sourceTag}
          postError={postError}
        />
      )}
      {showAuthGate && <AuthGatePrompt darkMode={darkMode} onSignIn={onSignIn} onClose={() => setShowAuthGate(false)} />}
      {shareTarget && <ShareModal confession={shareTarget} darkMode={darkMode} onClose={() => setShareTarget(null)} />}
      {reportTarget && <ReportModal confessionId={reportTarget} darkMode={darkMode} onClose={() => setReportTarget(null)} />}
      {openCommentsFor && (
        <CommentDrawer confession={openCommentsFor} darkMode={darkMode} onClose={() => setOpenCommentsFor(null)} onCommentAdded={handleCommentAdded} />
      )}

      <style>{`
        @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes slideUp { from { opacity: 0; transform: translateY(16px) } to { opacity: 1; transform: translateY(0) } }
        @keyframes cardIn { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: translateY(0) } }
        @keyframes pulseAnim { 0%, 100% { opacity: 1 } 50% { opacity: 0.45 } }
        @keyframes spin { to { transform: rotate(360deg) } }
        @keyframes cfFilterIn { from { opacity: 0; transform: translateY(-6px) scale(0.97) } to { opacity: 1; transform: translateY(0) scale(1) } }
        @keyframes toastIn { from { opacity: 0; transform: translateY(4px) scale(0.95) } to { opacity: 1; transform: translateY(0) scale(1) } }
        .cf-chips-row::-webkit-scrollbar { display: none; }
        .cf-chips-row { scrollbar-width: none; }
        .cf-actbtn:focus-visible { outline: 2px solid #6366f1; outline-offset: 2px; }
        .cf-actbtn { -webkit-tap-highlight-color: transparent; }
      `}</style>
    </div>
  );
}
