import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { MoreVertical, Ban, Flag, Share2, ShieldAlert } from 'lucide-react';
import styles from './ProfileLayout.module.css';

export const PROFILE_REPORT_REASONS = ['fake_profile', 'harassment', 'inappropriate', 'scam', 'spam', 'underage', 'other'];
export const VOICE_REPORT_REASONS = ['inappropriate', 'harassment', 'spam', 'not_their_voice', 'other'];

/** Close on Escape; returns focus to the opener on unmount. */
function useDialogKeys(onClose) {
  useEffect(() => {
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
}

/** "..." menu in the hero banner: Share, Report, Block, Block & Report. */
export function ProfileOverflowMenu({ onShare, onReport, onBlock, onBlockAndReport }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pick = (fn) => () => { setOpen(false); fn?.(); };

  return (
    <div className={styles.menuWrap} ref={ref}>
      <button type="button" className={styles.menuTrigger} onClick={() => setOpen(o => !o)}
        aria-haspopup="menu" aria-expanded={open} aria-label={t('profile.actions.more')}>
        <MoreVertical size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className={styles.menu} role="menu">
          <button type="button" role="menuitem" className={styles.menuItem} onClick={pick(onShare)}>
            <Share2 size={16} aria-hidden="true" /> {t('profile.actions.share')}
          </button>
          <button type="button" role="menuitem" className={styles.menuItem} onClick={pick(onReport)}>
            <Flag size={16} aria-hidden="true" /> {t('profile.actions.report')}
          </button>
          <button type="button" role="menuitem" className={`${styles.menuItem} ${styles.menuDanger}`} onClick={pick(onBlock)}>
            <Ban size={16} aria-hidden="true" /> {t('profile.actions.block')}
          </button>
          {onBlockAndReport && (
            <button type="button" role="menuitem" className={`${styles.menuItem} ${styles.menuDanger}`} onClick={pick(onBlockAndReport)}>
              <ShieldAlert size={16} aria-hidden="true" /> {t('profile.actions.blockAndReport', 'Block & report')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Generic confirm dialog. */
export function ConfirmDialog({ title, text, confirmLabel, cancelLabel, danger = false, busy = false, error, onConfirm, onCancel }) {
  useDialogKeys(onCancel);
  const { t } = useTranslation();
  return createPortal(
    <div className={styles.dialogBackdrop} onClick={busy ? undefined : onCancel}>
      <div className={styles.dialog} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-text" onClick={e => e.stopPropagation()}>
        <h2 id="confirm-title" className={styles.dialogTitle}>{title}</h2>
        {text && <p id="confirm-text" className={styles.dialogText}>{text}</p>}
        {error && <p className={styles.formError} role="alert">{error}</p>}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondaryBtn} onClick={onCancel} disabled={busy} autoFocus>
            {cancelLabel || t('common.cancel')}
          </button>
          <button type="button" className={danger ? styles.dangerBtn : styles.primaryBtn} onClick={onConfirm} disabled={busy}>
            {busy ? t('common.loading') : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/**
 * Reason picker -> onSubmit(reason, details). reasons: keys under `${i18nPrefix}.${key}`.
 */
export function ReportDialog({ title, text, reasons, i18nPrefix, withDetails = true, busy = false, error, onSubmit, onCancel }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  useDialogKeys(onCancel);
  return createPortal(
    <div className={styles.dialogBackdrop} onClick={busy ? undefined : onCancel}>
      <form className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="report-title"
        onClick={e => e.stopPropagation()}
        onSubmit={e => { e.preventDefault(); if (reason) onSubmit(reason, details.trim()); }}>
        <h2 id="report-title" className={styles.dialogTitle}>{title}</h2>
        {text && <p className={styles.dialogText}>{text}</p>}
        <div className={styles.reasonList} role="radiogroup" aria-labelledby="report-title">
          {reasons.map(r => (
            <label key={r} className={`${styles.reason} ${reason === r ? styles.reasonOn : ''}`}>
              <input type="radio" name="report-reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
              {t(`${i18nPrefix}.${r}`)}
            </label>
          ))}
        </div>
        {withDetails && (
          <textarea className={styles.textarea} value={details} maxLength={500}
            onChange={e => setDetails(e.target.value)}
            placeholder={t('profile.report.detailsPlaceholder')} aria-label={t('profile.report.details')} />
        )}
        {error && <p className={styles.formError} role="alert">{error}</p>}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondaryBtn} onClick={onCancel} disabled={busy}>{t('common.cancel')}</button>
          <button type="submit" className={styles.dangerBtn} disabled={!reason || busy}>
            {busy ? t('common.loading') : t('profile.report.submit')}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}

/**
 * Combined Block & Report dialog.
 * Shows the report reason picker; on submit calls onSubmit(reason, details) which
 * is expected to block AND report. The user knows both will happen from the title/text.
 */
export function BlockAndReportDialog({ name, busy = false, error, onSubmit, onCancel }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  useDialogKeys(onCancel);

  const title = t('profile.blockAndReport.title', { name: name || '' });
  const submitLabel = t('profile.blockAndReport.submit', 'Block & send report');

  return createPortal(
    <div className={styles.dialogBackdrop} onClick={busy ? undefined : onCancel}>
      <form className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="bar-title"
        onClick={e => e.stopPropagation()}
        onSubmit={e => { e.preventDefault(); if (reason) onSubmit(reason, details.trim()); }}>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
          <div style={{
            flexShrink: 0, width: 40, height: 40, borderRadius: 12,
            background: 'rgba(239,68,68,0.12)', border: '1.5px solid rgba(239,68,68,0.25)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ef4444',
          }}>
            <ShieldAlert size={20} aria-hidden="true" />
          </div>
          <div>
            <h2 id="bar-title" className={styles.dialogTitle} style={{ marginBottom: 4 }}>{title}</h2>
            <p className={styles.dialogText} style={{ margin: 0 }}>
              {t('profile.blockAndReport.text', 'This person will be blocked and your report will be sent to the Bloop team.')}
            </p>
          </div>
        </div>

        <div className={styles.reasonList} role="radiogroup" aria-label={t('profile.report.title', { name: name || '' })}>
          {PROFILE_REPORT_REASONS.map(r => (
            <label key={r} className={`${styles.reason} ${reason === r ? styles.reasonOn : ''}`}>
              <input type="radio" name="bar-reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
              {t(`profile.report.reasons.${r}`)}
            </label>
          ))}
        </div>

        <textarea className={styles.textarea} value={details} maxLength={500}
          onChange={e => setDetails(e.target.value)}
          placeholder={t('profile.report.detailsPlaceholder')} aria-label={t('profile.report.details')} />

        {/* What happens note */}
        <div style={{
          display: 'flex', gap: 8, marginTop: 12, padding: '10px 12px',
          borderRadius: 10, background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.15)',
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          <span style={{ fontSize: 12, lineHeight: 1.6, color: 'var(--text-secondary)' }}>
            {t('profile.blockAndReport.note', "They won't be told you reported them. You can undo the block from Settings > Safety.")}
          </span>
        </div>

        {error && <p className={styles.formError} role="alert">{error}</p>}

        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondaryBtn} onClick={onCancel} disabled={busy}>{t('common.cancel')}</button>
          <button type="submit" className={styles.dangerBtn} disabled={!reason || busy}>
            {busy ? t('common.loading') : submitLabel}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
