import React, { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft, Phone, Mail, Eye, BadgeCheck, ShieldCheck, TrendingUp, LockKeyhole, Check, PhoneCall,
} from 'lucide-react';
import { refreshUser } from '../../utils/user';
import { authAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';
import { getGenderAccent } from '../../utils/genderAccent';
import PhoneOtpModal from '../verification/PhoneOtpModal';
import useVerificationSync from '../verification/useVerificationSync';
import pstyles from './ProfileLayout.module.css';
import styles from './VerificationPage.module.css';

const EMAIL_COOLDOWN_SEC = 60;

function Step({ n, done, title, sub, badge, children }) {
  return (
    <li className={`${styles.step} ${done ? styles.stepDone : ''}`}>
      <div className={styles.stepRail} aria-hidden="true">
        <span className={styles.stepNum}>{done ? <Check size={15} strokeWidth={3} /> : n}</span>
        <span className={styles.stepLine} />
      </div>
      <div className={styles.stepBody}>
        <div className={styles.stepHead}>
          <h3 className={styles.stepTitle}>{title}</h3>
          {badge}
        </div>
        <p className={styles.stepSub}>{sub}</p>
        {children}
      </div>
    </li>
  );
}

function ContactRow({ icon, label, desc, done, children }) {
  const { t } = useTranslation();
  return (
    <div className={`${styles.option} ${done ? styles.optionDone : ''}`}>
      <span className={styles.optionIcon} aria-hidden="true">{icon}</span>
      <div className={styles.optionText}>
        <span className={styles.optionLabel}>{label}</span>
        <span className={styles.optionDesc}>{desc}</span>
      </div>
      {done ? (
        <span className={styles.donePill}><Check size={12} strokeWidth={3} aria-hidden="true" /> {t('verifyPage.verified')}</span>
      ) : children}
    </div>
  );
}

export default function VerificationPage({ user, onUserUpdate }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { darkMode } = useTheme();
  const { verification, refresh } = useVerificationSync(user, onUserUpdate);

  const [emailSent, setEmailSent] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [devLink, setDevLink] = useState('');
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [showPhoneModal, setShowPhoneModal] = useState(false);
  const cooldownTimer = useRef(null);

  useEffect(() => () => clearInterval(cooldownTimer.current), []);

  const emailVerified = verification?.email_verified ?? !!user?.email_verified;
  const phoneVerified = verification?.phone_verified ?? !!user?.phone_verified;
  const isEarner = verification ? verification.role === 'earner' : !!user?.is_earner;
  const contactVerified = verification ? verification.status === 'verified' : (emailVerified || phoneVerified);
  const genderVerified = verification?.gender_verified ?? !!user?.gender_verified;
  const calls = verification?.checklist?.qualifying_calls;
  const callsRequired = calls?.required || 5;
  const callsDone = genderVerified ? callsRequired : Math.min(calls?.completed || 0, callsRequired);
  const allDone = contactVerified && (!isEarner || genderVerified);

  const { accent, accentRgb } = getGenderAccent(user?.gender, darkMode);

  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate('/profile'));

  const startEmailCooldown = (seconds) => {
    clearInterval(cooldownTimer.current);
    setEmailCooldown(seconds);
    cooldownTimer.current = setInterval(() => {
      setEmailCooldown(prev => {
        if (prev <= 1) { clearInterval(cooldownTimer.current); return 0; }
        return prev - 1;
      });
    }, 1000);
  };

  const handleSendEmail = useCallback(async () => {
    setEmailLoading(true);
    setEmailError('');
    setDevLink('');
    try {
      const { data } = await authAPI.sendEmailVerification();
      if (data.alreadyVerified) { await refresh(); return; }
      setMaskedEmail(data.maskedEmail || '');
      if (data.devLink) setDevLink(data.devLink);
      setEmailSent(data.emailDelivered !== false);
      startEmailCooldown(EMAIL_COOLDOWN_SEC);
    } catch (err) {
      const res = err?.response;
      if (res?.status === 429 && res.data?.retryAfter) startEmailCooldown(res.data.retryAfter);
      setEmailError(res ? (res.data?.error || t('verifyPage.emailFailed')) : t('verifyPage.offline'));
    } finally {
      setEmailLoading(false);
    }
  }, [refresh, t]);

  let emailActionLabel = t('verifyPage.emailAction');
  if (emailLoading) emailActionLabel = t('verifyPage.emailSending');
  else if (emailCooldown > 0) emailActionLabel = t('verifyPage.emailCooldown', { s: emailCooldown });
  else if (emailSent) emailActionLabel = t('verifyPage.emailResend');

  // Once one method is verified the other becomes an optional backup
  const actionClass = contactVerified ? styles.ghostBtn : styles.actionBtn;

  const unlocks = [
    { key: 'profiles', icon: <Eye size={16} />, label: t('verifyPage.unlockProfiles') },
    { key: 'tick', icon: <BadgeCheck size={16} />, label: t('verifyPage.unlockTick') },
    isEarner
      ? { key: 'calls', icon: <TrendingUp size={16} />, label: t('verifyPage.unlockCalls') }
      : { key: 'trust', icon: <ShieldCheck size={16} />, label: t('verifyPage.unlockTrust') },
  ];

  let hero;
  if (allDone) {
    hero = (
      <section className={`${pstyles.card} ${styles.hero}`}>
        <span className={styles.successBadge}><BadgeCheck size={40} strokeWidth={2} aria-hidden="true" /></span>
        <h2 className={styles.heroTitle}>{t('verifyPage.successTitle')}</h2>
        <p className={styles.heroSub}>{isEarner ? t('verifyPage.successEarnerSub') : t('verifyPage.successSub')}</p>
        <div className={styles.successActions}>
          <button type="button" className={pstyles.primaryBtn} onClick={() => navigate('/home')}>{t('verifyPage.explore')}</button>
          <button type="button" className={pstyles.secondaryBtn} onClick={() => navigate('/profile')}>{t('verifyPage.viewProfile')}</button>
        </div>
      </section>
    );
  } else if (contactVerified) {
    hero = (
      <section className={`${pstyles.card} ${styles.hero}`}>
        <span className={styles.heroBadge}><PhoneCall size={26} aria-hidden="true" /></span>
        <h2 className={styles.heroTitle}>{t('verifyPage.almostTitle')}</h2>
        <p className={styles.heroSub}>{t('verifyPage.almostSub')}</p>
      </section>
    );
  } else {
    hero = (
      <section className={`${pstyles.card} ${styles.hero}`}>
        <span className={styles.heroBadge}><BadgeCheck size={28} aria-hidden="true" /></span>
        <h2 className={styles.heroTitle}>{t('verifyPage.heroTitle')}</h2>
        <p className={styles.heroSub}>{isEarner ? t('verifyPage.earnerHeroSub') : t('verifyPage.heroSub')}</p>
        <p className={styles.unlockLabel}>{t('verifyPage.unlockTitle')}</p>
        <ul className={styles.unlocks}>
          {unlocks.map(u => (
            <li key={u.key} className={styles.unlock}>
              <span className={styles.unlockIcon} aria-hidden="true">{u.icon}</span>
              <span>{u.label}</span>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <div className={pstyles.page} style={{ '--accent': accent, '--accent-rgb': accentRgb }}>
      <header className={styles.topBar}>
        <button type="button" className={styles.backBtn} onClick={goBack} aria-label={t('common.back')}>
          <ArrowLeft size={18} />
        </button>
        <h1 className={styles.topTitle}>{t('verifyPage.title')}</h1>
      </header>

      {hero}

      {/* Note: Lines 171+ of VerificationPage.jsx were cut off in the provided PDF */}
    </div>
  );
}
