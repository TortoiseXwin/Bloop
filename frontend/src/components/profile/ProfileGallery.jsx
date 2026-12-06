import React from 'react';
import { useTranslation } from 'react-i18next';
import styles from './ProfileLayout.module.css';

const MAX_PHOTOS = 6;
export const DEFAULT_UNLOCK_COST = 10;
export const LIVE_PHOTO_COST = 15;

const photoSrc = (p) => p.signedUrl || p.photo_url;
const tileSrc = (p) => p.thumb_url || photoSrc(p);
const noContext = (e) => e.preventDefault();

const IMG_PLACEHOLDER = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#2a2a2a"/><circle cx="50" cy="42" r="14" fill="#555"/><rect x="26" y="62" width="48" height="18" rx="9" fill="#555"/></svg>')}`;

function onImgError(e) {
  const img = e.currentTarget;
  const tries = Number(img.dataset.tries || 0);
  img.dataset.tries = String(tries + 1);
  if (tries === 0 && img.dataset.fallback) img.src = img.dataset.fallback;
  else if (tries <= 1) img.src = IMG_PLACEHOLDER;
}

const imgProps = (photo) => ({
  loading: 'lazy',
  decoding: 'async',
  draggable: false,
  onContextMenu: noContext,
  onError: onImgError,
  'data-fallback': photo.fallbackUrl || undefined,
});

const fmtDateTime = (lang, v) => {
  try { return new Intl.DateTimeFormat(lang || undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v)); }
  catch { return ''; }
};

export function OwnGallery({ photos, loading, uploading, onAdd, onDelete, onSetPrimary, onTogglePrivacy, onOpen }) {
  const { t } = useTranslation();
  return (
    <section className={`${styles.card} ${styles.cardPad}`}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>{t('profile.gallery.mine', { count: photos.length, max: MAX_PHOTOS })}</h2>
          <p className={styles.cardSub}>Mark a photo Private to unlock it in-call only, 10/photo (D35).</p>
        </div>
      </div>
      {loading ? (
        <div className={styles.galleryGrid}>
          {[0, 1, 2].map(i => <div key={i} className={`${styles.tile} ${styles.skel}`} />)}
        </div>
      ) : (
        <div className={styles.galleryGrid}>
          {photos.map(photo => (
            <div key={photo.id} className={styles.tile}>
              <img src={tileSrc(photo)} alt="" {...imgProps(photo)} onClick={() => onOpen(photoSrc(photo))} />
              <div className={styles.tileActions}>
                {!photo.isPrimary && (
                  <button type="button" className={styles.tileBtn} style={{ color: 'var(--color-warning)' }} onClick={() => onSetPrimary(photo.id)} aria-label={t('profile.gallery.setPrimary')} title={t('profile.gallery.setPrimary')} />
                )}
                <button type="button" className={styles.tileBtn} style={{ color: photo.isPrivate ? 'var(--accent, #6366f1)' : 'var(--text-muted)' }} onClick={() => onTogglePrivacy(photo.id, !photo.isPrivate)} aria-label={photo.isPrivate ? 'Make public' : 'Make private'} title={photo.isPrivate ? 'Private unlocks in-call only' : 'Public visible to everyone'}>
                  {photo.isPrivate ? '🔒' : '🔓'}
                </button>
                <button type="button" className={styles.tileBtn} style={{ color: 'var(--color-danger)' }} onClick={() => onDelete(photo.id)} aria-label={t('profile.gallery.delete')} title={t('profile.gallery.delete')} />
              </div>
              {photo.isPrimary && <span className={styles.tileTag}>{t('profile.gallery.primaryTag')}</span>}
              {photo.isPrivate && <span className={styles.tileTag} style={{ left: 'auto', right: 6 }}>Private</span>}
            </div>
          ))}
          {photos.length < MAX_PHOTOS && (
            <button type="button" className={styles.addTile} onClick={onAdd} disabled={uploading}>
              {uploading ? t('profile.gallery.uploading') : (
                <>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                  </svg>
                  {t('profile.gallery.add')}
                </>
              )}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function PublicGallery({
  count, photos, loading, onOpen,
  canRequestLive, requestPending, delivered, onRequestLive,
  inCallWithEarner, onRequestUnlock, pendingUnlockId,
}) {
  const { t, i18n } = useTranslation();
  if (!loading && count === 0 && !canRequestLive) return null;
  return (
    <section className={`${styles.card} ${styles.cardPad}`}>
      <div className={styles.cardHeader}>
        <div>
          <h2 className={styles.cardTitle}>{count > 0 ? t('profile.gallery.titleCount', { count }) : t('profile.gallery.title')}</h2>
        </div>
      </div>
      {loading ? (
        <div className={styles.galleryGrid}>
          {[0, 1, 2].map(i => <div key={i} className={`${styles.tile} ${styles.skel}`} />)}
        </div>
      ) : count === 0 ? (
        <p className={styles.empty}>{t('profile.gallery.empty')}</p>
      ) : (
        <div className={styles.galleryGrid}>
          {photos.map(photo => photo.blurred ? (
            <div key={photo.id} className={styles.lockedTile} style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <span style={{ fontSize: 20 }}>🔒</span>
              {inCallWithEarner ? (
                <button type="button" className={styles.secondaryBtn} style={{ fontSize: 11, padding: '6px 10px' }}
                        disabled={pendingUnlockId === photo.id}
                        onClick={() => onRequestUnlock?.(photo.id)}>
                  {pendingUnlockId === photo.id ? 'Asking...' : 'Unlock ₹10'}
                </button>
              ) : (
                <span style={{ fontSize: 10, color: 'var(--text-muted)', textAlign: 'center', padding: '0 8px' }}>Unlocks during a call</span>
              )}
            </div>
          ) : (
            <button type="button" key={photo.id} className={styles.tile} onClick={() => onOpen(photoSrc(photo))} aria-label={t('profile.gallery.open')}>
              <img src={tileSrc(photo)} alt="" {...imgProps(photo)} />
            </button>
          ))}
        </div>
      )}

      {delivered && (
        <div style={{ marginTop: 16, padding: 14, borderRadius: 14, background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)' }}>
          <p style={{ margin: '0 0 8px', fontWeight: 800, fontSize: 13, color: 'var(--color-success)' }}>{t('profile.gallery.liveDelivered')}</p>
          <button type="button" className={styles.tile} style={{ width: 160 }} onClick={() => onOpen(delivered.signedUrl)} aria-label={t('profile.gallery.open')}>
            <img src={delivered.signedUrl} alt="" {...imgProps(delivered)} />
          </button>
          <p className={styles.cardSub} style={{ marginTop: 6 }}>{t('profile.gallery.expires', { date: fmtDateTime(i18n.language, delivered.expiresAt) })}</p>
        </div>
      )}

      {canRequestLive && !delivered && (
        <div style={{ marginTop: 14 }}>
          {requestPending ? (
            <p className={styles.empty} style={{ color: 'var(--accent)', fontWeight: 700 }}>{t('profile.gallery.liveWaiting')}</p>
          ) : (
            <button type="button" className={styles.secondaryBtn} style={{ width: '100%' }} onClick={onRequestLive}>
              {t('profile.gallery.requestLive', { cost: LIVE_PHOTO_COST })}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
