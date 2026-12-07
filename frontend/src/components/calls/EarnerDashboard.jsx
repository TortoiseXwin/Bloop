import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { earnerAPI } from '../../api';
import { SignalBars } from './CallStage';
// Temporarily disabled until the withdrawal modal sources are restored.
// import WithdrawalModal from '../coins/WithdrawalModal';
// import WithdrawBlockedModal from '../coins/WithdrawBlockedModal';
import { useWallet } from '../../context/WalletContext';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import useTierCatalog from '../../hooks/useTierCatalog';
import { TierStar } from '../shared/TierStar';
import useDemandBoost from '../../hooks/useDemandBoost';
import BoostChip from './BoostChip';

// const MIN_WITHDRAW_PAISE = 5000;

const FONT = '"Inter", "SF Pro Text", -apple-system, sans-serif';
const FONT_HDG = '"Poppins", "SF Pro Display", -apple-system, sans-serif';
const rupees = p => `₹${((p || 0) / 100).toFixed(2)}`;

function useTierInfo(earnerTier) {
  const { tiers, nameOf, colorOf } = useTierCatalog();
  const idx = Math.max(0, tiers.findIndex(t => t.key === earnerTier));
  const shape = t => t && ({
    key: t.key, label: t.displayName, color: t.color || colorOf(t.key),
    audio: rupees(t.audioPaise), video: rupees(t.videoPaise), threshold: t.thresholdMinutes || 0,
  });
  const cur = shape(tiers[idx]);
  return {
    tier: cur || { key: earnerTier, label: nameOf(earnerTier), color: colorOf(earnerTier), audio: '-', video: '-', threshold: 0 },
    nextTier: shape(tiers[idx + 1]) || null,
  };
}

const WAVE_PROFILE = [2, 3, 5, 6, 7, 8, 9, 8, 9, 8, 7, 6, 5, 3, 2];

function LiveWaveform({ color, animPrefix }) {
  const max = Math.max(...WAVE_PROFILE);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 3, height: 30 }} aria-hidden>
      {WAVE_PROFILE.map((tier, i) => {
        const animTier = Math.min(Math.ceil(tier / 3), 3);
        return (
          <div key={i} style={{
            width: 2.5, borderRadius: 99,
            background: color,
            opacity: 0.45 + (tier / max) * 0.55,
            animation: `${animPrefix}-wave${animTier} ${0.52 + (i % 6) * 0.07}s ease-in-out infinite`,
            animationDelay: `${i * 0.06}s`,
          }} />
        );
      })}
    </div>
  );
}

function CallRow({ call, c }) {
  const type = (call.callType || 'audio').toLowerCase();
  const dur = call.durationSeconds || 0;
  const mins = Math.floor(dur / 60);
  const secs = dur % 60;
  const durLabel = dur > 0 ? (mins > 0 ? `${mins}m ${secs}s` : `${secs}s`) : 'Missed';
  const bonusLabel = dur >= 1200 ? '+30% bonus' : dur >= 600 ? '+15% bonus' : null;
  const when = call.endedAt ? (() => {
    const diff = Date.now() - new Date(call.endedAt).getTime();
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  })() : '';

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 11, padding: '9px 14px',
      borderBottom: `1px solid ${c.border}`,
    }}>
      <div style={{
        width: 34, height: 34, borderRadius: 10, flexShrink: 0,
        background: type === 'video' ? 'rgba(139,92,246,0.1)' : 'rgba(129,140,248,0.1)',
        border: `1px solid ${type === 'video' ? 'rgba(139,92,246,0.2)' : 'rgba(129,140,248,0.2)'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14,
      }}>
        {type === 'video' ? '📹' : '📞'}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700, color: c.text, fontFamily: FONT, lineHeight: 1.2 }}>
          {call._demo ? 'Demo call' : (call.expertName || 'Caller')}
          {call._demo && (
            <span style={{
              marginLeft: 5, fontSize: 9, fontWeight: 700, color: c.muted,
              background: c.light ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.06)',
              padding: '1px 5px', borderRadius: 4,
            }}>DEMO</span>
          )}
        </div>
        <div style={{ fontSize: 10.5, color: c.sub, fontFamily: FONT, marginTop: 1.5 }}>
          {durLabel} {when ? `• ${when}` : ''}
        </div>
      </div>
      {bonusLabel && (
        <div style={{ flexShrink: 0 }}>
          <span style={{
            fontSize: 9.5, fontWeight: 800, color: '#16a34a',
            background: 'rgba(22,163,74,0.1)', border: '1px solid rgba(22,163,74,0.2)',
            padding: '2px 7px', borderRadius: 99,
          }}>{bonusLabel}</span>
        </div>
      )}
    </div>
  );
}

function TierProgressCard({ earnerTier, c }) {
  const { tier, nextTier } = useTierInfo(earnerTier);
  const [qual, setQual] = useState(null);
  const [tierVisible, setTierVisible] = useState(false);
  const [season, setSeason] = useState(null);
  const [pendingConversion, setPendingConversion] = useState(null);
  const [walletPaiseFromDash, setWalletPaiseFromDash] = useState(null);
  const [converting, setConverting] = useState(false);
  const [convertMsg, setConvertMsg] = useState(null);
  // Temporarily disabled until the withdrawal modal sources are restored.
  // const [withdrawOpen, setWithdrawOpen] = useState(false);
  // const [withdrawHint, setWithdrawHint] = useState(null);
  const { refreshBalance } = useWallet();

  useEffect(() => {
    earnerAPI.getDashboard()
      .then(r => {
        if (r.data?.qualification) setQual(r.data.qualification);
        if (r.data?.tierVisible !== undefined) setTierVisible(r.data.tierVisible);
        if (r.data?.season) setSeason(r.data.season);
        if (r.data?.pendingConversion) setPendingConversion(r.data.pendingConversion);
        if (r.data?.walletPaise !== undefined) setWalletPaiseFromDash(r.data.walletPaise);
      })
      .catch(() => {});
  }, [earnerTier]);

  async function handleConvert() {
    setConverting(true);
    setConvertMsg(null);
    try {
      const r = await earnerAPI.convertMinutes();
      setConvertMsg({ ok: true, text: `₹${r.data.convertedInr?.toFixed(2)} added to wallet!` });
      setPendingConversion(prev => prev ? { ...prev, audioMinutes: 0, videoMinutes: 0, canConvert: false, conversionsRemaining: (prev.conversionsRemaining || 1) - 1 } : prev);
      refreshBalance();
    } catch (err) {
      setConvertMsg({ ok: false, text: err.response?.data?.error || 'Conversion failed.' });
    } finally {
      setConverting(false);
    }
  }

  const metrics = qual && nextTier ? [
    { key: 'mins', label: 'Qualification minutes', val: Math.round(Number(qual.totalMinutes) || 0), target: nextTier.threshold },
  ] : null;

  return (
    <div style={{
      borderRadius: 18, padding: '14px 18px', marginTop: 10,
      background: c.light ? 'linear-gradient(135deg, #f5f3ff, #ede9fe)' : 'linear-gradient(135deg, #1a1832, #120f24)',
      border: `1px solid ${c.light ? 'rgba(99,102,241,0.22)' : 'rgba(99,102,241,0.28)'}`,
      boxShadow: '0 0 0 1px rgba(99,102,241,0.14), 0 8px 32px rgba(99,102,241,0.12)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ fontSize: 18 }}>⭐</span>
          <span style={{ fontFamily: FONT_HDG, fontSize: 14, fontWeight: 700, color: c.text }}>
            {tierVisible ? 'Your Tier' : 'Earnings'}
          </span>
        </div>
        {tierVisible && (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 5,
            fontSize: 11, fontWeight: 800, padding: '3px 10px 3px 7px', borderRadius: 999,
            background: `${tier.color}1f`, border: `1px solid ${tier.color}44`,
            color: tier.color, fontFamily: FONT_HDG,
          }}>
            <TierStar color={tier.color} size={13} />{tier.label}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {[
          { label: 'Audio', rate: tier.audio },
          { label: 'Video', rate: tier.video },
        ].map(({ label, rate }) => (
          <div key={label} style={{
            flex: 1, padding: '8px 10px', borderRadius: 12,
            background: c.light ? 'rgba(99,102,241,0.07)' : 'rgba(99,102,241,0.12)',
            border: `1px solid ${c.light ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.2)'}`,
            textAlign: 'center',
          }}>
            <div style={{ fontSize: 10, color: c.sub, fontWeight: 600, marginBottom: 2 }}>{label}</div>
            <div style={{ fontSize: 14, fontWeight: 900, color: '#6366f1', fontFamily: FONT_HDG }}>{rate}<span style={{ fontSize: 9, fontWeight: 600, color: c.sub }}>/min</span></div>
          </div>
        ))}
      </div>

      {(() => {
        const pc = pendingConversion;
        const walletPaise = Math.max(0, walletPaiseFromDash ?? 0);
        const walletInr = (walletPaise / 100).toFixed(2);
        const hasMinutes = pc && (pc.audioMinutes > 0 || pc.videoMinutes > 0);
        const divider = `1px solid ${c.light ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.18)'}`;
        return (
          <div style={{ marginBottom: 12, borderRadius: 12, overflow: 'hidden', border: `1px solid ${c.light ? 'rgba(99,102,241,0.15)' : 'rgba(99,102,241,0.22)'}`, background: c.light ? 'rgba(99,102,241,0.04)' : 'rgba(99,102,241,0.08)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderBottom: divider }}>
              <span style={{ fontSize: 11, fontWeight: 700, color: '#6366f1', fontFamily: FONT }}>
                {season ? season.label : 'Season'} {season ? `${season.cycleDays}d` : ''}
              </span>
              <span style={{ fontSize: 10.5, fontWeight: 600, color: c.sub, fontFamily: FONT }}>
                {season ? (season.daysRemaining > 0 ? `${season.daysRemaining}d left` : 'Ends today') : ''}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderBottom: divider }}>
              <div>
                <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: c.sub, fontFamily: FONT }}>Wallet</div>
                <div style={{ fontSize: 17, fontWeight: 800, color: walletPaise > 0 ? '#16a34a' : c.sub, letterSpacing: '-0.02em', fontFamily: FONT_HDG }}>₹{walletInr}</div>
              </div>
              {/*
              <button onClick={() => {
                if (walletPaise < MIN_WITHDRAW_PAISE) { setWithdrawHint(`You need at least ₹${MIN_WITHDRAW_PAISE / 100} in your wallet to withdraw.`); return; }
                setWithdrawHint(null); setWithdrawOpen(true);
              }}
                style={{ padding: '7px 14px', borderRadius: 10, border: 'none', background: c.light ? '#059669' : '#059669', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>
                Withdraw
              </button>
              <WithdrawBlockedModal message={withdrawHint} onClose={() => setWithdrawHint(null)} />
              */}
              <span style={{ fontSize: 11, fontWeight: 600, color: c.sub, fontFamily: FONT }}>
                Withdrawals temporarily unavailable
              </span>
            </div>

            <div style={{ padding: '10px 12px' }}>
              <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: c.sub, fontFamily: FONT, marginBottom: 6 }}>Unconverted Minutes</div>
              {hasMinutes ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: c.text, fontFamily: FONT }}>
                      {pc.audioMinutes > 0 && `${Math.round(pc.audioMinutes)}m audio`}
                      {pc.audioMinutes > 0 && pc.videoMinutes > 0 && ' • '}
                      {pc.videoMinutes > 0 && `${Math.round(pc.videoMinutes)}m video`}
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#d4a24c', marginTop: 2, fontFamily: FONT }}>
                      ~₹{pc.estimatedInr?.toFixed(2)}
                      {pc.penaltyPct > 0 && <span style={{ fontSize: 9.5, fontWeight: 500, color: c.sub, marginLeft: 4 }}>{pc.penaltyPct}% fee</span>}
                    </div>
                    <div style={{ fontSize: 9.5, color: c.sub, fontFamily: FONT, marginTop: 1 }}>
                      {pc.conversionsRemaining > 0 ? `${pc.conversionsUsed}/${pc.maxConversions} conversions used` : 'Auto-converts at season end'}
                    </div>
                  </div>
                  {pc.canConvert && (
                    <button onClick={handleConvert} disabled={converting}
                      style={{ flexShrink: 0, padding: '7px 14px', borderRadius: 10, border: '1px solid rgba(212,162,76,0.4)', background: 'transparent', color: '#d4a24c', fontSize: 12, fontWeight: 700, cursor: converting ? 'not-allowed' : 'pointer', fontFamily: FONT, opacity: converting ? 0.6 : 1 }}>
                      {converting ? '...' : 'Convert'}
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ fontSize: 11, color: c.sub, fontFamily: FONT }}>No minutes yet — take calls to earn</div>
              )}
              {convertMsg && (
                <div style={{ marginTop: 6, fontSize: 11, fontWeight: 600, color: convertMsg.ok ? '#16a34a' : '#dc2626', fontFamily: FONT }}>
                  {convertMsg.text}
                </div>
              )}
            </div>
          </div>
        );
      })()}
      {/*
      {withdrawOpen && <WithdrawalModal onClose={() => { setWithdrawOpen(false); refreshBalance(); }} />}
      */}

      {tierVisible && nextTier ? (
        <>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: c.sub, marginBottom: 8, fontFamily: FONT }}>
            Progress to <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, verticalAlign: 'middle', color: nextTier.color, fontWeight: 800 }}>
            <TierStar color={nextTier.color} size={11} />{nextTier.label}</span>
          </div>
          {metrics ? metrics.map(({ key, label, val, target }) => {
            const pct = target ? Math.min(100, Math.round((val / target) * 100)) : 0;
            const met = pct >= 100;
            return (
              <div key={key} style={{ marginBottom: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, fontWeight: 700, color: c.sub, marginBottom: 3, fontFamily: FONT }}>
                  <span>{label}</span>
                  <span style={{ color: met ? '#22c55e' : c.sub }}>{val} / {target}</span>
                </div>
                <div style={{ height: 4, borderRadius: 2, background: c.light ? 'rgba(99,102,241,0.12)' : 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${pct}%`, borderRadius: 2, background: 'linear-gradient(90deg, #6366f1, #8b5cf6)', transition: 'width 0.6s ease' }} />
                </div>
              </div>
            );
          }) : (
            <div style={{ height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontSize: 11, color: c.sub }}>Loading...</span>
            </div>
          )}
          <div style={{ fontSize: 10, color: c.sub, fontWeight: 600, fontFamily: FONT, marginTop: 2 }}>
            Reach {nextTier.threshold} minutes to unlock {nextTier.audio}/min audio & {nextTier.video}/min video
          </div>
        </>
      ) : (
        <div style={{
          padding: '8px 12px', borderRadius: 10, textAlign: 'center',
          background: 'linear-gradient(90deg, rgba(236,72,153,0.12), rgba(99,102,241,0.12))',
          border: '1px solid rgba(236,72,153,0.22)',
        }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: tier.color, fontFamily: FONT_HDG }}>
            <TierStar color={tier.color} size={13} />{tier.label} highest tier! Keep earning.
          </span>
        </div>
      )}
    </div>
  );
}

const DEMO_CALLS = [
  { callId: 'demo-1', callType: 'video', durationSeconds: 847, endedAt: new Date(Date.now() - 7200000).toISOString(), earningPaise: 42, _demo: true },
  { callId: 'demo-2', callType: 'audio', durationSeconds: 1234, endedAt: new Date(Date.now() - 19800000).toISOString(), earningPaise: 41, _demo: true },
  { callId: 'demo-3', callType: 'audio', durationSeconds: 380, endedAt: new Date(Date.now() - 93600000).toISOString(), earningPaise: 12, _demo: true },
];

export default function EarnerDashboard({ c, mode, isAvailable, onToggle, onlineCount, animPrefix, calls: callsProp = [], toggleLoading = false, signalLevel = 3, signalMs = null }) {
  const isAudio = mode === 'audio';
  const { earnerTier } = useWallet();
  const { boost } = useDemandBoost();
  const isDesktop = useWindowWidth() >= 600;

  const accentDk = '#6366f1';
  const gradFrom = isAudio ? '#6366f1' : '#8b5cf6';
  const gradTo = isAudio ? '#818cf8' : '#a78bfa';
  const glow = 'rgba(99,102,241,0.35)';

  const displayCalls = useMemo(() => (callsProp.length > 0 ? callsProp : DEMO_CALLS).slice(0, 5), [callsProp]);

  return (
    <div style={{ marginBottom: 10, fontFamily: FONT }}>
      <div style={{
        background: c.light ? 'linear-gradient(135deg, #ffffff, #f5f5f5)' : 'linear-gradient(135deg, #1e1d1e, #141314)',
        borderRadius: 18, overflow: 'hidden',
        border: `1px solid ${gradFrom}33`,
        boxShadow: `0 0 0 1px ${gradFrom}22, 0 8px 32px ${glow}`,
        marginBottom: 10,
      }}>
        <div style={{ height: 3, background: `linear-gradient(90deg, ${gradFrom}, ${gradTo})`, borderRadius: '18px 18px 0 0' }} />
        <div style={{ padding: '14px 16px 16px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 9 }}>
                <span style={{
                  width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
                  background: isAvailable ? '#22c55e' : c.muted,
                  boxShadow: isAvailable ? '0 0 6px rgba(34,197,94,0.6)' : 'none',
                }} />
                <span style={{
                  fontSize: 11, fontWeight: 800, fontFamily: FONT,
                  color: isAvailable ? '#22c55e' : c.muted, letterSpacing: '0.04em',
                }}>
                  {isAvailable ? 'LIVE' : 'OFFLINE'}
                </span>
                {isAvailable && onlineCount > 0 && (
                  <span style={{ fontSize: 10.5, color: c.sub, fontFamily: FONT }}>
                    ({onlineCount} callers online)
                  </span>
                )}
                <div style={{ marginLeft: 'auto' }}>
                  <SignalBars level={signalLevel} ms={signalMs} darkMode={!c.light} />
                </div>
              </div>
              {isAvailable ? (
                <LiveWaveform color={accentDk} animPrefix={animPrefix} />
              ) : (
                <p style={{ fontSize: 12, color: c.sub, margin: 0, fontFamily: FONT, lineHeight: 1.4 }}>
                  Go live to start receiving {isAudio ? 'voice' : 'video'} calls.
                </p>
              )}
            </div>
            <button
              onClick={toggleLoading ? undefined : onToggle}
              disabled={toggleLoading}
              aria-label={isAvailable ? 'Go offline' : `Go live on ${mode} calls`}
              style={{
                padding: isDesktop ? '12px 20px' : '10px 16px',
                borderRadius: isDesktop ? 14 : 12,
                cursor: 'pointer',
                background: isAvailable ? (c.light ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.12)') : `linear-gradient(135deg, ${gradFrom}, ${gradTo})`,
                color: isAvailable ? '#ef4444' : '#fff',
                fontSize: isDesktop ? 13 : 12,
                fontWeight: 800, fontFamily: FONT_HDG,
                boxShadow: isAvailable ? 'none' : `0 4px 16px ${glow}`,
                flexShrink: 0,
                transition: 'all 0.22s ease',
                border: isAvailable ? '1px solid rgba(239,68,68,0.2)' : 'none',
                marginTop: 2,
                minWidth: isDesktop ? 110 : 'auto',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
              }}
            >
              <span>{toggleLoading ? '...' : (isAvailable ? 'Take a break' : 'Go Live')}</span>
            </button>
          </div>
        </div>
      </div>

      {displayCalls.length > 0 && (
        <div style={{
          borderRadius: 18, overflow: 'hidden', marginTop: 10,
          background: c.light ? '#ffffff' : 'linear-gradient(135deg, #1e1d1e, #141314)',
          border: `1px solid ${c.border}`,
          boxShadow: c.light ? '0 1px 8px rgba(0,0,0,0.05)' : 'none',
        }}>
          <div style={{ padding: '12px 14px 10px', borderBottom: `1px solid ${c.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontFamily: FONT_HDG, fontSize: 13, fontWeight: 700, color: c.text }}>Recent Calls</span>
            {displayCalls[0]?._demo && (
              <span style={{ fontSize: 9, fontWeight: 700, color: c.muted, letterSpacing: '0.05em' }}>DEMO DATA</span>
            )}
          </div>
          {displayCalls.map(call => <CallRow key={call.callId} call={call} c={c} />)}
        </div>
      )}
      <TierProgressCard earnerTier={earnerTier} c={c} />
    </div>
  );
}
