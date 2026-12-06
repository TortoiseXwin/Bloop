import React from 'react';

const KEYFRAMES = `@keyframes boostGlow { 0%, 100% { box-shadow: 0 0 0 0 rgba(249,115,22,.55), 0 4px 14px rgba(239,68,68,.35); } 50% { box-shadow: 0 0 0 6px rgba(249,115,22,0), 0 4px 18px rgba(239,68,68,.5); } }
@keyframes boostShine { 0% { left: -40%; } 100% { left: 130%; } }
@keyframes boostFlame { 0%, 100% { transform: scale(1) rotate(-4deg); } 50% { transform: scale(1.18) rotate(4deg); } }
@media (prefers-reduced-motion: reduce) { .boost-anim { animation: none !important; } }`;

// block: full-width banner; default: inline badge.
export default function BoostChip({ boost, block = false, style }) {
  if (!(boost > 1)) return null;
  return (
    <span className="boost-anim" style={{
      position: 'relative', overflow: 'hidden',
      width: block ? '100%' : undefined, boxSizing: 'border-box',
      display: block ? 'flex' : 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
      padding: block ? '10px 14px' : '6px 14px', borderRadius: 999,
      background: 'linear-gradient(135deg, #f97316, #ef4444 55%, #dc2626)',
      border: '1px solid rgba(255,255,255,0.28)',
      textShadow: '0 1px 2px rgba(0,0,0,0.25)', whiteSpace: 'nowrap',
      color: '#fff', fontSize: block ? 14 : 12.5, fontWeight: 900, letterSpacing: '0.03em',
      animation: 'boostGlow 2s ease-in-out infinite', ...style,
    }}>
      <style>{KEYFRAMES}</style>
      <span aria-hidden className="boost-anim" style={{ position: 'absolute', top: 0, bottom: 0, width: '35%', background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent)', animation: 'boostShine 2.6s ease-in-out infinite', pointerEvents: 'none' }} />
      <span aria-hidden className="boost-anim" style={{ fontSize: block ? 18 : 15, display: 'inline-block', animation: 'boostFlame 1.2s ease-in-out infinite' }}>🔥</span>
      <span style={{ position: 'relative' }}>{boost}X BOOST ACTIVE</span>
    </span>
  );
}
