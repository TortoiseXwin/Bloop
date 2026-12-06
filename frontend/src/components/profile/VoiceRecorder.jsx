import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { profileAPI } from '../../api';
import VoicePlayButton from '../shared/VoicePlayButton';
import { stopVoice } from '../../hooks/useVoicePlayer';
import { ensureMedia } from '../../utils/mediaPermissions';
import { buildVoiceScripts } from '../../utils/voiceScripts';
import { PROFILE_QUERY_KEY } from '../../hooks/useProfileQuery';

const MIN_SEC = 3;
export const MAX_SEC = 10;
const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];

const fmt = (s) => `0:${String(Math.floor(s)).padStart(2, '0')}`;

const STYLE_META = {
  warm:  { emoji: '💛', desc: 'Friendly & genuine', color: '#f59e0b' },
  fun:   { emoji: '😄', desc: 'Playful & upbeat',   color: '#ec4899' },
  short: { emoji: '⚡', desc: 'Quick & punchy',     color: '#6366f1' },
};
const DEFAULT_META = { emoji: '🎙️', desc: '', color: '#6366f1' };

// Hints, not a script: people should say something in their own words.
const HINTS_BASE = ['Your name', "Where you're from", 'What you love talking about'];
const HINTS_EARNER = [...HINTS_BASE, 'Invite them to call'];
const HINTS_PAYER = [...HINTS_BASE, "What you're looking for"];

// `ref.start()` lets a parent drive recording from its own button (hideStart hides ours);
// onStateChange({ phase }) keeps that button in sync.
const VoiceRecorder = forwardRef(function VoiceRecorder({ initialUrl = null, initialDuration = null, onChange, scriptContext = {}, hideStart = false, onStateChange }, ref) {
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(initialUrl);
  const [duration, setDuration] = useState(initialDuration);
  const [phase, setPhase] = useState(initialUrl ? 'saved' : 'compose');
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [failed, setFailed] = useState(false);
  const [take, setTake] = useState(null);
  const [seed, setSeed] = useState(0);
  const [scriptId, setScriptId] = useState(null);
  const [showExamples, setShowExamples] = useState(false);
  const isEarner = !!scriptContext?.isEarner;

  const recRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const startRef = useRef(0);
  const timerRef = useRef(null);
  const limitRef = useRef(null);

  const scripts = useMemo(() => buildVoiceScripts(scriptContext, seed), [scriptContext, seed]);
  const script = scripts.find((s) => s.id === scriptId) || null;

  // `failed` = recording couldn't start or the upload didn't go through; the parent uses it to let people carry on.
  useEffect(() => { onStateChange?.({ phase, failed }); }, [phase, failed, onStateChange]);

  useEffect(() => {
    setUrl(initialUrl);
    setDuration(initialDuration);
    setPhase((p) => (p === 'compose' || p === 'saved' ? (initialUrl ? 'saved' : 'compose') : p));
  }, [initialUrl, initialDuration]);

  useEffect(() => () => {
    clearInterval(timerRef.current);
    clearTimeout(limitRef.current);
    if (recRef.current?.state === 'recording') { recRef.current.onstop = null; recRef.current.stop(); }
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  useEffect(() => () => { if (take?.url) URL.revokeObjectURL(take.url); }, [take]);

  const stop = () => {
    clearInterval(timerRef.current);
    clearTimeout(limitRef.current);
    if (recRef.current?.state === 'recording') recRef.current.stop();
    streamRef.current?.getTracks().forEach((t) => t.stop());
  };

  // Any failure to start (also from Retake, where the old take is already gone) lands back on
  // compose with the reason, so there's always a way forward.
  const failStart = (msg) => { setPhase('compose'); setError(msg); setFailed(true); };

  const start = async () => {
    setError('');
    setFailed(false);
    if (typeof MediaRecorder === 'undefined') {
      failStart("Voice recording isn't supported in this browser. Try Chrome or Safari.");
      return;
    }
    const granted = await ensureMedia({ audio: true, reason: 'voice' });
    if (!granted.audio) {
      failStart('Microphone access is needed to record. Allow it in your browser settings and try again.');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      failStart("We couldn't start your microphone. Check that no other app is using it and try again.");
      return;
    }
    stopVoice();
    const mimeType = MIME_TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
    let rec;
    try {
      rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      failStart("Voice recording couldn't start on this device. Try another browser.");
      return;
    }
    chunksRef.current = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
    rec.onstop = () => {
      const secs = (Date.now() - startRef.current) / 1000;
      if (secs < MIN_SEC) {
        setPhase(url ? 'saved' : 'compose');
        setError(`Too short — keep talking for at least ${MIN_SEC} seconds.`);
        return;
      }
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || mimeType || 'audio/webm' });
      setTake({ blob, url: URL.createObjectURL(blob), secs: Math.min(MAX_SEC, Math.round(secs)) });
      setPhase('review');
    };
    try {
      rec.start(250);
    } catch {
      stream.getTracks().forEach((t) => t.stop());
      failStart("Voice recording couldn't start on this device. Try another browser.");
      return;
    }
    streamRef.current = stream;
    recRef.current = rec;
    startRef.current = Date.now();
    setElapsed(0);
    setPhase('recording');
    // Hard stop at exactly MAX_SEC (the server's cap); the interval only drives the display
    limitRef.current = setTimeout(stop, MAX_SEC * 1000);
    timerRef.current = setInterval(() => {
      setElapsed(Math.min(MAX_SEC, (Date.now() - startRef.current) / 1000));
    }, 200);
  };

  const publish = async () => {
    if (!take) return;
    stopVoice();
    setFailed(false);
    setPhase('uploading');
    try {
      const { data } = await profileAPI.uploadVoiceIntro(take.blob);
      setUrl(data.voice_intro_url);
      setDuration(data.voice_intro_duration_sec);
      setTake(null);
      setPhase('saved');
      queryClient.invalidateQueries({ queryKey: PROFILE_QUERY_KEY });
      onChange?.(data);
    } catch (e) {
      setError(e?.response?.data?.error || 'Upload failed. Please try again.');
      setFailed(true);
      setPhase('review');
    }
  };

  // Leave review right away so nothing blank shows while the mic is being requested
  const retake = () => { stopVoice(); setTake(null); setPhase('compose'); start(); };

  const remove = async () => {
    setError('');
    stopVoice();
    try {
      await profileAPI.deleteVoiceIntro();
      setUrl(null);
      setDuration(null);
      setPhase('compose');
      queryClient.invalidateQueries({ queryKey: PROFILE_QUERY_KEY });
      onChange?.({ voice_intro_url: null, voice_intro_duration_sec: null });
    } catch (e) {
      setError(e?.response?.data?.error || "Couldn't delete your voice intro. Please try again.");
    }
  };

  useImperativeHandle(ref, () => ({ start }));

  const ghostBtn = {
    flex: 1, height: 40, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-input)',
    color: 'var(--text-primary)', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  };
  const primaryBtn = { ...ghostBtn, border: 'none', background: 'var(--accent, #6366f1)', color: '#fff' };

  const lang = scripts[0]?.lang || 'English';
  const hints = isEarner ? HINTS_EARNER : HINTS_PAYER;
  const activeMeta = script ? (STYLE_META[script.id] || DEFAULT_META) : null;

  const hintChips = (compact) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: compact ? 6 : 8 }}>
      {hints.map((h) => (
        <span
          key={h}
          style={{
            padding: compact ? '4px 10px' : '7px 14px', borderRadius: 999,
            fontSize: compact ? 11.5 : 13, fontWeight: 600, color: 'var(--text-primary)',
            background: 'var(--bg-input)', border: '1px solid var(--border-color)',
          }}
        >
          {h}
        </span>
      ))}
    </div>
  );

  const examplePanel = script ? (
    <div
      key={`${script.id}-${seed}`}
      style={{
        padding: '14px', borderRadius: 18,
        background: `linear-gradient(145deg, ${activeMeta.color}14, transparent 70%), var(--bg-input)`,
        border: `1px solid ${activeMeta.color}33`,
        animation: 'vrReveal 0.28s cubic-bezier(0.22,1,0.36,1) both',
      }}
    >
      <p style={{ margin: '0 0 10px', fontSize: 14, lineHeight: 1.7, color: 'var(--text-primary)', fontStyle: 'italic' }}>
        &ldquo;{script.text}&rdquo;
      </p>
      <button
        type="button"
        onClick={() => setSeed((n) => n + 1)}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 5, height: 26, padding: '0 11px', borderRadius: 13, cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 11.5, fontWeight: 700, border: `1px solid ${activeMeta.color}44`, background: 'var(--bg-card)', color: 'var(--text-primary)',
        }}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="16 3 21 3 21 8" /><line x1="4" y1="20" x2="21" y2="3" />
          <polyline points="21 16 21 21 16 21" /><line x1="15" y1="15" x2="21" y2="21" /><line x1="4" y1="4" x2="9" y2="9" />
        </svg>
        Another
      </button>
    </div>
  ) : null;

  const scriptCard = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ textAlign: 'center' }}>
        <div style={{
          width: 54, height: 54, borderRadius: '50%', margin: '0 auto 12px', display: 'grid', placeItems: 'center',
          background: 'rgba(99,102,241,0.12)', color: 'var(--accent, #6366f1)',
        }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M19 10v1a7 7 0 0 1-14 0v-1" /><line x1="12" y1="18" x2="12" y2="22" />
          </svg>
        </div>
        <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)', fontFamily: 'var(--font-heading)', letterSpacing: '-0.02em' }}>
          Say something about you
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
          {lang} &middot; {MIN_SEC}&ndash;{MAX_SEC} sec
        </div>
      </div>

      {hintChips(false)}

      <button
        type="button"
        onClick={() => setShowExamples((v) => !v)}
        aria-expanded={showExamples}
        style={{
          alignSelf: 'center', display: 'inline-flex', alignItems: 'center', gap: 5, background: 'none', border: 'none', padding: '2px 4px', cursor: 'pointer', fontFamily: 'inherit',
          fontSize: 12.5, fontWeight: 700, color: 'var(--accent, #6366f1)',
        }}
      >
        See an example
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
          style={{ transform: showExamples ? 'rotate(180deg)' : 'none', transition: 'transform 0.18s' }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {showExamples && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, animation: 'vrReveal 0.24s cubic-bezier(0.22,1,0.36,1) both' }}>
          <div role="radiogroup" aria-label="Example style" style={{ display: 'flex', gap: 6 }}>
            {scripts.map((s) => {
              const active = s.id === scriptId;
              const meta = STYLE_META[s.id] || DEFAULT_META;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setScriptId(s.id)}
                  style={{
                    flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    height: 36, borderRadius: 18, cursor: 'pointer', fontFamily: 'inherit',
                    fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)',
                    border: `1.5px solid ${active ? meta.color : 'var(--border-color)'}`,
                    background: active ? `${meta.color}1a` : 'var(--bg-input)',
                    transition: 'border-color 0.18s, background 0.18s',
                  }}
                >
                  <span style={{ fontSize: 14 }}>{meta.emoji}</span>
                  {s.label}
                </button>
              );
            })}
          </div>
          {examplePanel}
        </div>
      )}

      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'center' }}>
        Don&rsquo;t say phone numbers or addresses.
      </div>
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <style>{'@keyframes vrPulse{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.45)}50%{box-shadow:0 0 0 12px rgba(239,68,68,0)}}@keyframes vrSpin{to{transform:rotate(360deg)}}@keyframes vrReveal{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}'}</style>
      {phase === 'compose' && (
        <>
          {scriptCard}
          {!hideStart && (
            <button
              type="button"
              onClick={start}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, height: 52, borderRadius: 14, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                background: 'var(--accent, #6366f1)', color: '#fff', fontSize: 15, fontWeight: 700, boxShadow: '0 6px 20px rgba(99,102,241,0.3)',
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M19 10v1a7 7 0 0 1-14 0v-1" /><line x1="12" y1="18" x2="12" y2="22" />
              </svg>
              Start recording
            </button>
          )}
          {url && <button type="button" onClick={() => setPhase('saved')} style={{ ...ghostBtn, flex: 'none' }}>Keep my current intro</button>}
        </>
      )}

      {phase === 'recording' && (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, padding: '16px 14px', borderRadius: 16, background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.25)' }}>
          {hintChips(true)}
          <div style={{ fontSize: 13, fontWeight: 700, color: '#ef4444', fontVariantNumeric: 'tabular-nums' }}>
            Recording &middot; {fmt(elapsed)} / {fmt(MAX_SEC)}
          </div>
          <div style={{ width: '100%', height: 4, borderRadius: 2, background: 'rgba(239,68,68,0.15)', overflow: 'hidden' }}>
            <div style={{ width: `${Math.min(100, (elapsed / MAX_SEC) * 100)}%`, height: '100%', background: '#ef4444', transition: 'width .2s linear' }} />
          </div>
          <button
            type="button"
            onClick={stop}
            disabled={elapsed < MIN_SEC}
            aria-label="Stop recording"
            style={{
              width: 64, height: 64, borderRadius: '50%', border: 'none', background: '#ef4444',
              cursor: elapsed < MIN_SEC ? 'default' : 'pointer', display: 'grid', placeItems: 'center',
              animation: 'vrPulse 1.4s ease-out infinite', opacity: elapsed < MIN_SEC ? 0.6 : 1,
            }}
          >
            <span style={{ width: 20, height: 20, borderRadius: 4, background: '#fff' }} />
          </button>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {elapsed < MIN_SEC ? `Keep going — at least ${MIN_SEC} seconds` : 'Tap to finish'}
          </div>
        </div>
      )}

      {phase === 'review' && take && (
        <>
          <VoicePlayButton url={take.url} duration={take.secs} variant="bar" label="Listen back" />
          <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>Only you can hear this until you tap &ldquo;Use this&rdquo;.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={retake} style={ghostBtn}>Retake</button>
            <button type="button" onClick={publish} style={primaryBtn}>Use this</button>
          </div>
        </>
      )}

      {phase === 'uploading' && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '22px 14px', borderRadius: 16,
          background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-muted)', fontSize: 13, fontWeight: 600,
        }}>
          <span style={{
            width: 16, height: 16, borderRadius: '50%', border: '2px solid var(--accent, #6366f1)',
            borderTopColor: 'transparent', animation: 'vrSpin .7s linear infinite',
          }} />
          Saving your voice&hellip;
        </div>
      )}

      {phase === 'saved' && url && (
        <>
          <VoicePlayButton url={url} duration={duration} variant="bar" label="Your voice intro" />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => { setError(''); setPhase('compose'); }} style={ghostBtn}>Re-record</button>
            <button type="button" onClick={remove} style={{ ...ghostBtn, color: '#ef4444' }}>Delete</button>
          </div>
        </>
      )}

      {error && <div role="alert" style={{ fontSize: 12, color: '#ef4444', fontWeight: 500 }}>{error}</div>}
    </div>
  );
});

export default VoiceRecorder;
