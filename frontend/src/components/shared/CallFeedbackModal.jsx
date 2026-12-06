import React, { useState } from 'react';
import { Coins, Phone, Star, Video, X } from 'lucide-react';
import { callsAPI } from '../../api';
import UserAvatar from './UserAvatar';
import styles from './CallFeedbackModal.module.css';

const FEEDBACK_OPTIONS = [
  'Friendly',
  'Great conversation',
  'Good listener',
  'Funny',
  'Respectful',
];

function formatDuration(value) {
  const totalSeconds = Math.max(0, Math.floor(Number(value) || 0));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export default function CallFeedbackModal({ meta, onClose, onRetry, onAddCoins }) {
  const [rating, setRating] = useState(0);
  const [selectedFeedback, setSelectedFeedback] = useState([]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const name = meta?.isAnonymous ? 'Anonymous caller' : (meta?.peerName || 'Your caller');
  const CallTypeIcon = meta?.mode === 'video' ? Video : Phone;

  const toggleFeedback = (option) => {
    setSelectedFeedback((current) => current.includes(option)
      ? current.filter((item) => item !== option)
      : [...current, option]);
  };

  const submitRating = async () => {
    if (submitting || !rating) return;
    if (!meta?.callId) {
      setError('This call could not be identified. Please close this window and try again.');
      return;
    }

    setSubmitting(true);
    setError('');
    const feedback = [...selectedFeedback, ...(note.trim() ? [note.trim()] : [])];
    try {
      await callsAPI.rate(meta.callId, null, rating, feedback);
      setSubmitted(true);
    } catch (requestError) {
      setError(requestError?.response?.data?.error || 'Could not submit your rating. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.backdrop} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className={styles.card} role="dialog" aria-modal="true" aria-labelledby="call-feedback-title">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close call feedback"
          style={{ position: 'absolute', top: 12, right: 12, zIndex: 2, display: 'grid', placeItems: 'center', width: 34, height: 34, border: '1px solid rgba(255,255,255,.12)', borderRadius: '50%', background: 'rgba(255,255,255,.05)', color: 'inherit', cursor: 'pointer' }}
        >
          <X size={17} />
        </button>

        <div className={styles.summary}>
          <div className={styles.eyebrow}><span /> Call ended</div>
          <div className={styles.callerRow}>
            <UserAvatar
              user={{ name, profile_picture: meta?.peerPicture }}
              size={64}
              style={{ border: '2px solid rgba(167,139,250,.35)' }}
            />
            <div>
              <div className={styles.peerName}>{name}</div>
              <div className={styles.duration}>
                <strong>{formatDuration(meta?.durationSecs)}</strong>
                <span><CallTypeIcon size={13} aria-hidden="true" /> {meta?.mode === 'video' ? 'Video call' : 'Voice call'}</span>
                {Number(meta?.coinsSpent) > 0 && <span>{meta.coinsSpent} coins</span>}
              </div>
            </div>
          </div>
          <div className={styles.socialActions}>
            {onRetry && (
              <button type="button" onClick={onRetry}>
                <Phone size={15} /> Call again
              </button>
            )}
            {onAddCoins && (
              <button type="button" className={styles.follow} onClick={onAddCoins}>
                <Coins size={15} /> Get coins
              </button>
            )}
          </div>
        </div>

        <div className={styles.body}>
          {submitted ? (
            <>
              <h2 className={styles.title} id="call-feedback-title">Thanks for your feedback</h2>
              <p className={styles.subtitle}>Your rating helps improve future conversations.</p>
              <button
                type="button"
                onClick={onClose}
                style={{ width: '100%', minHeight: 44, border: 0, borderRadius: 14, background: '#8b5cf6', color: '#fff', font: 'inherit', fontWeight: 700, cursor: 'pointer' }}
              >
                Done
              </button>
            </>
          ) : (
            <>
              <h2 className={styles.title} id="call-feedback-title">How was your call?</h2>
              <p className={styles.subtitle}>Rate the conversation. Your feedback helps make Bloop better.</p>
              <div className={styles.stars} role="group" aria-label="Rate this call">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setRating(value)}
                    aria-label={`${value} star${value === 1 ? '' : 's'}`}
                    aria-pressed={rating === value}
                    style={{ border: 0, padding: 4, background: 'transparent', color: value <= rating ? '#fbbf24' : '#655e73', cursor: 'pointer' }}
                  >
                    <Star size={30} fill={value <= rating ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
              <div className={styles.hint}>{rating ? `${rating} out of 5` : 'Tap a star to rate your call'}</div>

              <div className={styles.tagsHeading}>
                <span>What stood out?</span>
                <span>Optional</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {FEEDBACK_OPTIONS.map((option) => {
                  const selected = selectedFeedback.includes(option);
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => toggleFeedback(option)}
                      aria-pressed={selected}
                      style={{ padding: '7px 10px', border: `1px solid ${selected ? 'rgba(167,139,250,.6)' : 'rgba(255,255,255,.12)'}`, borderRadius: 999, background: selected ? 'rgba(139,92,246,.2)' : 'rgba(255,255,255,.03)', color: selected ? '#e9ddff' : '#b7afcd', font: 'inherit', fontSize: 11, cursor: 'pointer' }}
                    >
                      {option}
                    </button>
                  );
                })}
              </div>
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value.slice(0, 300))}
                maxLength={300}
                rows={3}
                aria-label="Additional feedback"
                placeholder="Anything else you'd like to share? (optional)"
                style={{ boxSizing: 'border-box', width: '100%', padding: 12, border: '1px solid rgba(255,255,255,.1)', borderRadius: 12, background: 'rgba(255,255,255,.03)', color: 'inherit', font: 'inherit', fontSize: 13, resize: 'vertical' }}
              />
              {error && <p className={styles.friendError} role="alert">{error}</p>}
              <button
                type="button"
                onClick={submitRating}
                disabled={!rating || submitting}
                style={{ width: '100%', minHeight: 46, marginTop: 16, border: 0, borderRadius: 14, background: '#8b5cf6', color: '#fff', font: 'inherit', fontWeight: 700, cursor: !rating || submitting ? 'default' : 'pointer' }}
              >
                {submitting ? 'Submitting...' : 'Submit rating'}
              </button>
            </>
          )}
          <div className={styles.safetyFooter}>Thanks for helping keep conversations welcoming.</div>
        </div>
      </section>
    </div>
  );
}
