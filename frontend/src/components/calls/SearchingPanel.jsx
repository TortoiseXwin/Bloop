import React, { useState, useEffect } from 'react';
import UserAvatar from '../shared/UserAvatar';
import { readMmStorage } from './mmStorage';

const SURFACE_INFO = {
  audio: { noun: 'voice call', title: 'Finding you a voice call', icon: s => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="22" /></svg> },
  video: { noun: 'video call', title: 'Finding you a video call', icon: s => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="23 7 16 12 23 17 23 7" /><rect x="1" y="5" width="15" height="14" rx="2" /></svg> },
  chat: { noun: 'chat', title: 'Finding someone to chat with', icon: s => <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg> },
};

const PURPOSE_HEADLINES = {
  Casual: 'Finding someone to keep it light',
  Friends: 'Finding someone up for a friendly chat',
  Romantic: 'Looking for someone open to a real connection',
};

const VIBE_HEADLINES = {
  Playful: 'Matching your playful vibe',
  Hyped: 'Finding someone with matching energy',
  Lonely: 'Finding someone up for a long chat',
};

const SURFACE_HEADLINES = {
  audio: 'Lining up a voice call for you',
  video: 'Finding someone ready on camera',
  chat: 'Finding someone ready to chat',
};

function buildSearchHeadlines(surface, prefs, widening) {
  const info = SURFACE_INFO[surface] || SURFACE_INFO.audio;
  const lines = [info.title];
  const lang = prefs?.language && prefs.language !== 'Any' ? prefs.language : null;
  const city = prefs?.city && prefs.city !== 'Anywhere' ? prefs.city : null;
  const locs = city && Array.isArray(prefs?.localities) ? prefs.localities : [];
  if (lang) lines.push(`Looking for ${lang} speakers`);
  if (city) lines.push(`Checking who's online in ${city}`);
  if (locs.length) lines.push(`Searching around ${locs[0]}${locs.length > 1 ? ` and ${locs.length - 1} more` : ''}`);
  if (PURPOSE_HEADLINES[prefs?.purpose]) lines.push(PURPOSE_HEADLINES[prefs.purpose]);
  if (VIBE_HEADLINES[prefs?.mood]) lines.push(VIBE_HEADLINES[prefs.mood]);
  lines.push(SURFACE_HEADLINES[surface] || SURFACE_HEADLINES.audio);
  if (widening) lines.push('Widening to people close to your picks');
  return lines;
}

const HEADLINE_SECS = 3;
const AUTO_MINIMISE_MS = 6000;

export default function SearchingPanel({ mmState, mmSurface, darkMode, currentUser, prefs, onCancel, onEditPrefs, mmProgress, mmRinging, mmMatchedEarner, mmSafeWarning, onSafeAck }) {
  const matched = mmState === 'pending_accept';
  const info = SURFACE_INFO[mmSurface] || SURFACE_INFO.audio;
  const [startTs, setStartTs] = useState(() => readMmStorage()?.ts || Date.now());
  const [elapsed, setElapsed] = useState(() => Math.floor((Date.now() - startTs) / 1000));
  const [minimised, setMin] = useState(false);
  const [ghostIdx, setGhostIdx] = useState(0);

  useEffect(() => {
    const sync = () => { const ts = readMmStorage()?.ts; if (ts) setStartTs(ts); };
    window.addEventListener('bloop:mm-change', sync);
    return () => window.removeEventListener('bloop:mm-change', sync);
  }, []);

  useEffect(() => {
    setElapsed(Math.floor((Date.now() - startTs) / 1000));
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - startTs) / 1000)), 1000);
    return () => clearInterval(id);
  }, [startTs]);

  useEffect(() => {
    if (matched) return;
    const id = setInterval(() => setGhostIdx(i => (i + 1) % 4), 2400);
    return () => clearInterval(id);
  }, [matched]);

  useEffect(() => {
    if (matched) { setMin(false); }
  }, [matched]);

  useEffect(() => {
    if (matched || minimised || mmSafeWarning) return;
    const id = setTimeout(() => setMin(true), AUTO_MINIMISE_MS);
    return () => clearTimeout(id);
  }, [matched, minimised, mmSafeWarning, prefs]);

  const neutral = !minimised;
  const t = neutral
    ? (darkMode
      ? { ink: '#f5f5f7', sub: 'rgba(255,255,255,0.62)', muted: 'rgba(255,255,255,0.4)', line: 'rgba(255,255,255,0.1)', fill: 'rgba(255,255,255,0.05)', fill2: 'rgba(255,255,255,0.09)', base: '#14141f', shadow: '0 8px 28px rgba(0,0,0,0.45)' }
      : { ink: '#0f172a', sub: 'rgba(15,23,42,0.62)', muted: 'rgba(15,23,42,0.42)', line: 'rgba(15,23,42,0.1)', fill: 'rgba(15,23,42,0.035)', fill2: 'rgba(15,23,42,0.06)', base: '#ffffff', shadow: '0 8px 24px rgba(15,23,42,0.08)' })
    : (darkMode
      ? { ink: '#f5f5f7', sub: 'rgba(255,255,255,0.66)', muted: 'rgba(255,255,255,0.45)', line: 'rgba(244,63,94,0.28)', fill: 'rgba(255,255,255,0.05)', fill2: 'rgba(244,63,94,0.16)', base: '#17131c', shadow: '0 10px 30px rgba(0,0,0,0.5)' }
      : { ink: '#1f1720', sub: 'rgba(31,23,32,0.66)', muted: 'rgba(31,23,32,0.48)', line: 'rgba(244,63,94,0.22)', fill: 'rgba(244,63,94,0.05)', fill2: 'rgba(244,63,94,0.09)', base: '#ffffff', shadow: '0 10px 28px rgba(244,63,94,0.14)' });

  const rose = neutral ? t.ink : '#f43f5e';
  const grad = neutral ? t.ink : 'linear-gradient(135deg, #f43f5e 0%, #fb7185 50%, #fbbf24 100%)';
  const brand = '#f43f5e';
  const brandSoft = darkMode ? 'rgba(244,63,94,0.16)' : 'rgba(244,63,94,0.09)';
  const dotColors = ['#f43f5e', '#fb7185', '#fbbf24'];
  const spinRing = 'conic-gradient(from 0deg, transparent 60%, #fbbf24 80%, #f43f5e 100%)';
  const green = '#10b981';
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;

  const budgetRemSecs = mmProgress?.budgetRemainingMs != null ? Math.ceil(mmProgress.budgetRemainingMs / 1000) : null;
  const isNearTimeout = budgetRemSecs != null && budgetRemSecs <= 10;

  const stage = matched
    ? 'Match found — connecting you now'
    : mmRinging != null && mmRinging > 0
    ? `Ringing ${mmRinging} ${mmRinging === 1 ? 'person' : 'people'}...`
    : isNearTimeout
    ? `Running out of time — ${budgetRemSecs}s left`
    : elapsed < 6 ? "Checking who's online right now"
    : elapsed < 25 ? 'Looking for someone who fits your preferences'
    : elapsed < 50 ? 'Real people, so it can take a minute'
    : 'Taking longer than usual — still searching';

  const locs = Array.isArray(prefs?.localities) ? prefs.localities : [];
  const hasCity = !!prefs?.city && prefs.city !== 'Anywhere';
  const prefChips = prefs ? [
    { key: 'language', k: 'Language', v: prefs.language && prefs.language !== 'Any' ? prefs.language : 'Any language', any: !prefs.language || prefs.language === 'Any' },
    { key: 'city', k: 'City', v: hasCity ? prefs.city : 'Anywhere', any: !hasCity },
    hasCity ? { key: 'locality', k: 'Locality', v: locs.length ? (locs.length > 2 ? `${locs.slice(0, 2).join(', ')} +${locs.length - 2}` : locs.join(', ')) : `All of ${prefs.city}`, any: !locs.length } : null,
    { key: 'purpose', k: 'Purpose', v: prefs.purpose && !['Exploring', 'Any'].includes(prefs.purpose) ? prefs.purpose : 'Open to anything', any: !prefs.purpose || ['Exploring', 'Any'].includes(prefs.purpose) },
    { key: 'vibe', k: 'Vibe', v: prefs.mood && prefs.mood !== 'Exploring' ? prefs.mood : 'Any vibe', any: !prefs.mood || prefs.mood === 'Exploring' },
  ].filter(Boolean) : [];

  const hasSpecificPrefs = prefChips.some(c => !c.any);
  const widening = !matched && hasSpecificPrefs && elapsed > 30;
  const matchedon = (mmMatchedEarner?.reasons || []).map(r => r.v);
  const headlines = buildSearchHeadlines(mmSurface, prefs, widening);
  const headlineIdx = Math.floor(elapsed / HEADLINE_SECS) % headlines.length;
  const headline = headlines[headlineIdx];

  const ringMaskThin = 'radial-gradient(farthest-side, transparent calc(100% - 1.5px), #000 calc(100% - 1.5px))';
  const hasPhoto = !!(currentUser?.profile_picture || currentUser?.avatar || currentUser?.photo_url);
  const initial = (currentUser?.name || currentUser?.username || 'Y').trim().charAt(0).toUpperCase();

  const ghost = size => (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      {matched && mmMatchedEarner ? (
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', overflow: 'hidden', border: `2px solid ${green}`, boxShadow: `0 0 12px ${green}30`, animation: 'rcbPop .45s ease-out both' }}>
          {mmMatchedEarner.pic
            ? <img src={mmMatchedEarner.pic} alt={mmMatchedEarner.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: green, color: '#fff', fontSize: size * 0.4, fontWeight: 800 }}>{(mmMatchedEarner.name || '?').charAt(0).toUpperCase()}</div>}
        </div>
      ) : matched ? (
        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: green, display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'rcbPop .45s ease-out both', boxShadow: `0 0 16px ${green}46` }}>
          <svg width={size * 0.42} height={size * 0.42} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
        </div>
      ) : (
        <>
          <div style={{ position: 'absolute', inset: -2, borderRadius: '50%', background: spinRing, WebkitMask: ringMaskThin, mask: ringMaskThin, animation: 'rcbSpin 1.6s linear infinite', opacity: 0.85 }} />
          {[0, 1, 2, 3].map(i => (
            <div key={i} style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: t.fill2, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: ghostIdx === i ? 1 : 0, transform: `scale(${ghostIdx === i ? 1 : 0.92})`, transition: 'opacity .6s ease, transform .6s ease' }}>
              <svg width={size * 0.44} height={size * 0.44} viewBox="0 0 24 24" fill="none" stroke={neutral ? t.muted : rose} strokeOpacity={neutral ? 1 : 0.7} strokeWidth="1.7" strokeLinecap="round">
                <circle cx="12" cy={[8, 7.5, 8.5, 8][i]} r={[4, 3.6, 4.2, 3.8][i]} /><path d={['M4 20c0-4 3.6-7 8-7s8 3 8 7', 'M5 20c0-3.6 3.1-6.5 7-6.5s3.9 2.9 7 6.5', 'M4 20c0-4.4 3.6-7.5 8-7.5s8 3.1 8 7.5', 'M4.5 20c0-3.8 3.4-6.8 7.5-6.8s7.5 3 7.5 6.8'][i]} />
              </svg>
            </div>
          ))}
        </>
      )}
    </div>
  );

  const me = size => (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <div style={{ width: size, height: size, borderRadius: '50%', overflow: 'hidden', boxShadow: `0 0 0 2px ${t.base}, 0 0 0 3px ${t.line}` }}>
        {hasPhoto ? <UserAvatar user={currentUser} size={size} /> : (
          <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: neutral ? t.fill2 : grad, color: neutral ? t.ink : '#fff', fontSize: size * 0.4, fontWeight: 800, letterSpacing: '-0.02em' }}>{initial}</div>
        )}
      </div>
      <span style={{ position: 'absolute', bottom: 0, right: 0, width: size * 0.24, height: size * 0.24, borderRadius: '50%', background: green, border: `2px solid ${t.base}` }} />
    </div>
  );

  const connector = (
    <div aria-hidden style={{ display: 'flex', alignItems: 'center', gap: 3, padding: '0 5px' }}>
      {[0, 1, 2].map(i => (
        <span key={i} style={{ width: 4, height: 4, borderRadius: '50%', background: dotColors[i], animation: `rcbDot 1.25s ${i * 0.18}s ease-in-out infinite` }} />
      ))}
    </div>
  );

  if (minimised) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <div
          role="button" tabIndex={0} aria-label="Show search details"
          onClick={() => setMin(false)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMin(false); } }}
          style={{
            pointerEvents: 'auto', position: 'relative', overflow: 'hidden', width: '100%', maxWidth: 400, display: 'flex', alignItems: 'center', gap: 10,
            padding: '6px 6px 6px 8px', borderRadius: 999, cursor: 'pointer',
            background: t.base, border: `1px solid ${t.line}`, boxShadow: darkMode ? '0 6px 20px rgba(0,0,0,0.4)' : '0 4px 16px rgba(31,23,32,0.08)',
            animation: 'rcbRise .35s ease-out both', WebkitTapHighlightColor: 'transparent',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0 }} aria-hidden>
            {me(30)}
            {connector}
            {ghost(30)}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, fontWeight: 700, color: t.ink, letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden' }}>
              <span style={{ display: 'flex', color: rose, flexShrink: 0 }} aria-hidden>{info.icon(12)}</span>
              <span key={headline} style={{ overflow: 'hidden', textOverflow: 'ellipsis', animation: 'rcbMsgIn .4s ease-out both' }}>{headline}</span>
            </div>
            <div style={{ fontSize: 11, fontWeight: 500, color: t.sub, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              <span style={{ color: rose, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{clock}</span> · Tap for details
            </div>
          </div>
          <div style={{ flexShrink: 0 }} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
            <button className="rcb-act" onClick={onCancel} aria-label="Stop searching" style={{
              height: 30, padding: '0 14px', borderRadius: 999, border: `1px solid ${t.line}`, background: 'transparent', color: rose, fontSize: 12,
              fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
            }}>
              Stop
            </button>
          </div>
          <div style={{ position: 'absolute', left: 28, right: 28, bottom: 0, height: 1.5, overflow: 'hidden', borderRadius: 2, opacity: 0.8 }} aria-hidden>
            <div style={{ width: '40%', height: '100%', background: 'linear-gradient(90deg, transparent, #f43f5e, #fbbf24, transparent)', animation: 'rcbShimmer 1.8s ease-in-out infinite' }} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      pointerEvents: 'auto', padding: '16px 16px 14px', borderRadius: 22, background: t.base, border: `1px solid ${t.line}`, boxShadow: t.shadow,
      animation: 'rcbRise .35s ease-out both', maxHeight: 'calc(100dvh - env(safe-area-inset-bottom, 0px) - 84px)', overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <div style={{
          width: 30, height: 30, borderRadius: '50%', flexShrink: 0, background: matched ? `${green}1f` : brandSoft, color: matched ? green : brand, display: 'flex',
          alignItems: 'center', justifyContent: 'center', transition: 'background .4s',
        }}>
          {info.icon(14)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: t.ink, letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {matched
              ? (mmMatchedEarner ? `Connecting you with ${mmMatchedEarner.name}` : 'Connecting you now...')
              : <span key={headline} style={{ display: 'inline-block', animation: 'rcbMsgIn .4s ease-out both' }}>{headline}</span>}
          </div>
          <div key={stage} style={{ fontSize: 11.5, fontWeight: 500, color: matched ? green : t.sub, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', animation: 'rcbMsgIn .4s ease-out both' }}>
            {stage}
          </div>
        </div>
        {!matched && (
          <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: brand, fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ width: 5, height: 5, borderRadius: '50%', background: brand, animation: 'rcbPulse 1.4s ease-in-out infinite' }} />
            {clock}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 8px', marginBottom: 18 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          {me(54)}
          <span style={{ fontSize: 11, fontWeight: 700, color: t.ink }}>You</span>
        </div>
        <div style={{ flex: 1, position: 'relative', height: 6, marginBottom: 20 }}>
          <div style={{
            position: 'absolute', left: 0, right: 0, top: 2, height: 2, borderRadius: 2,
            background: matched ? green : `repeating-linear-gradient(90deg, ${t.line} 0 5px, transparent 5px 10px)`, transition: 'background .4s',
          }} />
          {!matched && [0, 0.6, 1.2].map((d, i) => (
            <span key={d} style={{ position: 'absolute', top: 8, width: 6, height: 6, borderRadius: '50%', background: dotColors[i], opacity: 0, animation: `rcbTravel 1.8s ${d}s ease-in-out infinite` }} />
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          {ghost(54)}
          <span style={{ fontSize: 11, fontWeight: 700, color: matched ? green : t.sub, maxWidth: 60, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {matched ? (mmMatchedEarner?.name || 'Found') : 'Your match'}
          </span>
        </div>
      </div>

      {!matched && prefChips.length > 0 && (
        <div style={{ padding: '10px 12px', borderRadius: 14, background: t.fill, border: `1px solid ${t.line}`, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 800, color: brand, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 8 }}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="17" x2="20" y2="17" /><circle cx="9" cy="7" r="2.2" fill="currentColor" />
              <circle cx="15" cy="17" r="2.2" fill="currentColor" /></svg>
            Matching on
            {onEditPrefs && (
              <button className="rcb-act" onClick={onEditPrefs} aria-label="Edit search filters" style={{
                marginLeft: 'auto', height: 22, padding: '0 9px', borderRadius: 999, border: `1px solid ${t.line}`, background: t.base,
                color: brand, fontSize: 10.5, fontWeight: 700, letterSpacing: 0, textTransform: 'none', cursor: 'pointer', fontFamily: 'inherit',
              }}>
                Edit
              </button>
            )}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px' }}>
            {prefChips.map(c => (
              <button key={c.key} type="button" onClick={onEditPrefs} disabled={!onEditPrefs} style={{
                minWidth: 0, paddingLeft: 8, borderLeft: `2px solid ${c.any ? t.line : brandSoft}`, borderTop: 'none', borderRight: 'none',
                borderBottom: 'none', background: 'none', textAlign: 'left', cursor: onEditPrefs ? 'pointer' : 'default', fontFamily: 'inherit',
              }}>
                <div style={{ fontSize: 10, fontWeight: 600, color: t.muted }}>{c.k}</div>
                <div style={{ fontSize: 12, fontWeight: c.any ? 500 : 700, color: c.any ? t.sub : t.ink, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.v}</div>
              </button>
            ))}
          </div>
          <div style={{ fontSize: 10.5, color: t.sub, marginTop: 8, lineHeight: 1.45 }}>
            {widening
              ? 'No exact match yet — also trying people close to your picks.'
              : hasSpecificPrefs
              ? 'People who fit the most picks are tried first.'
              : 'Open search — anyone available can be matched.'}
          </div>
        </div>
      )}

      {matched && matchedon.length > 0 && (
        <div style={{ padding: '10px 12px', borderRadius: 14, background: `${green}14`, border: `1px solid ${green}40`, marginBottom: 14 }}>
          <div style={{ fontSize: 10, fontWeight: 800, color: green, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 6 }}>You matched on</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {matchedon.map(v => (
              <span key={v} style={{ fontSize: 11.5, fontWeight: 700, color: t.ink, padding: '3px 9px', borderRadius: 999, background: t.base, border: `1px solid ${t.line}` }}>{v}</span>
            ))}
          </div>
        </div>
      )}

      <style>{`
        .rcb-act { transition: transform .12s ease, box-shadow .2s ease, background .2s ease; -webkit-tap-highlight-color: transparent }
        .rcb-act:active { transform: scale(.97) }
        .rcb-act:focus-visible { outline: 2px solid ${rose}; outline-offset: 2px }
        .rcb-act-primary:hover { box-shadow: 0 6px 16px rgba(15,23,42,.22) }
        .rcb-act-ghost:hover { background: ${t.fill2} }
      `}</style>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {!matched && (
          <button className="rcb-act rcb-act-primary" onClick={() => setMin(true)} style={{
            background: grad, boxShadow: darkMode ? 'none' : '0 4px 12px rgba(15,23,42,0.16)',
            flex: 1, height: 36, padding: '0 14px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit',
            color: t.base, fontSize: 12.5, fontWeight: 700, letterSpacing: '0.005em',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}>
            Browse while you wait
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9" /></svg>
          </button>
        )}
        <button className="rcb-act rcb-act-ghost" onClick={onCancel} style={{
          flex: matched ? 1 : '0 0 auto', height: 36, padding: '0 16px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
          border: `1px solid ${matched ? t.line : 'rgba(244,63,94,0.3)'}`, background: matched ? 'transparent' : brandSoft,
          color: matched ? t.sub : brand, fontSize: 12.5, fontWeight: 700,
        }}>
          {matched ? 'Cancel' : 'Stop'}
        </button>
      </div>

      {mmSafeWarning && (
        <div style={{ marginTop: 12, padding: '12px 14px', borderRadius: 14, background: darkMode ? 'rgba(251,191,36,0.1)' : 'rgba(251,191,36,0.12)', border: '1px solid rgba(251,191,36,0.35)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            {mmSafeWarning.earnerPic
              ? <img src={mmSafeWarning.earnerPic} alt={mmSafeWarning.earnerName} style={{ width: 38, height: 38, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
              : <div style={{ width: 38, height: 38, borderRadius: '50%', background: 'rgba(251,191,36,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 18, fontWeight: 700, color: '#f59e0b' }}>{(mmSafeWarning.earnerName || '?').charAt(0).toUpperCase()}</div>}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: t.ink }}>{mmSafeWarning.earnerName} uses safe mode</div>
              <div style={{ fontSize: 11.5, color: t.sub, marginTop: 1 }}>They screen callers before connecting. Confirm to send a request.</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="rcb-act" onClick={() => onSafeAck && onSafeAck(mmSafeWarning.callId, true)} style={{ flex: 1, height: 34, borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit', background: '#f59e0b', color: '#fff', fontSize: 12.5, fontWeight: 700 }}>
              Send request
            </button>
            <button className="rcb-act rcb-act-ghost" onClick={() => onSafeAck ? onSafeAck(mmSafeWarning.callId, false) : onCancel()} style={{ flex: '0 0 auto', height: 34, padding: '0 14px', borderRadius: 999, border: `1px solid ${t.line}`, background: 'transparent', color: t.sub, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
              Skip
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
