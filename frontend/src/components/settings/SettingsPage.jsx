import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useTheme } from '../../context/ThemeContext';
import { usePaymentStatusQuery } from '../../hooks/usePaymentStatusQuery';
import { profileAPI, authAPI } from '../../api';
import { useProfileQuery, PROFILE_QUERY_KEY } from '../../hooks/useProfileQuery';
import { isEarnerGender } from '../../utils/genderAccent';
import { BRAND } from '../../config/brand';
import { useToast } from '../../context/ToastContext';
import UserAvatar from '../shared/UserAvatar';
import {
  Moon, Sun, Bell, Languages, LogOut, FileText, Shield, Cookie, ShieldCheck,
  CircleHelp, Image, Ban, KeyRound, Trash2, SlidersHorizontal, BadgeCheck, Wallet,
  ChevronRight as ChevronRightIcon,
} from 'lucide-react';
import styles from './SettingsPage.module.css';
import { useWindowWidth, MOBILE_BREAKPOINT } from '../../hooks/useWindowWidth';

const ChevronRight = ({ color }) => (
  <ChevronRightIcon size={18} color={color} aria-hidden="true" />
);

/* ── Theme tokens ── */
const bg      = 'var(--bg-page)';
const cardBg  = 'var(--bg-card)';
const text    = 'var(--text-primary)';
const subText = 'var(--text-secondary)';
const border  = 'var(--border-color)';
const primary = '#6366f1';
const red     = '#ef4444';

const rowHover = (darkMode) => (darkMode ? 'rgba(255,255,255,0.03)' : '#fafafa');
const rowStyle = {
  display: 'flex', alignItems: 'center',
  width: '100%', minHeight: 76, padding: '16px 0', boxSizing: 'border-box',
  background: 'transparent', color: text,
  textAlign: 'left', font: 'inherit', textDecoration: 'none',
  cursor: 'pointer', transition: 'background 0.15s',
};

const hoverHandlers = (darkMode) => ({
  onMouseEnter: e => (e.currentTarget.style.background = rowHover(darkMode)),
  onMouseLeave: e => (e.currentTarget.style.background = 'transparent'),
});

/* ── Toggle switch (visual only — the row owns click + keyboard) ── */
function Toggle({ on }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'block',
        width: 46,
        height: 27,
        borderRadius: 14,
        background: on ? 'var(--color-primary, #6366f1)' : 'var(--toggle-off, rgba(255,255,255,0.12))',
        position: 'relative',
        transition: 'background 0.22s ease',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 3,
          left: on ? 22 : 3,
          width: 21,
          height: 21,
          borderRadius: '50%',
          background: '#fff',
          boxShadow: '0 1px 6px rgba(0,0,0,0.22)',
          transition: 'left 0.22s cubic-bezier(0.34,1.56,0.64,1)',
        }}
      />
    </span>
  );
}

/* ── Icon container ── */
function IconBox({ children, danger }) {
  return (
    <span className={styles.iconBox} style={{ color: danger ? red : subText }}>
      {children}
    </span>
  );
}

/* ── How It Works expandable FAQ cards ── */
const HOW_IT_WORKS_PAYER = [
  { q: 'How do calls work?', a: 'Go to the Calls tab and pick audio, video, or chat. The coin rate is shown before you connect. Calls are charged per second — coins are deducted live. Either side can end the call at any time.' },
  { q: 'How are coins spent?', a: 'Coins are deducted automatically during a call at the displayed rate. The first minute requires a minimum coin balance to connect. If you run out during a call, it ends automatically.' },
  { q: 'What is Discover?', a: 'Browse people who are online in Discover. You get 2 free messages per conversation until they reply. After that, sending more messages requires a VIP pack. A reply is never guaranteed.' },
  { q: 'What are VIP messages?', a: '10 coins unlocks 4 extra messages in one conversation. Credits expire in 24 hours and are removed if the conversation is deleted. VIP messages are delivered — a reply is not obligated.' },
  { q: 'How does matchmaking work?', a: 'Tap the matchmaking button and the system finds the best available companion based on your preferences — vibe, purpose, language, and location. You can skip and try again at any time.' },
  { q: 'Can I choose who I call?', a: 'Yes — browse profiles and start a direct call if the companion is available. Matchmaking is an alternative when you just want to connect with someone quickly.' },
  { q: 'How do I buy coins?', a: 'Go to Wallet and choose a coin pack. All purchases are processed securely and reflected instantly in your balance.' },
  { q: 'How do I report someone?', a: 'End the call, visit their profile, and tap the flag icon. Describe what happened and submit. Reports are confidential — the companion is never told you reported them. You can also block separately.' },
  { q: 'What happens when I block?', a: 'Blocking is permanent and mutual — the companion cannot call you, see your profile, or message you. It has no effect on your account or coin balance.' },
  { q: 'Why did my call end suddenly?', a: 'Calls end if your coin balance drops too low, if the connection drops, or if either person ends it. Check your balance before connecting to avoid interruptions.' },
];

const HOW_IT_WORKS_EARNER = [
  { q: 'How do I go live?', a: 'Tap "Go online" on the Calls tab. Toggle audio, video, and chat individually — you can be available on one or all three. You stay live until you switch off.' },
  { q: 'How does matchmaking find me?', a: 'The system scores companions by rating, tier, availability, vibe match, language, and location. Higher-rated companions with active queues and recent activity appear first. Tiers affect your base score.' },
  { q: 'How do I earn more?', a: 'Stay online consistently, maintain a high rating, and keep your vibe and preferences up to date. Calls under a minute don\'t count toward your daily score. Tier progress is shown in My Tier.' },
  { q: 'What is my tier?', a: 'Tiers (Free → Plus → Premium) affect your per-minute earning rate and visibility in matchmaking. Check My Tier for your current score, what\'s needed to move up, and when the next review runs.' },
  { q: 'When do I get paid?', a: 'Open Earnings to see your available balance, payout options, minimum withdrawal amount, fees, and estimated arrival. KYC verification and an eligible account are required. First payouts may have a short review hold.' },
  { q: 'What is Safe Mode?', a: 'Safe Mode signals that you prefer conversations without adult topics. It is a preference boundary, not a safety guarantee. Explicit content is prohibited in every mode — report anything that crosses the line.' },
  { q: 'What happens if I get reported?', a: 'Reports are reviewed by our team. If 3 or more different users report you, your account may be flagged for review. Maintaining a good rating and professional conduct keeps your standing clear.' },
  { q: 'How are ratings calculated?', a: 'Callers can rate a call after it ends. Your average rating influences your matchmaking score. Consistently low ratings may trigger a cooling period that temporarily reduces your visibility.' },
  { q: 'Can I block a caller?', a: 'Yes — from their profile or after a call. Blocking a caller removes them permanently from your matches. It has no effect on your earnings, tier, or availability to other callers.' },
  { q: 'What counts as an active call?', a: 'Calls over 45 seconds count toward your daily call score and tier progress. Shorter calls still earn coins but don\'t contribute to daily stats or matchmaking boosts.' },
];

function HowItWorksSection({ darkMode, isEarner }) {
  const items = isEarner ? HOW_IT_WORKS_EARNER : HOW_IT_WORKS_PAYER;
  const [open, setOpen] = useState(null);
  const accent = '#6366f1';
  return (
    <section style={{ padding: '0 16px', marginBottom: 8 }}>
      <h2 style={{
        fontSize: 11, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase',
        color: 'var(--text-secondary)', margin: '0 0 10px',
      }}>
        How it works
      </h2>
      <div style={{
        borderRadius: 16, overflow: 'hidden',
        border: `1px solid ${darkMode ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)'}`,
      }}>
        {items.map((item, i) => (
          <div
            key={item.q}
            style={{
              borderBottom: i < items.length - 1
                ? `1px solid ${darkMode ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)'}`
                : 'none',
            }}
          >
            <button
              type="button"
              onClick={() => setOpen(open === i ? null : i)}
              style={{
                width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '14px 16px', background: 'transparent', border: 'none',
                cursor: 'pointer', textAlign: 'left', gap: 12,
              }}
            >
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.3 }}>{item.q}</span>
              <svg
                width="16" height="16" viewBox="0 0 24 24" fill="none"
                stroke={accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                style={{ flexShrink: 0, transform: open === i ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }}
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            {open === i && (
              <div style={{ padding: '0 16px 14px', fontSize: 13, lineHeight: 1.65, color: 'var(--text-secondary)', fontWeight: 500 }}>
                {item.a}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── Section header ── */
function SettingsSection({ id, label, children, danger }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={`${styles.section} ${danger ? styles.danger : ''}`}
    >
      <h2 id={`${id}-title`} className={styles.sectionTitle}>{label}</h2>
      <div className={styles.rows}>{children}</div>
    </section>
  );
}

function RowText({ label, sub, danger }) {
  return (
    <span style={{ flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: 14, fontWeight: 600, color: danger ? red : text, lineHeight: 1.3 }}>{label}</span>
      {sub && <span style={{ display: 'block', fontSize: 12, color: subText, marginTop: 2, lineHeight: 1.4 }}>{sub}</span>}
    </span>
  );
}

/* ── Row with a toggle ── */
function RowToggle({ icon, label, sub, on, onChange, darkMode }) {
  const { t } = useTranslation();
  const stateKey = on ? 'settings.on' : 'settings.off';
  return (
    <button
      className={styles.row}
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={!!on}
      style={rowStyle}
      {...hoverHandlers(darkMode)}
      onClick={onChange}
    >
      <IconBox>{icon}</IconBox>
      <RowText label={label} sub={sub} />
      <span className={styles.toggleState}>{t(stateKey)}</span>
      <Toggle on={on} />
    </button>
  );
}

/* ── Row with a chevron link ── */
function RowLink({ icon, label, sub, to, onClick, danger: isDanger, color = primary, darkMode, disabled }) {
  const inner = (
    <>
      <IconBox color={color} danger={isDanger}>{icon}</IconBox>
      <RowText label={label} sub={sub} danger={isDanger} />
      <ChevronRight color={isDanger ? red : subText} />
    </>
  );
  if (to) {
    return (
      <Link className={styles.row} to={to} style={rowStyle} {...hoverHandlers(darkMode)}>
        {inner}
      </Link>
    );
  }
  return (
    <button
      className={styles.row}
      type="button"
      style={{ ...rowStyle, cursor: disabled ? 'wait' : 'pointer' }}
      onClick={onClick}
      disabled={disabled}
      {...hoverHandlers(darkMode)}
    >
      {inner}
    </button>
  );
}

const sheetInput = (darkMode, hasError) => ({
  width: '100%', padding: '12px 14px', borderRadius: 12,
  border: `1.5px solid ${hasError ? red : border}`,
  background: darkMode ? 'rgba(255,255,255,0.05)' : '#f9fafb',
  color: text, fontSize: 16, outline: 'none', boxSizing: 'border-box',
  fontFamily: 'var(--font-body)', marginBottom: 10,
});

/* ── Change password (password accounts only) ── */
function ChangePasswordSheet({ darkMode, onClose, onDone }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (next.length < 8) { setError('New password must be at least 8 characters.'); return; }
    if (next !== confirm) { setError("New passwords don't match."); return; }
    setSaving(true);
    setError('');
    try {
      await authAPI.changePassword(current, next);
      onDone();
    } catch (err) {
      setError(err?.response?.data?.error || err?.response?.data?.errors?.[0]?.msg || 'Could not update password.');
    } finally {
      setSaving(false);
    }
  };

  const incomplete = !current || !next || !confirm;

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 9000,
        background: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
      onClick={() => !saving && onClose()}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-pw-title"
        onSubmit={submit}
        onClick={e => e.stopPropagation()}
        style={{
          background: cardBg, borderRadius: '24px 24px 0 0',
          padding: '24px 20px calc(28px + env(safe-area-inset-bottom, 0px))',
          maxWidth: 480, width: '100%',
          border: `1px solid ${border}`, borderBottom: 'none',
          animation: 'slideUp 0.3s cubic-bezier(0.34,1.56,0.64,1)',
          boxSizing: 'border-box',
        }}
      >
        <h3 id="change-pw-title" style={{ margin: '0 0 16px', fontSize: 18, fontWeight: 700, color: text, fontFamily: 'var(--font-heading)' }}>Change password</h3>
        <input
          type="password" autoComplete="current-password" autoFocus
          aria-label="Current password" placeholder="Current password"
          value={current} onChange={e => { setCurrent(e.target.value); setError(''); }}
          disabled={saving} style={sheetInput(darkMode, false)}
        />
        <input
          type="password" autoComplete="new-password"
          aria-label="New password" placeholder="New password (8+ characters)"
          value={next} onChange={e => { setNext(e.target.value); setError(''); }}
          disabled={saving} style={sheetInput(darkMode, false)}
        />
        <input
          type="password" autoComplete="new-password"
          aria-label="Confirm new password" placeholder="Confirm new password"
          value={confirm} onChange={e => { setConfirm(e.target.value); setError(''); }}
          disabled={saving} style={sheetInput(darkMode, !!error)}
        />
        {error && <div role="alert" style={{ fontSize: 12, color: red, margin: '-4px 0 8px 2px' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
          <button
            type="button" onClick={onClose} disabled={saving}
            style={{
              flex: 1, padding: 14, borderRadius: 14, border: `1.5px solid ${border}`,
              background: 'transparent', color: text, fontWeight: 600, fontSize: 14,
              cursor: 'pointer', fontFamily: 'var(--font-body)',
            }}
          >
            Cancel
          </button>
          <button
            type="submit" disabled={saving || incomplete}
            style={{
              flex: 1, padding: 14, borderRadius: 14, border: 'none',
              background: primary, color: '#fff', fontWeight: 700, fontSize: 14,
              cursor: saving ? 'wait' : 'pointer',
              opacity: incomplete ? 0.6 : 1,
              fontFamily: 'var(--font-body)',
            }}
          >
            {saving ? 'Saving…' : 'Update password'}
          </button>
        </div>
      </form>
    </div>
  );
}

const PREF_STORAGE = {
  sound_enabled: 'settings_sound',
};

export default function SettingsPage({ onLogout }) {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { darkMode, toggleDarkMode } = useTheme();
  const { data: paymentStatus } = usePaymentStatusQuery();
  const isPremium = !!paymentStatus?.isActive;
  const { data: profileData } = useProfileQuery();
  const navigate = useNavigate();
  const windowWidth = useWindowWidth();

  // Read user from localStorage
  const storedUser = (() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); }
    catch { return {}; }
  })();

  // Preferences — seeded from localStorage, then overridden by backend on mount
  const [prefs, setPrefs] = useState(() => ({
    sound_enabled: localStorage.getItem(PREF_STORAGE.sound_enabled) !== 'false',
  }));

  // Hydrate toggles from server — profileData is cached by useProfileQuery (2 min stale time)
  useEffect(() => {
    if (!profileData) return;
    setPrefs(prev => {
      const next = { ...prev };
      for (const key of Object.keys(PREF_STORAGE)) {
        if (profileData[key] != null) {
          next[key] = !!profileData[key];
          localStorage.setItem(PREF_STORAGE[key], String(next[key]));
        }
      }
      return next;
    });
  }, [profileData]);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteInput, setDeleteInput] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [logoutLoading, setLogoutLoading] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  // Owner decision 6: everything deletion forfeits, loaded when the delete sheet opens
  // (null = loading, 'error' = could not load, object = GET /profile/deletion-preview).
  const [forfeit, setForfeit] = useState(null);
  const [forfeitAck, setForfeitAck] = useState(false);

  const isDesktop = windowWidth >= MOBILE_BREAKPOINT;
  const isGuest = profileData?.account_type === 'guest' || storedUser.account_type === 'guest';
  // Google / passwordless accounts confirm deletion by typing DELETE instead of a password
  const needsPassword = profileData?.has_password !== false;
  const isEarner = isEarnerGender(profileData?.gender);
  // D21: three photo-visibility levels (no 4th "public" state is tracked separately —
  // 'everyone' already means fully visible, same as the old showProfilePic=true default).
  const PHOTO_VIS_OPTS = ['everyone', 'friends', 'followers', 'nobody'];
  const photoVisibility = profileData?.privacy_settings?.photo_visibility || 'everyone';
  const [photoVis, setPhotoVis] = useState(photoVisibility);
  useEffect(() => setPhotoVis(photoVisibility), [photoVisibility]);

  // Deletion forfeits coins, promo coins, unpaid earnings and referral balances — show them all first.
  useEffect(() => {
    if (!showDeleteConfirm) return;
    setForfeit(null);
    setForfeitAck(false);
    profileAPI.deletionPreview()
      .then(r => setForfeit(r.data || 'error'))
      .catch(() => setForfeit('error'));
  }, [showDeleteConfirm]);

  const cyclePhotoVisibility = () => {
    const prev = photoVis;
    const next = PHOTO_VIS_OPTS[(PHOTO_VIS_OPTS.indexOf(prev) + 1) % PHOTO_VIS_OPTS.length];
    setPhotoVis(next);
    const privacy_settings = { ...profileData?.privacy_settings, photo_visibility: next };
    profileAPI.updateProfile({ privacy_settings })
      .then(() => queryClient.setQueryData(PROFILE_QUERY_KEY, old => (old ? { ...old, privacy_settings } : old)))
      .catch(() => {
        setPhotoVis(prev);
        toast.error('Could not save setting. Check your connection.');
      });
  };

  // ⚠ RECONSTRUCTED — lines 380–416 of the original were not in the photos.
  // Check the translation key and handler bodies against your real file.
  const photoVisLabel = t(`settings.photoVisibility.${photoVis}`);

  const handleLogout = async () => {
    setLogoutLoading(true);
    try {
      await onLogout?.();
    } finally {
      setLogoutLoading(false);
    }
  };

  const closeDeleteSheet = () => {
    if (deleting) return;
    setShowDeleteConfirm(false);
    setDeleteInput('');
    setDeleteError('');
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    if (deleting) return;
    // ⚠ END OF RECONSTRUCTED BLOCK — everything below is transcribed from the photos.
    const value = deleteInput.trim();
    if (needsPassword && !value) {
      setDeleteError('Please enter your password to confirm.');
      return;
    }
    if (!needsPassword && value !== 'DELETE') {
      setDeleteError('Type DELETE to confirm.');
      return;
    }
    if (forfeit === null) {
      setDeleteError('Still checking your balances — one moment.');
      return;
    }
    if ((forfeit === 'error' || forfeit?.hasValue) && !forfeitAck) {
      setDeleteError('Tick the box to confirm you understand these balances will be lost.');
      return;
    }

    setDeleting(true);
    setDeleteError('');
    try {
      await profileAPI.deleteAccount(needsPassword ? deleteInput : undefined, needsPassword ? undefined : 'DELETE', forfeitAck);
    } catch (err) {
      // The server re-checked balances and found something not acknowledged yet: show it.
      if (err?.response?.data?.code === 'FORFEIT_CONFIRMATION_REQUIRED' && err.response.data.breakdown) {
        setForfeit(err.response.data.breakdown);
        setForfeitAck(false);
        setDeleteError(err.response.data.error);
        setDeleting(false);
        return;
      }
      // No response = timeout/offline: the outcome is unknown, so never report it as a wrong password.
      const wrongPasswordMsg = needsPassword
        ? 'Incorrect password. Please try again.'
        : 'Could not delete account. Please try again.';
      const msg = err?.response
        ? (err.response.data?.error || wrongPasswordMsg)
        : 'We could not reach the server, so we are not sure whether your account was deleted. Check your connection and try again.';
      setDeleteError(msg);
      setDeleting(false);
      return;
    }
    localStorage.clear();
    queryClient.clear();
    if (onLogout) onLogout();
    navigate('/');
  };

  // Sends only the changed field so rapid toggles of different prefs can't overwrite each other
  const togglePref = (key) => {
    const current = prefs[key];
    const next = !current;
    setPrefs(p => ({ ...p, [key]: next }));
    localStorage.setItem(PREF_STORAGE[key], String(next));
    profileAPI.updateProfile({ [key]: next })
      .then(() => queryClient.setQueryData(PROFILE_QUERY_KEY, old => (old ? { ...old, [key]: next } : old)))
      .catch(() => {
        setPrefs(p => ({ ...p, [key]: current }));
        localStorage.setItem(PREF_STORAGE[key], String(current));
        toast.error('Could not save setting. Check your connection.');
      });
  };

  const userAvatar = profileData?.profile_picture || null;
  const userName = profileData?.name || storedUser.name || 'You';
  const userEmail = profileData?.email || storedUser.email || '';
  const createdAt = profileData?.created_at || storedUser?.createdAt;
  const memberSince = (() => {
    if (!createdAt) return '';
    try {
      return t('settings.memberSince', {
        date: new Intl.DateTimeFormat(i18n.resolvedLanguage || 'en', { month: 'short', year: 'numeric' }).format(new Date(createdAt)),
      });
    } catch { return ''; }
  })();

  const forfeitHasPayout = forfeit && forfeit !== 'error'
    && (forfeit.unpaidEarningsPaise > 0 || forfeit.referralBalancePaise > 0 || forfeit.pendingWithdrawalPaise > 0);

  return (
    <div className={styles.page} style={{
      minHeight: isDesktop ? '100vh' : 'calc(100vh - 64px)',
      background: bg,
      paddingTop: 0,
      paddingBottom: 100,
    }}>
      {/* ── Profile Banner ── */}
      <div style={{ padding: '20px 16px 4px', maxWidth: isDesktop ? 1040 : 'none', margin: isDesktop ? '0 auto' : 0 }}>
        <div style={{
          borderRadius: 0,
          overflow: 'hidden',
          background: 'transparent',
          borderBottom: `1px solid ${border}`,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 0 24px' }}>
            {/* Avatar */}
            <div style={{
              width: 58, height: 58, borderRadius: 18,
              background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0, overflow: 'hidden',
              boxShadow: '0 6px 20px rgba(99,102,241,0.45)',
              border: '2px solid rgba(255,255,255,0.2)',
            }}>
              {userAvatar
                ? <UserAvatar user={{ profile_picture: userAvatar, name: userName }} size={54} style={{ borderRadius: 0 }} />
                : <span style={{ fontSize: 22, fontWeight: 700, color: '#fff', fontFamily: 'var(--font-heading)' }}>
                    {userName.charAt(0).toUpperCase()}
                  </span>
              }
            </div>

            {/* Info */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span style={{
                  fontSize: 15, fontWeight: 700, fontFamily: 'var(--font-heading)', color: text,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  letterSpacing: 0, minWidth: 0,
                }}>
                  {userName}
                </span>
                {isPremium && (
                  <span style={{
                    fontSize: 9.5, fontWeight: 700, color: '#fff',
                    background: 'linear-gradient(135deg, #f59e0b 0%, #f97316 100%)',
                    borderRadius: 6, padding: '2px 8px', letterSpacing: '0.06em', flexShrink: 0,
                  }}>PRO</span>
                )}
              </div>
              {userEmail && (
                <div style={{
                  fontSize: 12, color: subText, marginTop: 3, letterSpacing: '0.01em',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {userEmail}
                </div>
              )}
              {memberSince && (
                <div style={{ fontSize: 11, color: subText, marginTop: 2 }}>
                  {memberSince}
                </div>
              )}
            </div>

            {/* Edit button */}
            <button
              type="button"
              onClick={() => navigate('/edit-profile')}
              style={{
                padding: '8px 15px', borderRadius: 11, border: 'none',
                background: darkMode ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.12)',
                color: primary, fontSize: 12, fontWeight: 700,
                cursor: 'pointer', fontFamily: 'var(--font-heading)', flexShrink: 0,
                letterSpacing: '0.01em', transition: 'background 0.15s',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = darkMode ? 'rgba(99,102,241,0.28)' : 'rgba(99,102,241,0.2)')}
              onMouseLeave={e => (e.currentTarget.style.background = darkMode ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.12)')}
            >
              {t('settings.editProfile')}
            </button>
          </div>
        </div>
      </div>

      <div className={styles.layout}>
        {/* ⚠ ADDED: the CSS grid, the section ids and the test all expect this nav; it was not in the photos. */}
        <nav className={styles.navigation} aria-label="Settings sections">
          <a href="#settings-account">{t('settings.account')}</a>
          <a href="#settings-privacy">{t('settings.privacySection')}</a>
          <a href="#settings-preferences">{t('settings.preferences')}</a>
          <a href="#settings-support">{t('settings.support')}</a>
          {!isGuest && <a href="#settings-delete">{t('settings.accountDeletion')}</a>}
        </nav>

        <div className={styles.content}>
          <SettingsSection id="settings-account" label={t('settings.account')}>
            {!isGuest && <RowLink darkMode={darkMode} icon={<BadgeCheck size={19} />} label={t('settings.verification')} sub={t('settings.verificationSub')} to="/verify" />}
            {!isGuest && <RowLink darkMode={darkMode} icon={<Wallet size={19} />} label={t(isEarner ? 'settings.earnings' : 'settings.paymentHistory')} sub={t(isEarner ? 'settings.earningsSub' : 'settings.paymentHistorySub')} to={isEarner ? '/earner-earnings' : '/transactions'} />}
            {!isGuest && profileData?.has_password && <RowLink darkMode={darkMode} icon={<KeyRound size={19} />} label={t('settings.changePassword')} sub={t('settings.changePasswordSub')} onClick={() => setShowChangePassword(true)} />}
            <RowLink darkMode={darkMode} icon={<LogOut size={19} />} label={t('settings.logout')} sub={logoutLoading ? t('settings.signingOut') : t('settings.logoutSub')} onClick={handleLogout} disabled={logoutLoading} />
          </SettingsSection>

          <SettingsSection id="settings-privacy" label={t('settings.privacySection')}>
            {!isGuest && <RowLink darkMode={darkMode} icon={<Image size={19} />} label={t('settings.showPhoto')} sub={photoVisLabel} onClick={cyclePhotoVisibility} />}
            {!isGuest && <RowLink darkMode={darkMode} icon={<Ban size={19} />} label={t('settings.blockedUsers')} sub={t('settings.blockedUsersSub')} to="/safety?tab=blocked" />}
          </SettingsSection>

          <SettingsSection id="settings-preferences" label={t('settings.preferences')}>
            <RowLink darkMode={darkMode} icon={<SlidersHorizontal size={19} />} label={t(isEarner ? 'settings.availability' : 'settings.callPreferences')} sub={t(isEarner ? 'settings.availabilitySub' : 'settings.callPreferencesSub')} to={isEarner ? '/earner-standby' : '/call-connect'} />
            <RowToggle darkMode={darkMode} icon={darkMode ? <Sun size={19} /> : <Moon size={19} />} label={t('settings.darkMode')} sub={t('settings.darkModeSub')} on={darkMode} onChange={toggleDarkMode} />
            <RowToggle darkMode={darkMode} icon={<Bell size={19} />} label={t('settings.soundEffects')} sub={t('settings.soundEffectsSub')} on={prefs.sound_enabled} onChange={() => togglePref('sound_enabled')} />
            {BRAND.featureFlags.i18nEnabled && <RowLink darkMode={darkMode} icon={<Languages size={19} />} label={t('settings.language')} sub={t('settings.languageSub')} to="/language" />}
          </SettingsSection>

          <HowItWorksSection darkMode={darkMode} isEarner={isEarner} />

          <SettingsSection id="settings-support" label={t('settings.support')}>
            <RowLink darkMode={darkMode} icon={<CircleHelp size={19} />} label={t('settings.help')} sub={t('settings.helpSub')} to="/contact" />
            <RowLink darkMode={darkMode} icon={<FileText size={19} />} label={t('nav.blog')} sub={t('settings.blogSub', 'Tips, stories and updates from the team')} to="/blog" />
            <RowLink darkMode={darkMode} icon={<ShieldCheck size={19} />} label={t('settings.safetyCenter')} sub={t('settings.safetyCenterSub')} to="/safety" />
            <RowLink darkMode={darkMode} icon={<FileText size={19} />} label={t('settings.terms')} sub={t('settings.termsSub', { name: BRAND.name })} to="/terms" />
            <RowLink darkMode={darkMode} icon={<Shield size={19} />} label={t('settings.privacy')} sub={t('settings.privacySub')} to="/privacy" />
            <RowLink darkMode={darkMode} icon={<Cookie size={19} />} label={t('settings.cookies')} sub={t('settings.cookiesSub')} to="/cookies" />
          </SettingsSection>

          {!isGuest && (
            <SettingsSection id="settings-delete" label={t('settings.accountDeletion')} danger>
              <RowLink darkMode={darkMode} icon={<Trash2 size={19} />} label={t('settings.deleteAccount')} sub={t('settings.deleteAccountSub')} onClick={() => setShowDeleteConfirm(true)} danger />
            </SettingsSection>
          )}
        </div>
      </div>

      {/* ── Footer ── */}
      <div style={{
        textAlign: 'center', marginTop: 44, padding: '0 24px 16px',
        maxWidth: isDesktop ? 1040 : 'none',
        marginLeft: isDesktop ? 'auto' : undefined,
        marginRight: isDesktop ? 'auto' : undefined,
      }}>
        <div style={{ fontSize: 11, color: subText, letterSpacing: '0.01em' }}>
          {BRAND.name} · v{BRAND.appVersion}
        </div>
      </div>

      {showChangePassword && (
        <ChangePasswordSheet
          darkMode={darkMode}
          onClose={() => setShowChangePassword(false)}
          onDone={() => { setShowChangePassword(false); toast.success('Password updated'); }}
        />
      )}

      {/* ── Delete Confirmation Modal (bottom sheet) ── */}
      {showDeleteConfirm && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 9000,
            background: 'rgba(0,0,0,0.65)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
            padding: '0 0 env(safe-area-inset-bottom, 0px)',
            animation: 'fadeIn 0.25s ease',
          }}
          onClick={closeDeleteSheet}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-account-title"
            onSubmit={handleDeleteAccount}
            onClick={e => e.stopPropagation()}
            style={{
              background: cardBg,
              borderRadius: '24px 24px 0 0',
              padding: '8px 0 0',
              maxWidth: 480, width: '100%',
              boxShadow: '0 -8px 48px rgba(0,0,0,0.4)',
              border: `1px solid ${border}`,
              borderBottom: 'none',
              animation: 'slideUp 0.3s cubic-bezier(0.34,1.56,0.64,1)',
            }}
          >
            {/* Drag handle */}
            <div style={{
              width: 36, height: 4, borderRadius: 2,
              background: darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)',
              margin: '0 auto 24px',
            }} />

            {/* Icon */}
            <div style={{
              width: 68, height: 68, borderRadius: '50%',
              background: 'rgba(239,68,68,0.1)',
              border: '2px solid rgba(239,68,68,0.22)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              margin: '0 auto 20px',
            }}>
              <Trash2 color={red} size={28} aria-hidden="true" />
            </div>

            <h3 id="delete-account-title" style={{
              fontSize: 20, fontWeight: 700, textAlign: 'center', margin: '0 0 10px',
              color: text, fontFamily: 'var(--font-heading)', letterSpacing: '-0.01em',
            }}>
              Delete your account?
            </h3>
            <p style={{
              fontSize: 13.5, color: subText, textAlign: 'center', lineHeight: 1.65,
              margin: '0 28px 6px',
            }}>
              This is <strong style={{ color: red, fontWeight: 700 }}>permanent and irreversible</strong>.
              Review the balance information below before continuing. Some records may be retained for legal, payment, or safety purposes; this does not remove copies held by other people.
            </p>

            {/* Warning chips */}
            <div style={{
              display: 'flex', gap: 8, justifyContent: 'center',
              flexWrap: 'wrap', margin: '16px 28px 28px',
            }}>
              {['Account deleted', 'Access removed', 'Balances lost'].map(item => (
                <span key={item} style={{
                  fontSize: 11, fontWeight: 600,
                  color: red,
                  background: 'rgba(239,68,68,0.08)',
                  border: '1px solid rgba(239,68,68,0.18)',
                  borderRadius: 20, padding: '4px 11px',
                }}>✕ {item}</span>
              ))}
            </div>

            {forfeit === null && (
              <div style={{ margin: '0 20px 16px', fontSize: 13, color: text, opacity: 0.7 }}>Checking your balances…</div>
            )}
            {(forfeit === 'error' || forfeit?.hasValue) && (
              <div role="note" style={{
                margin: '0 20px 16px', padding: '12px 14px', borderRadius: 12,
                background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)',
                fontSize: 13, lineHeight: 1.5, color: text,
              }}>
                {forfeit === 'error' ? (
                  <>We couldn't check your balances. Any coins, earnings or referral balance you still have will be lost.</>
                ) : (
                  <>
                    <div style={{ fontWeight: 700, marginBottom: 6 }}>These balances will be permanently lost if you delete your account:</div>
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {forfeit.coins > 0 && <li><strong>{forfeit.coins.toLocaleString('en-IN')}</strong> coins</li>}
                      {forfeit.promoCoins > 0 && <li><strong>{forfeit.promoCoins.toLocaleString('en-IN')}</strong> promo coins</li>}
                      {forfeit.unpaidEarningsPaise > 0 && <li><strong>₹{(forfeit.unpaidEarningsPaise / 100).toFixed(2)}</strong> in unwithdrawn earnings</li>}
                      {forfeit.referralBalancePaise > 0 && <li><strong>₹{(forfeit.referralBalancePaise / 100).toFixed(2)}</strong> referral balance</li>}
                      {forfeit.pendingWithdrawalPaise > 0 && <li><strong>₹{(forfeit.pendingWithdrawalPaise / 100).toFixed(2)}</strong> in a payout still being processed</li>}
                    </ul>
                    {forfeitHasPayout && (
                      <Link to="/coins" style={{ display: 'inline-block', marginTop: 6, color: '#D97706', fontWeight: 700 }}>Withdraw first →</Link>
                    )}
                  </>
                )}
                <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 10, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={forfeitAck}
                    onChange={e => { setForfeitAck(e.target.checked); setDeleteError(''); }}
                    disabled={deleting}
                    style={{ marginTop: 3 }}
                  />
                  <span>I understand these balances will be lost and cannot be recovered.</span>
                </label>
              </div>
            )}

            {/* Password (or typed DELETE for passwordless accounts) */}
            <div style={{ padding: '0 20px 8px' }}>
              <input
                type={needsPassword ? 'password' : 'text'}
                autoComplete={needsPassword ? 'current-password' : 'off'}
                autoFocus
                aria-label={needsPassword ? 'Password' : 'Type DELETE to confirm'}
                aria-invalid={!!deleteError}
                placeholder={needsPassword ? 'Enter your password to confirm' : 'Type DELETE to confirm'}
                value={deleteInput}
                onChange={e => { setDeleteInput(e.target.value); setDeleteError(''); }}
                disabled={deleting}
                style={{
                  width: '100%',
                  padding: '12px 14px',
                  borderRadius: 12,
                  border: `1.5px solid ${deleteError ? red : border}`,
                  background: darkMode ? 'rgba(255,255,255,0.05)' : '#f9fafb',
                  color: text,
                  fontSize: 16,
                  outline: 'none',
                  boxSizing: 'border-box',
                  fontFamily: 'var(--font-body)',
                  transition: 'border-color 0.15s',
                }}
              />
              {deleteError && (
                <div role="alert" style={{ fontSize: 12, color: red, marginTop: 6, paddingLeft: 2 }}>
                  {deleteError}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10, padding: '12px 20px 32px' }}>
              <button
                type="button"
                onClick={closeDeleteSheet}
                disabled={deleting}
                style={{
                  flex: 1, padding: '14px', borderRadius: 14,
                  border: `1.5px solid ${border}`,
                  background: 'transparent', color: text,
                  fontWeight: 600, fontSize: 14, cursor: 'pointer',
                  fontFamily: 'var(--font-body)',
                  transition: 'background 0.15s',
                }}
                onMouseEnter={e => (e.currentTarget.style.background = darkMode ? 'rgba(255,255,255,0.05)' : '#f4f5f9')}
                onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleting}
                style={{
                  flex: 1, padding: '14px', borderRadius: 14, border: 'none',
                  background: deleting ? '#9ca3af' : 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                  color: '#fff', fontWeight: 700, fontSize: 14,
                  cursor: deleting ? 'not-allowed' : 'pointer',
                  fontFamily: 'var(--font-body)',
                  transition: 'opacity 0.15s',
                  boxShadow: deleting ? 'none' : '0 4px 16px rgba(239,68,68,0.35)',
                }}
              >
                {deleting ? 'Deleting…' : 'Delete Forever'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
