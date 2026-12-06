import React from 'react';
import { useTranslation } from 'react-i18next';

// key: profile field; section: Edit Profile section to open
export const COMPLETENESS_FIELDS = [
  { key: 'profile_picture', section: 'photo' },
  { key: 'voice_intro_url', section: 'photo' },
  { key: 'name', section: 'basics' },
  { key: 'age', section: 'basics' },
  { key: 'gender', section: 'basics' },
  { key: 'bio', section: 'about' },
  { key: 'location', section: 'location' },
  { key: 'interests', section: 'interests' },
  { key: 'languages', section: 'languages' },
];

const isFilled = (v) => (Array.isArray(v) ? v.length > 0 : !!v);

export function getCompleteness(profile) {
  if (!profile) return { percent: 0, missing: [] };
  const missing = COMPLETENESS_FIELDS.filter(f => !isFilled(profile[f.key]));
  const percent = Math.round(((COMPLETENESS_FIELDS.length - missing.length) / COMPLETENESS_FIELDS.length) * 100);
  return { percent, missing };
}

export default function ProfileCompletenessCard({ profile, onAction }) {
  const { t } = useTranslation();
  const { percent, missing } = getCompleteness(profile);
  if (percent >= 100) return null;

  const next = missing[0];
  const more = missing.length - 1;

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10,
      padding: '10px 12px', borderRadius: 14,
      background: 'var(--bg-card)', border: '1px solid var(--border-color)',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>{t(`profile.completeness.${next?.key}`)}</span>
          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', flexShrink: 0 }}>{t('profile.completeness.percent', { percent })}</span>
        </div>
        <div style={{ height: 4, borderRadius: 4, background: 'var(--border-color)', overflow: 'hidden' }}
             role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t('profile.completeness.label')}>
          <div style={{ height: '100%', width: `${percent}%`, borderRadius: 4, background: 'var(--accent)', transition: 'width 0.5s ease' }} />
        </div>
        {more > 0 && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
            {t('profile.completeness.more', { count: more })}
          </div>
        )}
      </div>
      <button type="button" onClick={() => onAction?.(next?.section, next?.key)} style={{
        flexShrink: 0, padding: '6px 14px', borderRadius: 999, border: 'none',
        background: 'var(--accent)', color: '#fff',
        fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
      }}>{t('profile.completeness.cta')}</button>
    </div>
  );
}
