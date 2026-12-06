import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Phone, Mail, BadgeCheck } from 'lucide-react';
import UserAvatar from '../shared/UserAvatar';
import { PREMIUM_RING, genderKey, isEarnerGender } from '../../utils/genderAccent';
import { genderLabel, memberSince, compactNumber } from './profileOptions';
import styles from './ProfileLayout.module.css';
import useTierCatalog from '../../hooks/useTierCatalog';
import { TierBadge } from '../shared/TierStar';

const GENDER_ICON = { female: '♀', male: '♂', other: '⚧' };

const PinIcon = () => (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
  </svg>
);

const ShieldIcon = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
  </svg>
);

export default function ProfileHero({
  profile, theme, mode, showAge = true, showLocation = true,
  onAvatarClick, onVerify, stats = [], actions, voice, topRight, verified,
}) {
  const { t, i18n } = useTranslation();
  const [bioOpen, setBioOpen] = useState(false);
  const isPremium = profile?.premium_tier === 'premium';
  const isEarner = !!profile?.is_earner || isEarnerGender(profile?.gender);
  const { tiers, colorOf } = useTierCatalog();
  const earnerTier = profile?.earner_tier || tiers[0]?.key || null;
  const gKey = genderKey(profile?.gender);
  const bio = profile?.bio || profile?.character_bio || '';
  const longBio = bio.length > 140 || bio.split('\n').length > 3;
  const since = memberSince(i18n.language, profile?.created_at);

  const place = [profile?.locality, profile?.city || (!profile?.country ? profile?.location : null), profile?.country].filter(Boolean).join(', ') || profile?.location;
  const isVerified = verified ?? !!(profile?.is_verified || profile?.verification_status === 'verified');
  const isElite = isEarner && tiers.length > 1 && earnerTier === tiers[tiers.length - 1].key;
  const topColor = colorOf(earnerTier);
  const AvatarTag = onAvatarClick ? 'button' : 'div';

  return (
    <section className={`${styles.card} ${styles.hero}`}>
      <div className={styles.banner} style={{ background: theme.banner }}>
        <div className={styles.bannerGlow} />
        <div className={styles.bannerDots} />
        <div className={styles.bannerFade} />
        <div className={styles.bannerBadges}>
          <span className={styles.bannerRight}>
            {isPremium && (
              <span className={`${styles.glassPill} ${styles.pillPremium}`}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
                {t('profile.hero.premium')}
              </span>
            )}
            {profile?.is_online && (
              <span className={`${styles.glassPill} ${styles.pillOnline}`}>
                <span className={styles.onlineDot} /> {t('profile.hero.online')}
              </span>
            )}
          </span>
        </div>
      </div>
      {topRight && <div className={styles.heroTopRight}>{topRight}</div>}

      <div className={styles.heroBody}>
        <AvatarTag
          className={styles.avatarWrap}
          {...(onAvatarClick ? { type: 'button', onClick: onAvatarClick, 'aria-label': t('profile.hero.changePhoto') } : {})}
        >
          <span className={styles.avatarMask} />
          <span className={styles.avatarRing} style={{ background: isPremium ? PREMIUM_RING : theme.ring }} />
          <span className={styles.avatarInner} style={{ display: 'block' }}>
            <UserAvatar user={profile} size={104} forceInitials={mode !== 'own'} />
          </span>
          {onAvatarClick && (
            <span className={styles.camBadge}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>
              </svg>
            </span>
          )}
        </AvatarTag>

        <h1 className={styles.name}>
          {profile?.name || t('profile.hero.user')}
          {isVerified && !isElite && (
            <svg className={styles.verifiedTick} width="21" height="21" viewBox="0 0 22 22" fill="none" role="img" aria-label={t('profile.verified')}>
              <circle cx="11" cy="11" r="11" fill="#1d9bf0"/>
              <polyline points="6.5,11.5 9.5,14.5 15.5,8" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          )}
          {isElite && (
            <svg width="30" height="30" viewBox="0 0 30 30" fill="none" role="img" aria-label={t('profile.hero.elite')} style={{ flexShrink: 0, filter: `drop-shadow(0 2px 8px ${topColor}88)` }}>
              <defs><linearGradient id="eliteGrad" x1="8" y1="0" x2="20" y2="20" gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor={topColor}/><stop offset="100%" stopColor={`${topColor}bb`}/></linearGradient></defs>
              <path d="M12,2 L15.18,8.82 L22,12 L15.18,15.18 L12,22 L8.82,15.18 L2,12 L8.82,8.82 Z" fill="url(#eliteGrad)"/>
              <circle cx="23" cy="23" r="7" fill="#fff"/>
              <circle cx="23" cy="23" r="5.8" fill="#1d9bf0"/>
              <polyline points="20.2,23.2 22.2,25.2 25.8,20.8" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          )}
        </h1>

        <div className={styles.chips}>
          {isEarner && earnerTier && <TierBadge tierKey={earnerTier} size={12} />}
          {profile?.gender && (
            <span className={styles.chip} title={profile.gender_verified ? t('profile.hero.genderVerified') : undefined}>
              {GENDER_ICON[gKey]} {genderLabel(t, profile.gender)}
              {profile.gender_verified && <BadgeCheck size={13} strokeWidth={2.4} role="img" aria-label={t('profile.hero.genderVerified')} />}
            </span>
          )}
          {showAge && profile?.age && (
            <span className={`${styles.chip} ${styles.chipAge}`}>
              {t('profile.hero.age', { age: profile.age })}
            </span>
          )}
          {showLocation && place && (
            <span className={`${styles.chip} ${styles.chipPlace}`}>
              <PinIcon /> {place}
            </span>
          )}
          {mode === 'public' && profile?.safe_mode && isEarner && (
            <span className={`${styles.chip} ${styles.chipPlace}`}>
              <ShieldIcon /> {t('profile.hero.safeMode')}
            </span>
          )}
        </div>

        {!isVerified && mode === 'own' && (
          <div className={styles.pillRow}>
            <button type="button" className={`${styles.statusPill} ${styles.unverifiedPill}`} onClick={onVerify}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
                <line x1="12" y1="9" x2="12" y2="13"/>
                <line x1="12" y1="17" x2="12.01" y2="17"/>
              </svg>
              {t('profile.hero.notVerified')}
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginLeft: 2, opacity: 0.7 }}>
                <polyline points="9 18 15 12 9 6"/>
              </svg>
            </button>
          </div>
        )}

        {mode === 'own' && (profile?.phone_number || profile?.email) && (
          <div className={styles.pillRow}>
            {profile?.phone_number && (
              <span className={`${styles.statusPill} ${styles.contactPill}`}>
                <Phone size={11} aria-hidden="true" /> +91 •••• {String(profile.phone_number).slice(-4)}
              </span>
            )}
            {profile?.email && (
              <span className={`${styles.statusPill} ${styles.contactPill}`}>
                <Mail size={11} aria-hidden="true" /> {(() => { const [local, domain] = profile.email.split('@'); return `${local?.slice(0, 2)}***@${domain}`; })()}
              </span>
            )}
          </div>
        )}

        {voice && <div className={styles.voiceSlot}>{voice}</div>}
        {profile?.status_message && <p className={styles.status}>{t('profile.hero.statusQuote', { status: profile.status_message })}</p>}
        {bio && (
          <>
            <p className={`${styles.bio} ${longBio && !bioOpen ? styles.bioClamp : ''}`}>{bio}</p>
            {longBio && (
              <button type="button" className={styles.linkBtn} onClick={() => setBioOpen(o => !o)} aria-expanded={bioOpen}>
                {bioOpen ? t('profile.hero.showLess') : t('profile.hero.readMore')}
              </button>
            )}
          </>
        )}
        {since && <p className={styles.meta}>{t('profile.hero.memberSince', { date: since })}</p>}

        {stats.length > 0 && (
          <div className={styles.stats} style={{ gridTemplateColumns: `repeat(${stats.length}, 1fr)` }}>
            {stats.map(s => {
              const Tag = s.onClick ? 'button' : 'div';
              return (
                <Tag key={s.label} className={styles.stat} {...(s.onClick ? { type: 'button', onClick: s.onClick } : {})}>
                  {s.icon && <span className={styles.statIcon} aria-hidden="true">{s.icon}</span>}
                  <div className={styles.statValue}>{compactNumber(i18n.language, s.value ?? 0)}</div>
                  <div className={styles.statLabel}>{s.label}</div>
                </Tag>
              );
            })}
          </div>
        )}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </section>
  );
}
