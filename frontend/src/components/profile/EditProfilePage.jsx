import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import {
  Camera, Check, LockKeyhole, Search, X, AlertCircle, Mic, User, Sparkles, Heart,
  Play, Pause, ChevronRight,
} from 'lucide-react';
import { profileAPI } from '../../api';
import { refreshUser } from '../../utils/user';
import { useProfileQuery, PROFILE_QUERY_KEY } from '../../hooks/useProfileQuery';
import { getStoredPrefs, PREF_MOOD_OPTS, PREF_PURPOSE_OPTS } from '../../config/matchPrefs';
import { getGenderAccent, isEarnerGender } from '../../utils/genderAccent';
import { useTheme } from '../../context/ThemeContext';
import UserAvatar from '../shared/UserAvatar';
import { useVoicePlayer } from '../../hooks/useVoicePlayer';
import useFunRomanticEnabled from '../../hooks/useFunRomanticEnabled';
import AvatarStylePicker from './AvatarStylePicker';
import VoiceRecorder from './VoiceRecorder';
import LocationPicker from './LocationPicker';
import useUnsavedChangesGuard from './useUnsavedChangesGuard';
import {
  INTEREST_GROUPS, MAX_INTERESTS, normalizeInterests, PERSONALITY_FIELDS, LIMITS,
  LANGUAGE_OPTIONS, MAX_LANGUAGES, normalizeLanguages, GENDER_VALUES, genderLabel,
} from './profileOptions';
import styles from './EditProfilePage.module.css';

// Raw pick limit; photos are shrunk below the server's 5 MB cap before upload (utils/imageCompress).
const MAX_PHOTO_BYTES = 25 * 1024 * 1024;
const NAME_LOCK_DAYS = 15;

const SECTIONS = [
  { id: 'photo', icon: Camera },
  { id: 'about', icon: User, labelKey: 'profileInfo' },
  { id: 'vibe', icon: Sparkles },
  { id: 'interests', icon: Heart, labelKey: 'interestsPersonality' },
];

// Length limit per form field (for the "too long" message)
const LIMIT_FOR = {
  name: LIMITS.name,
  status_message: LIMITS.status,
  bio: LIMITS.bio,
  opener_message: LIMITS.opener,
};

function parseLocation(str) {
  if (!str) return { city: '', country: '' };
  const i = str.lastIndexOf(',');
  if (i === -1) return { city: str.trim(), country: '' };
  return { city: str.slice(0, i).trim(), country: str.slice(i + 1).trim() };
}

function initialForm(profile) {
  const prefs = getStoredPrefs();
  const loc = parseLocation(profile.location);
  return {
    name: profile.name || '',
    age: profile.age ? String(profile.age) : '',
    gender: (profile.gender || '').toLowerCase(),
    country: profile.country || loc.country || '',
    city: profile.city || loc.city || '',
    locality: profile.locality || '',
    status_message: profile.status_message || '',
    // "In my own words" was folded into Bio; carry it over when Bio is empty
    bio: profile.bio || (profile.character_bio || '').slice(0, LIMITS.bio),
    opener_message: profile.opener_message || '',
    match_mood: profile.match_mood || prefs.mood || '',
    interests: normalizeInterests(profile.interests),
    match_purpose: profile.match_purpose || prefs.purpose || '',
    conflict_resolution: profile.conflict_resolution || '',
    languages: normalizeLanguages(
      Array.isArray(profile.languages) && profile.languages.length
        ? profile.languages
        : profile.language
        ? [profile.language]
        : []
    ),
    respect_commitment: profile.respect_commitment || '',
    naughty_mode: !!profile.naughty_mode,
  };
}

function validate(form) {
  const e = {};
  if (!form.name.trim()) e.name = 'editProfile.errors.nameRequired';
  else if (form.name.trim().length > LIMITS.name) e.name = 'editProfile.errors.tooLong';
  if (form.age) {
    const n = Number(form.age);
    if (!Number.isInteger(n) || n < 18 || n > 99) e.age = 'editProfile.errors.age';
  }
  if (form.status_message.length > LIMITS.status) e.status_message = 'editProfile.errors.tooLong';
  if (form.bio.length > LIMITS.bio) e.bio = 'editProfile.errors.tooLong';
  if (form.opener_message.length > LIMITS.opener) e.opener_message = 'editProfile.errors.tooLong';
  if (form.interests.length > MAX_INTERESTS) e.interests = 'editProfile.errors.tooManyInterests';
  if (form.languages.length > MAX_LANGUAGES) e.languages = 'editProfile.errors.tooManyLanguages';
  return e;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function buildPayload(form, initial, profile, genderLocked) {
  const p = {};
  const changed = (k) => !same(form[k], initial[k]);
  const text = (v) => v.trim() || null;
  if (changed('name')) p.name = form.name.trim();
  if (changed('age')) p.age = form.age ? Number(form.age) : null;
  if (changed('gender') && !genderLocked && form.gender) p.gender = form.gender;
  if (changed('country') || changed('city') || changed('locality')) {
    p.country = form.country || null;
    p.city = form.city || null;
    p.locality = form.locality || null;
  }
  ['status_message', 'opener_message'].forEach((k) => {
    if (changed(k)) p[k] = text(form[k]);
  });
  if (changed('bio') || (!profile.bio && form.bio)) p.bio = text(form.bio);
  // relationship_goal is derived from match_purpose on the server
  ['conflict_resolution', 'respect_commitment'].forEach((k) => {
    if (changed(k)) p[k] = form[k] || null;
  });
  if (changed('interests')) p.interests = form.interests;
  if (changed('languages')) p.languages = form.languages;
  // Vibe/purpose: also persist the locally stored choice the first time the server has none.
  if (changed('match_mood') || (!profile.match_mood && form.match_mood)) p.match_mood = form.match_mood || null;
  if (changed('match_purpose') || (!profile.match_purpose && form.match_purpose)) p.match_purpose = form.match_purpose || null;
  if (changed('naughty_mode')) p.naughty_mode = form.naughty_mode;
  return p;
}

function syncMatchPrefs(form) {
  try {
    const existing = JSON.parse(localStorage.getItem('matchPrefs') || '{}') || {};
    const next = { ...existing };
    if (form.match_mood) next.mood = form.match_mood;
    if (form.match_purpose) next.purpose = form.match_purpose;
    localStorage.setItem('matchPrefs', JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}

function Counter({ value, max }) {
  const over = value > max;
  return (
    <span className={`${styles.counter} ${over ? styles.counterOver : ''}`} aria-live="polite">
      {value}/{max}
    </span>
  );
}

function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} className={styles.fieldError} role="alert">
      <AlertCircle size={13} aria-hidden="true" /> {message}
    </p>
  );
}

function Section({ id, title, desc, children, highlight, noHeader }) {
  return (
    <section
      id={`edit-${id}`}
      data-section={id}
      className={`${styles.section} ${highlight ? styles.sectionHighlight : ''}`}
      aria-labelledby={`edit-${id}-title`}
    >
      {!noHeader && (
        <header className={styles.sectionHead}>
          <h2 id={`edit-${id}-title`} className={styles.sectionTitle}>
            {title}
          </h2>
          {desc && <p className={styles.sectionDesc}>{desc}</p>}
        </header>
      )}
      {children}
    </section>
  );
}

function Popup({ title, subtitle, icon, onClose, style, children }) {
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className={styles.popupBackdrop}
      style={style}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.popup}>
        <div className={styles.popupHead}>
          {icon && <span className={styles.popupIcon}>{icon}</span>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className={styles.popupTitle}>{title}</h2>
            {subtitle && <p className={styles.popupSub}>{subtitle}</p>}
          </div>
          <button type="button" className={styles.popupClose} onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className={styles.popupBody}>{children}</div>
      </div>
    </div>,
    document.body
  );
}

function VoiceRow({ url, duration, title, onRecord }) {
  const { playing, loading, progress, error, toggle } = useVoicePlayer(url);
  const sub = !url
    ? 'Not recorded yet'
    : error
    ? "Couldn't play — tap to retry"
    : playing
    ? 'Playing...'
    : duration
    ? `0:${String(Math.round(duration)).padStart(2, '0')} clip`
    : 'Tap play to listen';

  return (
    <div className={styles.vRow}>
      <button
        type="button"
        onClick={toggle}
        disabled={!url}
        className={`${styles.vPlay} ${playing ? styles.vPlaying : ''}`}
        aria-label={playing ? 'Pause voice intro' : 'Play voice intro'}
      >
        {loading ? (
          <span className={styles.btnSpinner} />
        ) : playing ? (
          <Pause size={15} fill="currentColor" aria-hidden="true" />
        ) : (
          <Play size={15} fill="currentColor" style={{ marginLeft: 2 }} aria-hidden="true" />
        )}
      </button>
      <div className={styles.vMeta}>
        <span className={styles.vTitle}>{title}</span>
        <span className={styles.vSub}>{sub}</span>
        {(playing || progress > 0) && (
          <span className={styles.vBar}>
            <span style={{ width: `${progress * 100}%` }} />
          </span>
        )}
      </div>
      <button type="button" className={styles.vRec} onClick={onRecord}>
        <Mic size={13} aria-hidden="true" /> {url ? 'Re-record' : 'Record'}
      </button>
    </div>
  );
}

// Navbar and other views read the app-level user and its stored copy, not the profile query
function syncUserPicture(url, onUserUpdate) {
  if (!url) return;
  onUserUpdate?.((u) => (u ? { ...u, profile_picture: url } : u)); // optimistic; reconciled just below
  void refreshUser();
}

export default function EditProfilePage({ onUserUpdate }) {
  const { t } = useTranslation();
  const funRomanticEnabled = useFunRomanticEnabled();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { darkMode } = useTheme();
  const { data: profile, refetch, isLoading, isError } = useProfileQuery({ enabled: true });

  const [form, setForm] = useState(null);
  const [initial, setInitial] = useState(null);
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState({});
  const [serverErrors, setServerErrors] = useState({});
  const [saveState, setSaveState] = useState('idle'); // idle | saving | saved | error
  const [saveError, setSaveError] = useState('');
  const [photoState, setPhotoState] = useState({ uploading: false, preview: null, error: '' });
  const [showAvatarPicker, setShowAvatarPicker] = useState(false);
  const [langSearch, setLangSearch] = useState('');
  const [langPopupOpen, setLangPopupOpen] = useState(false);
  const [voicePopupOpen, setVoicePopupOpen] = useState(false);
  const [optPopup, setOptPopup] = useState(null); // 'purpose' | 'vibe' | null
  const [voiceUrl, setVoiceUrl] = useState(null);
  const [voiceDuration, setVoiceDuration] = useState(null);
  const [activeSection, setActiveSection] = useState('photo');
  const photoInputRef = useRef(null);
  const contentRef = useRef(null);

  const isGuest = profile?.account_type === 'guest';
  const isEarner = isEarnerGender(profile?.gender) || !!profile?.is_earner;
  const genderLocked = !!(profile?.onboarding_complete && profile?.gender);
  const nameUnlockAt = profile?.name_changed_at
    ? new Date(new Date(profile.name_changed_at).getTime() + NAME_LOCK_DAYS * 86400000)
    : null;
  const nameLocked = !!(nameUnlockAt && nameUnlockAt > new Date());
  const { accent, accentRgb } = getGenderAccent(form?.gender || profile?.gender || 'male', darkMode);

  useEffect(() => {
    if (profile && !form) {
      const init = initialForm(profile);
      setForm(init);
      setInitial(init);
    }
    if (profile) {
      if (profile.voice_intro_url) setVoiceUrl(profile.voice_intro_url);
      if (profile.voice_intro_duration_sec) setVoiceDuration(profile.voice_intro_duration_sec);
    }
  }, [profile, form]);

  const errors = useMemo(() => (form ? validate(form) : {}), [form]);
  const dirty = !!(form && initial && !same(form, initial));
  const saving = saveState === 'saving';
  const busy = saving || photoState.uploading;
  const guard = useUnsavedChangesGuard(dirty && !isGuest);

  // Clear "Saved" after a moment; editing again clears it immediately.
  useEffect(() => {
    if (saveState !== 'saved') return undefined;
    const id = setTimeout(() => setSaveState('idle'), 2500);
    return () => clearTimeout(id);
  }, [saveState]);

  useEffect(
    () => () => {
      if (photoState.preview) URL.revokeObjectURL(photoState.preview);
    },
    [photoState.preview]
  );

  // Deep links: /edit-profile with state.focus or #section
  const focusTarget =
    location.state?.focus ||
    (location.hash ? location.hash.slice(1).replace(/^edit-/, '').replace('voice-intro', 'photo') : null);

  useEffect(() => {
    if (!form || !focusTarget) return undefined;
    const target = focusTarget === 'voice' ? 'photo' : focusTarget;
    const id = setTimeout(() => scrollToSection(target), 150);
    return () => clearTimeout(id);
  }, [!!form, isGuest]); // eslint-disable-line react-hooks/exhaustive-deps

  const scrollToSection = (id) => {
    const el = document.getElementById(`edit-${id}`);
    if (!el) return;
    setActiveSection(id);
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const set = useCallback((patch) => {
    setForm((f) => ({ ...f, ...patch }));
    setSaveState((s) => (s === 'saved' || s === 'error' ? 'idle' : s));
    setServerErrors((se) => {
      const keys = Object.keys(patch).filter((k) => se[k]);
      if (!keys.length) return se;
      const next = { ...se };
      keys.forEach((k) => delete next[k]);
      return next;
    });
  }, []);

  // Highlight the section nav item for the section in view
  useEffect(() => {
    if (!form || typeof IntersectionObserver === 'undefined') return undefined;
    const nodes = contentRef.current?.querySelectorAll('[data-section]') || [];
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActiveSection(visible[0].target.dataset.section);
      },
      { rootMargin: '-96px 0px -55% 0px', threshold: 0 }
    );
    nodes.forEach((n) => obs.observe(n));
    return () => obs.disconnect();
  }, [!!form]); // eslint-disable-line react-hooks/exhaustive-deps

  const touch = (k) => setTouched((tc) => (tc[k] ? tc : { ...tc, [k]: true }));

  const errorFor = (k) => {
    if (serverErrors[k]) return serverErrors[k];
    if (errors[k] && (attempted || touched[k])) {
      return t(errors[k], {
        max: LIMIT_FOR[k] ?? (k === 'languages' ? MAX_LANGUAGES : MAX_INTERESTS),
      });
    }
    return undefined;
  };

  const goBack = () => guard.leave(() => navigate('/profile'));

  const handleSave = async (e) => {
    e?.preventDefault();
    if (!form || busy || isGuest) return;
    setAttempted(true);

    const firstError = Object.keys(errors)[0];
    if (firstError) {
      const el = document.getElementById(`field-${firstError}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus?.({ preventScroll: true });
      setSaveState('error');
      setSaveError(t('editProfile.status.fixErrors'));
      return;
    }

    if (!dirty) return;
    const payload = buildPayload(form, initial, profile, genderLocked);
    if (!Object.keys(payload).length) {
      setInitial(form);
      return;
    }

    setSaveState('saving');
    setSaveError('');
    try {
      const { data } = await profileAPI.updateProfile(payload);
      if (data?.profile) {
        queryClient.setQueryData(PROFILE_QUERY_KEY, (old) => ({ ...(old || {}), ...data.profile }));
      }
      syncMatchPrefs(form);
      setInitial(form);
      setAttempted(false);
      setTouched({});
      setSaveState('saved');
      refetch();
    } catch (err) {
      const d = err?.response?.data || {};
      const field = d.field;
      if (field && form[field] !== undefined) {
        setServerErrors({ [field]: d.error || t('editProfile.errors.invalid') });
        document.getElementById(`field-${field}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setSaveState('error');
      setSaveError(
        d.code === 'GENDER_LOCKED' ? t('editProfile.basics.genderLocked') : d.error || t('editProfile.status.failed')
      );
    }
  };

  const handlePhotoFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      setPhotoState((s) => ({ ...s, error: t('editProfile.photo.badType') }));
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhotoState((s) => ({ ...s, error: t('editProfile.photo.tooBig') }));
      return;
    }
    setPhotoState({ uploading: true, preview: URL.createObjectURL(file), error: '' });
    try {
      const res = await profileAPI.uploadPhoto(file);
      const fresh = (await refetch())?.data;
      syncUserPicture(
        res.data?.photoUrl || res.data?.url || res.data?.profile_picture || fresh?.profile_picture,
        onUserUpdate
      );
      setPhotoState({ uploading: false, preview: null, error: '' });
    } catch (err) {
      setPhotoState({
        uploading: false,
        preview: null,
        error: err?.response?.data?.error || t('editProfile.photo.failed'),
      });
    }
  };

  /* Loading / error */
  if (isLoading || (!form && !isError)) {
    return (
      <div className={styles.page} aria-busy="true">
        <div className={styles.centerState}>
          <span className={styles.spinner} aria-label={t('common.loading')} />
        </div>
      </div>
    );
  }

  if (isError || !form) {
    return (
      <div className={styles.page}>
        <div className={styles.centerState}>
          <AlertCircle size={36} color="var(--color-danger)" aria-hidden="true" />
          <p className={styles.stateTitle}>{t('editProfile.loadFailed')}</p>
          <button type="button" className={styles.primary} onClick={() => refetch()}>
            {t('common.retry')}
          </button>
        </div>
      </div>
    );
  }

  const statusText = saving
    ? t('editProfile.status.saving')
    : saveState === 'saved'
    ? t('editProfile.status.saved')
    : saveState === 'error'
    ? saveError
    : dirty
    ? t('editProfile.status.unsaved')
    : t('editProfile.status.allSaved');

  const statusTone =
    saveState === 'error'
      ? styles.statusError
      : saveState === 'saved'
      ? styles.statusOk
      : dirty
      ? styles.statusDirty
      : '';

  const visibleSections = isGuest ? SECTIONS.filter((s) => s.id === 'photo') : SECTIONS;

  const COUNTRY_LANGUAGES = {
    India: [
      'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Bengali', 'Punjabi', 'Gujarati',
      'Marathi', 'Urdu', 'Assamese', 'Odia', 'Sanskrit', 'Kashmiri', 'Sindhi', 'Maithili',
      'Konkani', 'Manipuri', 'Bhojpuri', 'Rajasthani', 'Haryanvi', 'Tulu', 'Nepali',
    ],
    Pakistan: ['Urdu', 'Punjabi', 'Sindhi', 'Pashto', 'Kashmiri'],
    Bangladesh: ['Bengali'],
    'Sri Lanka': ['Sinhala', 'Tamil'],
    Nepal: ['Nepali', 'Hindi'],
    Afghanistan: ['Pashto', 'Persian'],
    China: ['Mandarin', 'Cantonese'],
    Japan: ['Japanese'],
    'South Korea': ['Korean'],
    Indonesia: ['Indonesian', 'Javanese'],
    Malaysia: ['Malay', 'Tamil', 'Mandarin'],
    Philippines: ['Filipino', 'English'],
    Thailand: ['Thai'],
    Vietnam: ['Vietnamese'],
    Myanmar: ['Burmese'],
    Cambodia: ['Khmer'],
    Laos: ['Lao'],
    'Saudi Arabia': ['Arabic'],
    UAE: ['Arabic'],
    Iran: ['Persian'],
    Turkey: ['Turkish'],
    Azerbaijan: ['Azerbaijani'],
    Iraq: ['Arabic', 'Kurdish'],
    Russia: ['Russian'],
    Ukraine: ['Ukrainian'],
    Germany: ['German'],
    France: ['French'],
    Spain: ['Spanish'],
    Italy: ['Italian'],
    Portugal: ['Portuguese'],
    Netherlands: ['Dutch'],
    Poland: ['Polish'],
    'Czech Republic': ['Czech'],
    Slovakia: ['Slovak'],
    Serbia: ['Serbian'],
    Croatia: ['Croatian'],
    Romania: ['Romanian'],
    Sweden: ['Swedish'],
    Norway: ['Norwegian'],
    Denmark: ['Danish'],
    Finland: ['Finnish'],
    Greece: ['Greek'],
    USA: ['English', 'Spanish'],
    UK: ['English'],
    Australia: ['English'],
    Canada: ['English', 'French'],
    Brazil: ['Portuguese'],
    Mexico: ['Spanish'],
    Ethiopia: ['Amharic'],
    Nigeria: ['Hausa', 'Yoruba', 'Igbo', 'English'],
    Kenya: ['Swahili', 'English'],
    'South Africa': ['Zulu', 'Afrikaans', 'English'],
  };

  const countryLangSet =
    form.country && COUNTRY_LANGUAGES[form.country] ? new Set(COUNTRY_LANGUAGES[form.country]) : null;
  const baseLangs = countryLangSet
    ? LANGUAGE_OPTIONS.filter((l) => l.label === 'English' || countryLangSet.has(l.label))
    : LANGUAGE_OPTIONS;
  const filteredLangs = langSearch.trim()
    ? baseLangs.filter((l) => l.label.toLowerCase().includes(langSearch.trim().toLowerCase()))
    : baseLangs;

  const toggleIn = (key, value, max) => {
    const list = form[key];
    if (list.includes(value)) set({ [key]: list.filter((v) => v !== value) });
    else if (list.length < max) set({ [key]: [...list, value] });
  };

  const accentVars = { '--accent': accent, '--accent-rgb': accentRgb };

  const PICKERS = [
    {
      key: 'purpose',
      field: 'match_purpose',
      opts: PREF_PURPOSE_OPTS,
      label: t('editProfile.vibe.purpose'),
      optKey: 'purposeOptions',
      descKey: 'purposeDesc',
    },
    {
      key: 'vibe',
      field: 'match_mood',
      opts: PREF_MOOD_OPTS,
      label: t('editProfile.vibe.vibe'),
      optKey: 'vibeOptions',
      descKey: 'vibeDesc',
    },
  ];
  const activePicker = PICKERS.find((p) => p.key === optPopup);

  const fieldProps = (k) => ({
    id: `field-${k}`,
    'aria-invalid': !!errorFor(k) || undefined,
    'aria-describedby': errorFor(k) ? `field-${k}-error` : undefined,
    onBlur: () => touch(k),
  });

  return (
    <div className={styles.page} style={{ '--accent': accent, '--accent-rgb': accentRgb }}>
      <div className={styles.layout}>
        {/* Section nav: chips on mobile, rail on desktop */}
        {!isGuest && (
          <nav className={styles.sectionNav} aria-label={t('editProfile.sectionsNav')}>
            {visibleSections.map(({ id, icon: Icon, labelKey }) => (
              <button
                key={id}
                type="button"
                onClick={() => scrollToSection(id)}
                className={`${styles.navItem} ${activeSection === id ? styles.navItemActive : ''}`}
                aria-current={activeSection === id ? 'true' : undefined}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{t(`editProfile.sections.${labelKey || id}`)}</span>
              </button>
            ))}
          </nav>
        )}

        <form
          id="edit-profile-form"
          ref={contentRef}
          className={styles.content}
          onSubmit={handleSave}
          noValidate
          aria-busy={saving}
        >
          <fieldset className={styles.fields} disabled={saving}>
            {/* Photo & voice intro */}
            <Section
              id="photo"
              title={t(isGuest ? 'editProfile.sections.photoOnly' : 'editProfile.sections.photo')}
              desc={isEarner ? t('editProfile.photo.earnerDesc') : t('editProfile.photo.desc')}
              noHeader
            >
              <div
                style={{
                  position: 'relative',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 12,
                  padding: '16px 0 8px',
                }}
              >
                {!isGuest && (
                  <button
                    type="submit"
                    className={`${styles.photoSave} ${saveState === 'saved' ? styles.photoSaved : ''}`}
                    disabled={busy || (!dirty && saveState !== 'error')}
                  >
                    {saving ? (
                      <span className={styles.btnSpinner} aria-hidden="true" />
                    ) : saveState === 'saved' ? (
                      <Check size={13} aria-hidden="true" />
                    ) : null}
                    {saving
                      ? t('editProfile.saving')
                      : saveState === 'saved'
                      ? t('editProfile.status.saved')
                      : t('common.save')}
                  </button>
                )}

                {/* Avatar */}
                <div
                  style={{
                    position: 'relative',
                    display: 'inline-flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      padding: 3,
                      borderRadius: '50%',
                      background: 'linear-gradient(135deg, #f43f5e, #a855f7, #6366f1, #fbbf24)',
                      boxShadow: '0 4px 24px rgba(99,102,241,0.2)',
                    }}
                  >
                    <div style={{ padding: 3, borderRadius: '50%', background: 'var(--bg-card, #fff)' }}>
                      {photoState.preview ? (
                        <img
                          src={photoState.preview}
                          alt=""
                          style={{
                            width: 96,
                            height: 96,
                            borderRadius: '50%',
                            objectFit: 'cover',
                            display: 'block',
                          }}
                        />
                      ) : (
                        <UserAvatar user={profile} size={96} />
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowAvatarPicker(true)}
                    disabled={busy}
                    aria-label={t('editProfile.photo.change')}
                    style={{
                      position: 'absolute',
                      bottom: 26,
                      right: 2,
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      background: 'var(--accent, #6366f1)',
                      color: '#fff',
                      border: '2.5px solid var(--bg-card, #fff)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.18)',
                    }}
                  >
                    {photoState.uploading ? (
                      <span className={styles.btnSpinner} />
                    ) : (
                      <Camera size={12} aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAvatarPicker(true)}
                    disabled={busy}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--accent, #6366f1)',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: busy ? 'not-allowed' : 'pointer',
                      fontFamily: 'inherit',
                      opacity: busy ? 0.5 : 1,
                      padding: 0,
                      letterSpacing: '0.01em',
                      textDecoration: 'underline',
                      textDecorationThickness: '1.5px',
                      textUnderlineOffset: '3px',
                    }}
                  >
                    {photoState.uploading ? t('editProfile.photo.uploading') : 'Update photo'}
                  </button>
                </div>

                {photoState.error && (
                  <p className={styles.fieldError} role="alert">
                    <AlertCircle size={13} aria-hidden="true" /> {photoState.error}
                  </p>
                )}
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={handlePhotoFile}
                />
              </div>

              {isGuest && (
                <div className={styles.upgrade}>
                  <p className={styles.upgradeTitle}>{t('editProfile.guest.title')}</p>
                  <p className={styles.hint}>{t('editProfile.guest.desc')}</p>
                  <button
                    type="button"
                    className={styles.primary}
                    onClick={() => window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required'))}
                  >
                    {t('editProfile.guest.cta')}
                  </button>
                </div>
              )}
            </Section>

            {!isGuest && (
              <>
                {/* Basics + Location + About grouped */}
                <Section id="about" title="Profile info">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
                    {/* Voice intro */}
                    <div className={styles.divided}>
                      <VoiceRow
                        url={voiceUrl}
                        duration={voiceDuration}
                        title={t('profile.voice.title')}
                        onRecord={() => setVoicePopupOpen(true)}
                      />
                    </div>

                    {voicePopupOpen && (
                      <Popup
                        title={t('profile.voice.title')}
                        style={accentVars}
                        subtitle={
                          isEarner ? t('editProfile.voice.earnerHint') : t('editProfile.voice.hint')
                        }
                        icon={<Mic size={18} aria-hidden="true" />}
                        onClose={() => setVoicePopupOpen(false)}
                      >
                        <VoiceRecorder
                          initialUrl={voiceUrl}
                          initialDuration={voiceDuration}
                          scriptContext={{
                            name: form.name || profile.name,
                            city: form.city,
                            languages: form.languages,
                            purpose: form.match_purpose,
                            vibe: form.match_mood,
                            interests: form.interests,
                            isEarner,
                          }}
                          onChange={(v) => {
                            setVoiceUrl(v?.voice_intro_url ?? null);
                            setVoiceDuration(v?.voice_intro_duration_sec ?? null);
                          }}
                        />
                      </Popup>
                    )}

                    {/* Name · Age · Gender */}
                    <div className={styles.divided}>
                      <div className={styles.compactRow}>
                        <div className={styles.field}>
                          <label htmlFor="field-name" className={styles.label}>
                            {t('editProfile.basics.name')}
                          </label>
                          {nameLocked ? (
                            <div
                              id="field-name"
                              className={`${styles.input} ${styles.inputSm} ${styles.inputLocked}`}
                            >
                              <span>{form.name}</span>
                              <LockKeyhole size={12} aria-hidden="true" />
                            </div>
                          ) : (
                            <input
                              className={`${styles.input} ${styles.inputSm}`}
                              autoComplete="name"
                              maxLength={LIMITS.name + 10}
                              value={form.name}
                              onChange={(e) => set({ name: e.target.value })}
                              placeholder={t('editProfile.basics.namePlaceholder')}
                              {...fieldProps('name')}
                            />
                          )}
                        </div>

                        <div className={styles.field}>
                          <label htmlFor="field-age" className={styles.label}>
                            {t('editProfile.basics.age')}
                          </label>
                          <input
                            className={`${styles.input} ${styles.inputSm}`}
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            value={form.age}
                            onChange={(e) => set({ age: e.target.value.replace(/\D/g, '') })}
                            placeholder="18+"
                            {...fieldProps('age')}
                          />
                        </div>

                        <div className={styles.field}>
                          <span className={styles.label}>{t('editProfile.basics.gender')}</span>
                          {genderLocked ? (
                            <div
                              className={`${styles.input} ${styles.inputSm} ${styles.inputLocked}`}
                              title={t('editProfile.basics.genderLocked')}
                            >
                              <span>{genderLabel(t, form.gender) || t('editProfile.basics.unset')}</span>
                              <LockKeyhole size={12} aria-hidden="true" />
                            </div>
                          ) : (
                            <select
                              className={`${styles.input} ${styles.inputSm}`}
                              value={form.gender}
                              aria-label={t('editProfile.basics.gender')}
                              onChange={(e) => set({ gender: e.target.value })}
                            >
                              <option value="" disabled>
                                —
                              </option>
                              {GENDER_VALUES.map((g) => (
                                <option key={g} value={g}>
                                  {genderLabel(t, g)}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>

                      <FieldError id="field-name-error" message={errorFor('name')} />
                      <FieldError id="field-age-error" message={errorFor('age')} />

                      {nameLocked ? (
                        <p className={styles.hint} style={{ marginTop: 6 }}>
                          <LockKeyhole size={11} aria-hidden="true" /> You can change your name again on{' '}
                          {nameUnlockAt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                        </p>
                      ) : (
                        profile.onboarding_complete &&
                        form.name.trim() !== initial.name.trim() && (
                          <p className={styles.hint} style={{ marginTop: 6 }}>
                            After saving, your name stays locked for {NAME_LOCK_DAYS} days.
                          </p>
                        )
                      )}
                    </div>

                    {/* Location row */}
                    <div
                      style={{
                        paddingBottom: 12,
                        marginBottom: 12,
                        borderBottom: '1px solid var(--border-color)',
                      }}
                    >
                      <LocationPicker
                        value={{ country: form.country, city: form.city, locality: form.locality }}
                        onChange={(v) => set(v)}
                        disabled={saving}
                        idPrefix="edit-location"
                      />
                    </div>

                    {/* Status */}
                    <div
                      style={{
                        paddingBottom: 12,
                        marginBottom: 12,
                        borderBottom: '1px solid var(--border-color)',
                      }}
                    >
                      <div className={styles.labelRow}>
                        <label htmlFor="field-status_message" className={styles.label}>
                          {t('editProfile.about.status')}
                        </label>
                        <Counter value={form.status_message.length} max={LIMITS.status} />
                      </div>
                      <input
                        className={styles.input}
                        value={form.status_message}
                        onChange={(e) => set({ status_message: e.target.value })}
                        placeholder={t('editProfile.about.statusPlaceholder')}
                        {...fieldProps('status_message')}
                      />
                      <FieldError id="field-status_message-error" message={errorFor('status_message')} />
                    </div>

                    {/* Bio */}
                    <div
                      style={
                        isEarner
                          ? {
                              paddingBottom: 12,
                              marginBottom: 12,
                              borderBottom: '1px solid var(--border-color)',
                            }
                          : {}
                      }
                    >
                      <div className={styles.labelRow}>
                        <label htmlFor="field-bio" className={styles.label}>
                          {t('editProfile.about.bio')}
                        </label>
                        <Counter value={form.bio.length} max={LIMITS.bio} />
                      </div>
                      <textarea
                        className={`${styles.input} ${styles.textarea}`}
                        rows={3}
                        value={form.bio}
                        onChange={(e) => set({ bio: e.target.value })}
                        placeholder={t('editProfile.about.bioPlaceholder')}
                        {...fieldProps('bio')}
                      />
                      <FieldError id="field-bio-error" message={errorFor('bio')} />
                    </div>

                    {/* Opener (payers only) */}
                    {!isEarner && (
                      <div>
                        <div className={styles.labelRow}>
                          <label htmlFor="field-opener_message" className={styles.label}>
                            {t('editProfile.about.opener')}
                          </label>
                          <Counter value={form.opener_message.length} max={LIMITS.opener} />
                        </div>
                        <textarea
                          className={`${styles.input} ${styles.textarea}`}
                          rows={3}
                          value={form.opener_message}
                          onChange={(e) => set({ opener_message: e.target.value })}
                          placeholder={t('editProfile.about.openerPlaceholder')}
                          {...fieldProps('opener_message')}
                        />
                        <FieldError id="field-opener_message-error" message={errorFor('opener_message')} />
                        {!errorFor('opener_message') && (
                          <p className={styles.hint}>{t('editProfile.about.openerHint')}</p>
                        )}
                      </div>
                    )}
                  </div>
                </Section>

                {/* Vibe & purpose */}
                <Section id="vibe" title={t('editProfile.sections.vibe')} noHeader>
                  <div className={styles.pickList}>
                    {PICKERS.map((p) => {
                      const cur = p.opts.find((o) => o.value === form[p.field]);
                      return (
                        <button
                          key={p.key}
                          type="button"
                          className={styles.pickRow}
                          onClick={() => setOptPopup(p.key)}
                        >
                          <span className={styles.pickIcon}>
                            {cur ? cur.icon(16, 'currentColor') : <Sparkles size={16} aria-hidden="true" />}
                          </span>
                          <span className={styles.pickText}>
                            <span className={styles.pickLabel}>{p.label}</span>
                            <span className={styles.pickValue}>
                              {cur ? t(`profile.${p.optKey}.${cur.value}`) : 'Not set'}
                            </span>
                          </span>
                          <ChevronRight size={16} className={styles.pickChevron} aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>

                  {/* Naughty mode toggle — only while an admin has it enabled */}
                  {funRomanticEnabled && (
                    <button
                      type="button"
                      className={styles.toggleRow}
                      role="switch"
                      aria-checked={form.naughty_mode}
                      onClick={() => set({ naughty_mode: !form.naughty_mode })}
                    >
                      <span className={styles.toggleIcon}>🔥</span>
                      <span className={styles.toggleText}>
                        <span className={styles.toggleLabel}>{t('editProfile.vibe.naughtyLabel')}</span>
                        <span className={styles.toggleDesc}>{t('editProfile.vibe.naughtyDesc')}</span>
                      </span>
                      <span
                        className={`${styles.toggleSwitch} ${form.naughty_mode ? styles.toggleOn : ''}`}
                        aria-hidden="true"
                      >
                        <span className={styles.toggleThumb} />
                      </span>
                    </button>
                  )}

                  {activePicker && (
                    <Popup
                      title={activePicker.label}
                      subtitle={t('editProfile.vibe.desc')}
                      style={accentVars}
                      icon={<Sparkles size={18} aria-hidden="true" />}
                      onClose={() => setOptPopup(null)}
                    >
                      <div className={styles.optList} role="radiogroup" aria-label={activePicker.label}>
                        {activePicker.opts.map((o) => {
                          const on = form[activePicker.field] === o.value;
                          return (
                            <button
                              key={o.value}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              className={`${styles.optRow} ${on ? styles.optRowOn : ''}`}
                              onClick={() => {
                                set({ [activePicker.field]: o.value });
                                setOptPopup(null);
                              }}
                            >
                              <span className={styles.optionIcon}>{o.icon(18, 'currentColor')}</span>
                              <span style={{ flex: 1, minWidth: 0 }}>
                                <span className={styles.optionLabel}>
                                  {t(`profile.${activePicker.optKey}.${o.value}`)}
                                </span>
                                <span className={styles.optionDesc}>
                                  {t(`profile.${activePicker.descKey}.${o.value}`)}
                                </span>
                              </span>
                              {on && <Check size={16} className={styles.optRowCheck} aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                    </Popup>
                  )}
                </Section>

                {/* Interests & personality */}
                <Section
                  id="interests"
                  title={t('editProfile.sections.interestsPersonality')}
                  desc={t('editProfile.interestsPersonality.desc')}
                >
                  <div className={styles.subBlock}>
                    <h3 className={styles.subTitle}>{t('editProfile.sections.interests')}</h3>
                    <p className={styles.subHint}>
                      {t('editProfile.interests.desc', {
                        count: form.interests.length,
                        max: MAX_INTERESTS,
                      })}
                    </p>
                    <div
                      className={styles.interestGroups}
                      id="field-interests"
                      role="group"
                      aria-label={t('editProfile.sections.interests')}
                    >
                      {INTEREST_GROUPS.map((group) => (
                        <div key={group.id} className={styles.interestGroup}>
                          <div className={styles.interestGroupTitle}>
                            {t(`editProfile.interests.groups.${group.id}`)}
                          </div>
                          <div className={styles.chips}>
                            {group.keys.map((key) => {
                              const on = form.interests.includes(key);
                              const maxed = !on && form.interests.length >= MAX_INTERESTS;
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  aria-pressed={on}
                                  disabled={maxed}
                                  className={`${styles.chip} ${on ? styles.chipOn : ''}`}
                                  onClick={() => toggleIn('interests', key, MAX_INTERESTS)}
                                >
                                  {t(`profile.interestTags.${key}`)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                    <FieldError id="field-interests-error" message={errorFor('interests')} />
                  </div>

                  <div id="edit-languages" className={styles.subBlock}>
                    <h3 className={styles.subTitle}>{t('editProfile.sections.languages')}</h3>
                    <p className={styles.subHint}>
                      {t('editProfile.languages.desc', {
                        count: form.languages.length,
                        max: MAX_LANGUAGES,
                      })}
                    </p>
                    {form.languages.length > 0 && (
                      <div className={styles.chips} style={{ marginBottom: 12 }}>
                        {form.languages.map((label) => (
                          <button
                            key={label}
                            type="button"
                            className={`${styles.chip} ${styles.chipOn}`}
                            onClick={() => toggleIn('languages', label, MAX_LANGUAGES)}
                            aria-label={t('editProfile.languages.remove', { language: label })}
                          >
                            {label} <X size={13} aria-hidden="true" />
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setLangSearch('');
                        setLangPopupOpen(true);
                      }}
                      className={styles.primary}
                      style={{ width: '100%', marginTop: 4 }}
                    >
                      <Search size={14} aria-hidden="true" style={{ marginRight: 6 }} />
                      {t('editProfile.languages.search')}
                    </button>
                    <FieldError id="field-languages-error" message={errorFor('languages')} />

                    {langPopupOpen &&
                      createPortal(
                        <div
                          role="dialog"
                          aria-modal="true"
                          aria-label={t('editProfile.sections.languages')}
                          style={{
                            position: 'fixed',
                            inset: 0,
                            zIndex: 9999,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            background: 'rgba(0,0,0,0.45)',
                            padding: 16,
                          }}
                          onClick={(e) => {
                            if (e.target === e.currentTarget) setLangPopupOpen(false);
                          }}
                        >
                          <div
                            style={{
                              background: 'var(--color-surface, #fff)',
                              borderRadius: 16,
                              width: '100%',
                              maxWidth: 420,
                              maxHeight: '80vh',
                              display: 'flex',
                              flexDirection: 'column',
                              overflow: 'hidden',
                              boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '16px 16px 12px',
                                borderBottom: '1px solid rgba(0,0,0,0.08)',
                              }}
                            >
                              <span style={{ fontWeight: 700, fontSize: 15 }}>
                                {t('editProfile.sections.languages')}
                              </span>
                              <button
                                type="button"
                                onClick={() => setLangPopupOpen(false)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  cursor: 'pointer',
                                  padding: 4,
                                  color: 'inherit',
                                  opacity: 0.6,
                                }}
                              >
                                <X size={18} />
                              </button>
                            </div>
                            <div style={{ padding: '10px 16px', borderBottom: '1px solid rgba(0,0,0,0.06)' }}>
                              <div className={styles.searchWrap}>
                                <Search size={15} aria-hidden="true" />
                                <input
                                  autoFocus
                                  type="search"
                                  value={langSearch}
                                  onChange={(e) => setLangSearch(e.target.value)}
                                  placeholder={t('editProfile.languages.search')}
                                  aria-label={t('editProfile.languages.search')}
                                />
                              </div>
                            </div>
                            <div
                              role="group"
                              aria-label={t('editProfile.sections.languages')}
                              style={{
                                overflowY: 'auto',
                                padding: '8px 12px',
                                flex: 1,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 4,
                              }}
                            >
                              {filteredLangs.map((l) => {
                                const on = form.languages.includes(l.label);
                                const maxed = !on && form.languages.length >= MAX_LANGUAGES;
                                return (
                                  <button
                                    key={l.code}
                                    type="button"
                                    disabled={maxed}
                                    onClick={() => toggleIn('languages', l.label, MAX_LANGUAGES)}
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 12,
                                      width: '100%',
                                      padding: '10px 14px',
                                      borderRadius: 10,
                                      border: on
                                        ? '1.5px solid #6366f1'
                                        : '1.5px solid transparent',
                                      background: on
                                        ? 'rgba(99,102,241,0.08)'
                                        : 'rgba(0,0,0,0.03)',
                                      cursor: maxed ? 'not-allowed' : 'pointer',
                                      opacity: maxed ? 0.4 : 1,
                                      textAlign: 'left',
                                      fontFamily: 'inherit',
                                      fontSize: 14,
                                      fontWeight: on ? 600 : 400,
                                      color: 'inherit',
                                      transition: 'all .15s',
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 18,
                                        height: 18,
                                        flexShrink: 0,
                                        borderRadius: 4,
                                        border: on
                                          ? '2px solid #6366f1'
                                          : '2px solid rgba(0,0,0,0.2)',
                                        background: on ? '#6366f1' : 'transparent',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        transition: 'all .15s',
                                      }}
                                    >
                                      {on && <Check size={11} color="#fff" aria-hidden="true" />}
                                    </span>
                                    <span style={{ flex: 1 }}>{l.label}</span>
                                  </button>
                                );
                              })}
                              {filteredLangs.length === 0 && (
                                <p className={styles.hint}>{t('editProfile.languages.none')}</p>
                              )}
                            </div>
                            <div style={{ padding: '12px 16px', borderTop: '1px solid rgba(0,0,0,0.08)' }}>
                              <button
                                type="button"
                                className={styles.primary}
                                style={{ width: '100%' }}
                                onClick={() => setLangPopupOpen(false)}
                              >
                                {t('common.done', 'Done')}
                              </button>
                            </div>
                          </div>
                        </div>,
                        document.body
                      )}
                  </div>

                  <div id="edit-personality" className={styles.subBlock}>
                    <h3 className={styles.subTitle}>{t('editProfile.sections.personality')}</h3>
                    <p className={styles.subHint}>{t('editProfile.personality.desc')}</p>
                    <div className={styles.stack}>
                      {PERSONALITY_FIELDS.map((f) => (
                        <div key={f.key} className={styles.field}>
                          <span className={styles.label} id={`label-${f.key}`}>
                            {t(`profile.personality.${f.key}.label`)}
                          </span>
                          <div
                            className={styles.chips}
                            role="radiogroup"
                            aria-labelledby={`label-${f.key}`}
                          >
                            {f.values.map((v) => {
                              const on = form[f.key] === v;
                              return (
                                <button
                                  key={v}
                                  type="button"
                                  role="radio"
                                  aria-checked={on}
                                  className={`${styles.chip} ${on ? styles.chipOn : ''}`}
                                  onClick={() => set({ [f.key]: on ? '' : v })}
                                >
                                  {t(`profile.personality.${f.key}.${v}`)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </Section>
              </>
            )}
          </fieldset>

          {!isGuest && (
            <div className={styles.bottomBar}>
              <button
                type="submit"
                className={styles.primary}
                disabled={busy || (!dirty && saveState !== 'error')}
              >
                {saving ? t('editProfile.saving') : t('editProfile.saveChanges')}
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Discard dialog (navigation blocker) */}
      {guard.blocked && (
        <div className={styles.dialogBackdrop} onClick={guard.cancel}>
          <div
            className={styles.dialog}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="discard-title"
            aria-describedby="discard-desc"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="discard-title" className={styles.dialogTitle}>
              {t('editProfile.discard.title')}
            </h2>
            <p id="discard-desc" className={styles.dialogText}>
              {t('editProfile.discard.desc')}
            </p>
            <div className={styles.dialogActions}>
              <button type="button" className={styles.secondary} onClick={guard.cancel} autoFocus>
                {t('editProfile.discard.keep')}
              </button>
              <button type="button" className={styles.danger} onClick={guard.proceed}>
                {t('editProfile.discard.leave')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showAvatarPicker && (
        <AvatarStylePicker
          userId={profile?.id}
          currentPicture={profile?.profile_picture}
          gender={form.gender || profile?.gender}
          onUploadPhoto={() => {
            setShowAvatarPicker(false);
            photoInputRef.current?.click();
          }}
          onSave={(key) => {
            setShowAvatarPicker(false);
            syncUserPicture(key, onUserUpdate);
            refetch();
          }}
          onClose={() => setShowAvatarPicker(false)}
        />
      )}
    </div>
  );
}
