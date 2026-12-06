import React, { useState, useEffect, useRef } from 'react';
import { ratingsAPI } from '../../api';
import { useToast } from '../../context/ToastContext';

const LOCK_SECS = 120;

const EMOJIS = [
  { key: 'great', label: 'Great', face: '😍', color: '#22c55e', bg: 'rgba(34,197,94,0.12)' },
  { key: 'good', label: 'Good', face: '😊', color: '#eab308', bg: 'rgba(234,179,8,0.12)' },
  { key: 'okay', label: 'Okay', face: '😐', color: '#94a3b8', bg: 'rgba(148, 163, 184,0.12)' },
  { key: 'bad', label: 'Bad', face: '😞', color: '#60a5fa', bg: 'rgba(96,165,250,0.12)' },
  { key: 'terrible', label: 'Terrible', face: '😠', color: '#8b5cf6', bg: 'rgba(139,92,246,0.12)' },
];

export default function RateModal({ onClose }) {
  const [emoji, setEmoji] = useState(null);
  const [rating, setRating] = useState(0);
  const [hovered, setHovered] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [timeLeft, setTimeLeft] = useState(LOCK_SECS);
  const toast = useToast();
  const showToast = (msg, type) => (toast?.[type] || toast?.info)?.(msg);

  const timerRef = useRef(null);

  useEffect(() => {
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          onClose();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [onClose]);

  const handleSubmit = async () => {
    if (!emoji || submitting) return;
    setSubmitting(true);
    clearInterval(timerRef.current);
    try {
      await ratingsAPI.submit(rating, feedback, emoji);
      showToast?.('Thanks for your feedback!', 'success');
      onClose();
    } catch {
      showToast?.('Could not submit rating. Please try again.', 'error');
      setSubmitting(false);
    }
  };

  const activeRating = hovered || rating;
  const progressPct = (timeLeft / LOCK_SECS) * 100;
  const mins = Math.floor(timeLeft / 60);
  const secs = timeLeft % 60;
  const countdownText = mins > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${secs}s`;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9500,
        background: 'rgba(0,0,0,0.6)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        style={{
          background: 'var(--bg-card, #ffffff)',
          borderRadius: 20,
          width: '100%',
          maxWidth: 400,
          maxHeight: '90vh',
          overflowY: 'auto',
          boxShadow: '0 20px 60px rgba(0,0,0,0.22)',
          animation: 'rmScaleIn 0.28s cubic-bezier(0.34,1.56,0.64,1)',
        }}
      >
        {/* Countdown bar */}
        <div style={{ height: 4, borderRadius: '20px 20px 0 0', background: 'rgba(99,102,241,0.1)', overflow: 'hidden' }}>
          <div
            style={{
              height: '100%',
              width: `${progressPct}%`,
              background:
                progressPct > 40
                  ? 'linear-gradient(90deg, #6366f1, #818cf8)'
                  : 'linear-gradient(90deg, #ef4444, #f87171)',
              transition: 'width 1s linear, background 0.5s',
              borderRadius: 9999,
            }}
          />
        </div>

        <div style={{ padding: '20px 20px 24px' }}>
          {/* Countdown label */}
          <div
            style={{
              textAlign: 'center',
              fontSize: 11.5,
              fontWeight: 600,
              color: 'var(--text-muted, #94a3b8)',
              marginBottom: 18,
              letterSpacing: '0.02em',
            }}
          >
            Give feedback to continue · {countdownText}
          </div>

          {/* Header */}
          <div style={{ textAlign: 'center', marginBottom: 20 }}>
            <div
              style={{
                fontSize: 16,
                fontWeight: 800,
                color: 'var(--text-primary, #0f172a)',
                fontFamily: 'var(--font-heading)',
                lineHeight: 1.3,
              }}
            >
              How are you feeling after this call?
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #94a3b8)', marginTop: 6, fontWeight: 500 }}>
              Your feedback helps us improve your experience
            </div>
          </div>

          {/* Emoji reactions */}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6, marginBottom: 20 }}>
            {EMOJIS.map((e) => {
              const selected = emoji === e.key;
              return (
                <button
                  key={e.key}
                  onClick={() => setEmoji(e.key)}
                  aria-pressed={selected}
                  aria-label={e.label}
                  style={{
                    flex: 1,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 5,
                    padding: '9px 4px 8px',
                    borderRadius: 14,
                    border: 'none',
                    cursor: 'pointer',
                    background: selected ? e.bg : 'transparent',
                    outline: selected ? `2px solid ${e.color}` : '2px solid transparent',
                    outlineOffset: -2,
                    transform: selected ? 'scale(1.1)' : 'scale(1)',
                    transition: 'all 0.15s cubic-bezier(0.34,1.56,0.64,1)',
                    WebkitTapHighlightColor: 'transparent',
                    fontFamily: 'inherit',
                  }}
                >
                  <span style={{ fontSize: 26, lineHeight: 1 }}>{e.face}</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: selected ? e.color : 'var(--text-muted, #94a3b8)' }}>
                    {e.label}
                  </span>
                </button>
              );
            })}
          </div>

          <div style={{ height: 1, background: 'var(--border-color, rgba(0,0,0,0.08))', marginBottom: 18 }} />

          {/* Star rating */}
          <div style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
                How would you rate this call?
              </span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 99,
                  background: 'rgba(99,102,241,0.08)',
                  color: '#6366f1',
                }}
              >
                Optional
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[1, 2, 3, 4, 5].map((i) => (
                <button
                  key={i}
                  onClick={() => setRating(i === rating ? 0 : i)}
                  onMouseEnter={() => setHovered(i)}
                  onMouseLeave={() => setHovered(0)}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 2,
                    fontSize: 28,
                    lineHeight: 1,
                    color: i <= activeRating ? '#f59e0b' : 'var(--border-color, #d1d5db)',
                    transform: i <= activeRating ? 'scale(1.12)' : 'scale(1)',
                    transition: 'all 0.12s',
                    WebkitTapHighlightColor: 'transparent',
                  }}
                  aria-label={`${i} star`}
                >
                  ★
                </button>
              ))}
              {rating > 0 && (
                <span style={{ fontSize: 11, color: 'var(--text-muted)', alignSelf: 'center', marginLeft: 2, fontWeight: 600 }}>
                  {['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'][rating]}
                </span>
              )}
            </div>
          </div>

          <div style={{ height: 1, background: 'var(--border-color, rgba(0,0,0,0.08))', marginBottom: 18 }} />

          {/* Textarea */}
          <div style={{ marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
                Anything you'd like to share?
              </span>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '2px 7px',
                  borderRadius: 99,
                  background: 'rgba(99,102,241,0.08)',
                  color: '#6366f1',
                }}
              >
                Optional
              </span>
            </div>
            <div style={{ position: 'relative' }}>
              <textarea
                value={feedback}
                onChange={(e) => setFeedback(e.target.value.slice(0, 300))}
                placeholder="Write your feedback here..."
                rows={3}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '12px 12px 28px',
                  borderRadius: 12,
                  border: '1.5px solid var(--border-color, #e5e7eb)',
                  background: 'var(--bg-page, #f8f9fa)',
                  resize: 'none',
                  fontSize: 13.5,
                  color: 'var(--text-primary, #1a1a2e)',
                  fontFamily: 'inherit',
                  outline: 'none',
                  lineHeight: 1.5,
                  transition: 'border-color 0.15s',
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = '#6366f1';
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = 'var(--border-color, #e5e7eb)';
                }}
              />
              <span
                style={{
                  position: 'absolute',
                  bottom: 9,
                  right: 12,
                  fontSize: 10.5,
                  color: 'var(--text-muted, #9ca3af)',
                  fontWeight: 500,
                  pointerEvents: 'none',
                }}
              >
                {feedback.length}/300
              </span>
            </div>
          </div>

          {/* Submit */}
          <button
            onClick={handleSubmit}
            disabled={!emoji || submitting}
            style={{
              width: '100%',
              padding: '14px',
              borderRadius: 50,
              border: 'none',
              background: emoji ? 'linear-gradient(135deg, #6366f1, #8b5cf6)' : 'var(--border-color, #d1d5db)',
              color: '#fff',
              fontSize: 15,
              fontWeight: 700,
              cursor: emoji && !submitting ? 'pointer' : 'not-allowed',
              transition: 'all 0.2s',
              boxShadow: emoji ? '0 4px 18px rgba(99,102,241,0.38)' : 'none',
              fontFamily: 'inherit',
            }}
          >
            {submitting ? 'Submitting...' : 'Submit'}
          </button>
        </div>
      </div>

      <style>{`
        @keyframes rmScaleIn {
          from { transform: scale(0.88); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
}
