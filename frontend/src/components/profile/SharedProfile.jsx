import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Mic, UserPlus, UserCheck, ExternalLink } from 'lucide-react';
import { profileAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';
import { useFollow } from '../../context/FollowContext';
import { getGenderAccent } from '../../utils/genderAccent';
import ProfileHero from './ProfileHero';
import { InterestsPersonalityCard, ConversationVibeCard } from './PublicProfileSections';
import styles from './ProfileLayout.module.css';

const NEUTRAL_ACCENT = { '--accent': 'var(--color-primary)', '--accent-rgb': '99,102,241' };

function readSessionUser() {
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    return u && u.id ? u : null;
  } catch { return null; }
}

function SharedSkeleton() {
  return (
    <div className={styles.page} style={NEUTRAL_ACCENT} aria-busy="true">
      <div className={styles.card}>
        <div className={styles.skel} style={{ height: 116, borderRadius: 0 }} />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, marginTop: -52, padding: '0 20px 22px' }}>
          <div className={styles.skel} style={{ width: 104, height: 104, borderRadius: '50%' }} />
          <div className={styles.skel} style={{ width: '45%', height: 20 }} />
          <div className={styles.skel} style={{ width: '60%', height: 14 }} />
          <div className={styles.skel} style={{ width: '100%', height: 46, borderRadius: 50, marginTop: 8 }} />
        </div>
      </div>
      <div className={styles.skel} style={{ height: 140, borderRadius: 22 }} />
    </div>
  );
}

/** Public share page (/share/profile/:uuid). Works signed out; Follow when signed in. */
export default function SharedProfile() {
  const { t } = useTranslation();
  const { userId } = useParams();
  const navigate = useNavigate();
  const { darkMode } = useTheme();
  const { isFollowing, toggleFollow } = useFollow();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [followBusy, setFollowBusy] = useState(false);
  const [followError, setFollowError] = useState('');

  const me = readSessionUser();
  const isMember = !!me && me.account_type !== 'guest' && !me.is_guest;
  const isSelf = !!me && String(me.uuid || me.id) === String(userId);
  const returnTo = `/share/profile/${userId}`;

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    profileAPI.getPublicProfile(userId)
      .then(res => { if (alive) setProfile(res.data.profile); })
      .catch(err => {
        if (!alive) return;
        setError(err?.response?.status === 404 || err?.response?.status === 400 ? t('profile.errors.notFound') : t('profile.errors.loadFailed'));
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [userId, t]);

  const signUp = () => navigate('/', { state: { returnTo } });

  const handleFollow = async () => {
    if (followBusy) return;
    const was = isFollowing(userId);
    setFollowBusy(true);
    setFollowError('');
    const now = await toggleFollow(userId);
    setFollowBusy(false);
    if (now === was) setFollowError(t('profile.toast.followFailed'));
  };

  if (loading) return <SharedSkeleton />;

  if (error || !profile) {
    return (
      <div className={styles.page} style={NEUTRAL_ACCENT}>
        <section className={`${styles.card} ${styles.errorState}`}>
          <div style={{ fontSize: 40, marginBottom: 12 }} aria-hidden="true">🔍</div>
          <p className={styles.errorTitle}>{error || t('profile.errors.notFound')}</p>
          <div className={styles.errorActions}>
            <button type="button" className={styles.primaryBtn} onClick={() => navigate('/')}>{t('profile.shared.goHome')}</button>
          </div>
        </section>
      </div>
    );
  }

  const theme = getGenderAccent(profile.gender, darkMode);
  const firstName = profile.name?.split(' ')[0] || profile.name || '';
  const following = isFollowing(userId);

  let actions;
  if (isSelf) {
    actions = (
      <button type="button" className={styles.primaryBtn} onClick={() => navigate('/profile')}>
        {t('profile.shared.viewMine')}
      </button>
    );
  } else if (isMember) {
    actions = (
      <div className={styles.actionsCol}>
        <div className={styles.actionsRow}>
          <button type="button" className={following ? styles.secondaryBtn : styles.primaryBtn}
            onClick={handleFollow} disabled={followBusy} aria-pressed={following}>
            {following ? <UserCheck size={16} aria-hidden="true" /> : <UserPlus size={16} aria-hidden="true" />}
            {following ? t('profile.actions.following') : t('profile.actions.follow')}
          </button>
          <button type="button" className={styles.secondaryBtn} onClick={() => navigate(`/profile/${userId}`)}>
            <ExternalLink size={16} aria-hidden="true" /> {t('profile.shared.openFull')}
          </button>
        </div>
        {followError && <p className={styles.formError} role="alert">{followError}</p>}
      </div>
    );
  } else {
    actions = (
      <button type="button" className={styles.primaryBtn} onClick={signUp}>
        <UserPlus size={16} aria-hidden="true" /> {t('profile.shared.signUpToConnect', { name: firstName })}
      </button>
    );
  }

  const voiceTeaser = profile.has_voice_intro && !isSelf ? (
    <div className={styles.statusPill} style={{ width: '100%', boxSizing: 'border-box', justifyContent: 'flex-start', gap: 10, padding: '10px 12px', borderRadius: 14 }}>
      <Mic size={16} aria-hidden="true" style={{ color: 'var(--accent)', flexShrink: 0 }} />
      <span style={{ flex: 1, textAlign: 'left' }}>
        {isMember ? t('profile.shared.voiceMember', { name: firstName }) : t('profile.voice.signupTeaser', { name: firstName })}
      </span>
      <button type="button" className={styles.linkBtn} onClick={isMember ? () => navigate(`/profile/${userId}`) : signUp}>
        {isMember ? t('profile.shared.listen') : t('profile.shared.signUp')}
      </button>
    </div>
  ) : null;

  return (
    <div className={styles.page} style={{ '--accent': theme.accent, '--accent-rgb': theme.accentRgb }}>
      <ProfileHero profile={profile} theme={theme} mode="public" voice={voiceTeaser} actions={actions} />
      <ConversationVibeCard profile={profile} />
      <InterestsPersonalityCard profile={profile} />
      <footer className={styles.footer}>
        <span>{t('profile.shared.poweredBy')}</span>
        {!isMember && (
          <button type="button" className={styles.linkBtn} onClick={signUp}>{t('profile.shared.join')}</button>
        )}
      </footer>
    </div>
  );
}
