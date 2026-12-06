import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pencil, Plus, Heart, MessageCircle, Compass } from 'lucide-react';
import { languageLabel } from '../../utils/profileLanguages';
import {
  PURPOSE_META, VIBE_EMOJI, PURPOSE_VALUES, VIBE_VALUES, conversationStarters,
  interestLabel, PERSONALITY_FIELDS, personalityValueLabel,
} from './profileOptions';
import styles from './ProfileLayout.module.css';

const firstName = (p) => p?.name?.split(' ')[0] || '';

function EditPill({ onClick }) {
  const { t } = useTranslation();
  return (
    <button type="button" className={styles.editPill} onClick={onClick}>
      <Pencil size={12} aria-hidden="true" /> {t('profile.sections.edit')}
    </button>
  );
}

function SecIcon({ rgb, children }) {
  return (
    <span className={styles.secIcon} style={rgb ? { '--sec-rgb': rgb } : undefined} aria-hidden="true">{children}</span>
  );
}

/** Icon badge + title (+ subtitle) with an optional Edit pill (own profile). */
function CardHeader({ icon, rgb, title, sub, onEdit }) {
  return (
    <div className={styles.secHead}>
      <SecIcon rgb={rgb}>{icon}</SecIcon>
      <div className={styles.secHeadText}>
        <h2 className={styles.cardTitle}>{title}</h2>
        {sub && <p className={styles.cardSub}>{sub}</p>}
      </div>
      {onEdit && <EditPill onClick={onEdit} />}
    </div>
  );
}

/** Empty own-profile section: dashed card inviting the user to fill it in. */
function EmptyCard({ icon, rgb, title, text, cta, onEdit }) {
  return (
    <section className={`${styles.card} ${styles.cardPad} ${styles.emptyCard}`}>
      <div className={styles.secHead}>
        <SecIcon rgb={rgb}>{icon}</SecIcon>
        <div className={styles.secHeadText}>
          <h2 className={styles.cardTitle}>{title}</h2>
          <p className={styles.cardSub}>{text}</p>
        </div>
        <button type="button" className={styles.addPill} onClick={onEdit}>
          <Plus size={13} strokeWidth={2.6} aria-hidden="true" /> {cta}
        </button>
      </div>
    </section>
  );
}

/* ---- Vibe & purpose (+ conversation starters on public view) ---- */
export function ConversationVibeCard({ profile, own = false, onEdit }) {
  const { t } = useTranslation();
  const purpose = PURPOSE_VALUES.includes(profile?.match_purpose) ? profile.match_purpose : null;
  const vibe = VIBE_VALUES.includes(profile?.match_mood) ? profile.match_mood : null;
  const interests = Array.isArray(profile?.interests) ? profile.interests : [];

  if (!purpose && !vibe) {
    if (own && onEdit) {
      return (
        <EmptyCard icon={<Compass size={18} />} title={t('profile.sections.vibe')}
          text={t('profile.sections.vibeEmpty')} cta={t('profile.sections.add')} onEdit={onEdit} />
      );
    }
    if (!interests.length) return null;
  }

  const meta = PURPOSE_META[purpose] || PURPOSE_META.Exploring;
  const name = firstName(profile);
  const starters = own ? [] : conversationStarters(t, purpose, interests);
  const title = purpose
    ? (own ? t('profile.vibe.youAreHereFor', { purpose: t(`profile.purposeOptions.${purpose}`) })
      : t('profile.vibe.hereFor', { name: name || t('profile.vibe.they'), purpose: t(`profile.purposeOptions.${purpose}`) }))
    : t('profile.sections.vibe');

  return (
    <section className={`${styles.card} ${styles.cardPad} ${styles.vibeCard}`} style={{ '--vibe-rgb': meta.rgb }}>
      <div className={styles.vibeHead}>
        <div className={styles.vibeEmoji} aria-hidden="true">{purpose ? meta.emoji : VIBE_EMOJI[vibe] || '✨'}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className={styles.cardTitle} style={{ marginBottom: 0 }}>{title}</h2>
          {vibe && (
            <div className={styles.vibeSub}>
              {t('profile.vibe.current')} <b>{VIBE_EMOJI[vibe]} {t(`profile.vibeOptions.${vibe}`)}</b>
            </div>
          )}
        </div>
        {own && onEdit && <EditPill onClick={onEdit} />}
      </div>
      {starters.length > 0 && (
        <>
          <p className={styles.starterLabel}>{t('profile.vibe.starters')}</p>
          <ul className={styles.starters}>
            {starters.map((s) => (
              <li key={s} className={styles.starter}>
                <MessageCircle size={14} className={styles.starterIcon} aria-hidden="true" />
                <span>{s}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function InfoGroup({ title, count, children }) {
  return (
    <div className={styles.aboutGroup}>
      <h3 className={styles.groupTitle}>
        {title}
        {count > 0 && <span className={styles.groupCount}>{count}</span>}
      </h3>
      {children}
    </div>
  );
}

function AddChip({ label, onClick }) {
  return (
    <button type="button" className={styles.addChip} onClick={onClick}>
      <Plus size={13} aria-hidden="true" /> {label}
    </button>
  );
}

/* ---- Interests & personality: interests, personality traits, languages, achievements.
   onEdit(section) on own profile. Gender / age / location live in the hero chips. ---- */
export function InterestsPersonalityCard({ profile, own = false, onEdit }) {
  const { t } = useTranslation();
  const interests = Array.isArray(profile?.interests) ? profile.interests : [];
  const languages = Array.isArray(profile?.languages) && profile.languages.length > 0
    ? profile.languages.map(languageLabel)
    : profile?.language ? [languageLabel(profile.language)] : [];
  const traits = PERSONALITY_FIELDS.filter(f => profile?.[f.key]);
  const badges = Array.isArray(profile?.badges) ? profile.badges : [];

  if (!own && !interests.length && !traits.length && !languages.length && !badges.length) return null;

  return (
    <section className={`${styles.card} ${styles.cardPad}`}>
      <CardHeader
        icon={<Heart size={18} />}
        title={t('profile.sections.interestsPersonality')}
        sub={own ? t('profile.sections.interestsPersonalityHint') : undefined}
        onEdit={own && onEdit ? () => onEdit('interests') : undefined}
      />
      <div className={styles.aboutGroups}>
        {(interests.length > 0 || own) && (
          <InfoGroup title={t('profile.interests')} count={interests.length}>
            {interests.length > 0 ? (
              <div className={styles.tags}>
                {interests.map(i => <span key={i} className={styles.groupTag}>{interestLabel(t, i)}</span>)}
              </div>
            ) : (
              <AddChip label={t('profile.sections.addInterests')} onClick={() => onEdit?.('interests')} />
            )}
          </InfoGroup>
        )}

        {(traits.length > 0 || own) && (
          <InfoGroup title={t('profile.sections.personality')}>
            {traits.length > 0 ? (
              <div className={styles.traitList}>
                {traits.map(f => (
                  <div key={f.key} className={styles.traitRow}>
                    <span className={styles.traitLabel}>{t(`profile.personality.${f.key}.label`)}</span>
                    <span className={styles.traitValue}>{personalityValueLabel(t, f.key, profile[f.key])}</span>
                  </div>
                ))}
              </div>
            ) : (
              <AddChip label={t('profile.sections.addPersonality')} onClick={() => onEdit?.('personality')} />
            )}
          </InfoGroup>
        )}

        {(languages.length > 0 || own) && (
          <InfoGroup title={t('profile.about.speaks')} count={languages.length}>
            {languages.length > 0 ? (
              <div className={styles.tags}>{languages.map(l => <span key={l} className={styles.groupTag}>{l}</span>)}</div>
            ) : (
              <AddChip label={t('profile.sections.addLanguages')} onClick={() => onEdit?.('languages')} />
            )}
          </InfoGroup>
        )}

        {badges.length > 0 && (
          <InfoGroup title={t('profile.about.achievements')} count={badges.length}>
            <div className={styles.tags}>
              {badges.map((b) => <span key={b.label} className={styles.groupTag}>{b.icon} {b.label}</span>)}
            </div>
          </InfoGroup>
        )}
      </div>
    </section>
  );
}
