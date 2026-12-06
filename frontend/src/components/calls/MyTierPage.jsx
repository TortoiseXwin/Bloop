import React, { useState, useEffect } from 'react';
import { earnerAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';
import { isEarnerGender } from '../../utils/genderAccent';
import useTierCatalog from '../../hooks/useTierCatalog';
import { TierStar } from '../shared/TierStar';
import { MicIcon, VidIcon, MsgIcon, UsersIcon, RATE_COLORS } from '../shared/RateIcons';
import { SeasonDropdown, SeasonHistoryCard } from '../shared/SeasonDropdown';
import { useToast } from '../../context/ToastContext';

const GOLD = '#d4a24c';
const INDIGO = RATE_COLORS.audio;
const AMBER = RATE_COLORS.video;
const TEAL = RATE_COLORS.chat;
const ROSE = '#f43f5e';

function CoinsIcon({ size = 13, color = 'currentColor' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6" /><path d="M18.09 10.37A6 6 0 1 1 10.34 18" /><path d="M7 6h1v4" /><path d="M16.71 13.88.7.71-2.82 2.82" />
    </svg>
  );
}

export default function MyTierPage() {
  const { darkMode: dm } = useTheme();
  const user = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
  const isEarner = isEarnerGender(user.gender);

  const [dash, setDash] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isEarner) return;
    setLoading(true); setLoadFailed(false);
    earnerAPI.getDashboard()
      .then(r => setDash(r.data))
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, [isEarner, reloadKey]);

  const [tierOpen, setTierOpen] = useState(false);
  const [selectedHistory, setSelectedHistory] = useState(null);

  const { tiers, nameOf, colorOf } = useTierCatalog();
  const inr = paise => `₹${(paise / 100).toFixed(2)}`;
  const toast = useToast();

  // Promotion celebration: once per tier-up, compared with the tier this device last showed.
  useEffect(() => {
    if (!dash?.tier || !tiers.length) return;
    const key = `bloop_last_tier_${user.uuid || user.id || 'me'}`;
    let seen = null;
    try { seen = localStorage.getItem(key); } catch { /* storage unavailable */ }
    const rank = k => tiers.findIndex(t => t.key === k);
    if (seen && rank(dash.tier) > rank(seen) && rank(seen) >= 0) {
      toast.success(`You've reached ${nameOf(dash.tier)}! Your per-minute rate is now ${dash?.rates?.audio?.display || 'higher'}.`, { duration: 6000 });
    }
    try { localStorage.setItem(key, dash.tier); } catch { /* storage unavailable */ }
  }, [dash?.tier, tiers.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const c = dm
    ? { bg: '#0b0b0f', card: '#14141b', line: 'rgba(255,255,255,0.07)', ink: '#f5f5f7', sub: 'rgba(245,245,247,0.5)', track: 'rgba(255,255,255,0.08)' }
    : { bg: '#f7f6f3', card: '#ffffff', line: 'rgba(15,15,20,0.07)', ink: '#111114', sub: 'rgba(17,17,20,0.5)', track: 'rgba(15,15,20,0.07)' };

  const shell = { background: c.bg, minHeight: '100vh', color: c.ink };

  const label = { fontSize: 11, fontWeight: 600, letterSpacing: '0.14em', textTransform: 'uppercase', color: c.sub };

  if (!isEarner || (dash && !dash.tierVisible)) {
    return (
      <div style={{ ...shell, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <div style={{ fontSize: 14, color: c.sub, textAlign: 'center' }}>
          {!isEarner ? 'My Tier is available to earners only.' : 'Your tier status will appear here soon.'}
        </div>
      </div>
    );
  }

  const q = dash?.qualification;
  const p = dash?.progress;
  const r = dash?.retention;
  const curIdx = tiers.findIndex(t => t.key === dash?.tier);
  const cur = tiers[curIdx];
  const next = curIdx >= 0 ? tiers[curIdx + 1] : null;
  const total = q ? Number(q.totalMinutes) || 0 : 0;
  const target = next?.thresholdMinutes || q?.thresholdMinutes || 0;
  const left = next ? Math.max(0, Math.ceil(target - total)) : 0;
  const pct = target > 0 ? Math.min(100, (total / target) * 100) : 100;
  const days = r?.daysRemaining;
  const perDay = left > 0 && days ? Math.ceil(left / days) : null;

  // Same streams, icons and colors everywhere on the page. Chat is one rate for every tier, so tier comparison covers audio and video only.
  const streams = [
    { key: 'audio', label: 'Audio', Icon: MicIcon, color: INDIGO, field: 'audioPaise' },
    { key: 'video', label: 'Video', Icon: VidIcon, color: AMBER, field: 'videoPaise' },
    { key: 'chat', label: 'Chat', Icon: MsgIcon, color: TEAL, field: 'messagePaise' },
  ];
  const tierStreams = streams.filter(s => s.key !== 'chat');

  const curRates = { audioPaise: dash?.rates?.audio?.paise, videoPaise: dash?.rates?.video?.paise, messagePaise: dash?.rates?.message?.paise };
  const rateText = (v, field) => (v == null ? '—' : `${inr(v)}${field === 'messagePaise' ? '/msg' : '/min'}`);

  const promoNote = dash?.promotionMode === 'end_of_cycle'
    ? 'Reach the target any time this season — your promotion is applied when the season ends.'
    : 'Promotion is instant — the moment you reach the target, even mid-season, your new rates apply.';

  const fmtSeasonDate = iso => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');

  return (
    <div style={shell}>
      <div style={{ maxWidth: 520, margin: '0 auto', padding: '14px 20px 56px' }}>
        {loading ? (
          <div style={{ height: 320, marginTop: 28, borderRadius: 24, background: c.card, border: `1px solid ${c.line}` }} />
        ) : loadFailed && !dash ? (
          <div style={{ marginTop: 28, borderRadius: 24, padding: '40px 24px', textAlign: 'center', background: c.card, border: `1px solid ${c.line}` }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>Couldn't load your tier</div>
            <div style={{ marginTop: 6, fontSize: 12.5, color: c.sub }}>Check your connection and try again.</div>
            <button onClick={() => setReloadKey(k => k + 1)}
              style={{ marginTop: 18, padding: '10px 22px', borderRadius: 999, border: `1px solid ${GOLD}66`, background: 'transparent', color: GOLD, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
              Try again
            </button>
          </div>
        ) : (
          <>
            {/* Tier + Progress (merged) */}
            {(() => {
              const tierColor = colorOf(dash?.tier);
              return (
                <div style={{
                  marginTop: 20, borderRadius: 22, background: c.card, border: `1px solid ${c.line}`,
                  boxShadow: dm ? `0 0 0 1px ${tierColor}22, inset 0 1px 0 ${tierColor}18` : `0 8px 28px -12px ${tierColor}44`,
                  position: 'relative', overflow: 'hidden'
                }}>
                  <div style={{
                    position: 'absolute', top: 0, left: 0, right: 0, height: 3,
                    background: `linear-gradient(90deg, ${tierColor}88, ${tierColor}cc, ${tierColor}88)`, borderRadius: '22px 22px 0 0'
                  }} />

                  {/* tier name */}
                  <div style={{ padding: '24px 24px 0' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase', color: tierColor, opacity: 0.8 }}>Your Tier</div>
                    <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
                      <TierStar color={tierColor} size={28} />
                      <span style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.03em', color: tierColor }}>{nameOf(dash?.tier)}</span>
                    </div>
                  </div>

                  {/* current rates — one row, unit stated once below */}
                  <div style={{ padding: '14px 24px 0' }}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {streams.map(({ key, label, Icon, color, field }) => (
                        <div key={key} style={{
                          flex: 1, borderRadius: 10, padding: '7px 10px', background: `${color}${dm ? '14' : '0d'}`,
                          border: `1px solid ${color}33`
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 9, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color }}>
                            <Icon size={10} color={color} />{label}
                          </div>
                          <div style={{ marginTop: 2, fontSize: 15, fontWeight: 800, letterSpacing: '-0.02em', color, fontVariantNumeric: 'tabular-nums' }}>{rateText(curRates[field], field)}</div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* progress bar — always visible */}
                  <div style={{ padding: '16px 24px', borderBottom: tierOpen && (cur && next) ? `1px solid ${c.line}` : 'none' }}>
                    {next ? (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: c.sub, marginBottom: 6, fontVariantNumeric: 'tabular-nums' }}>
                          <span>{Math.round(total)} mins done</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <TierStar color={next.color || colorOf(next.key)} size={10} />
                            <span style={{ color: next.color || colorOf(next.key), fontWeight: 600 }}>{next.displayName}</span>
                            <span>· {target} mins</span>
                          </div>
                        </div>
                        <div style={{ height: 6, borderRadius: 999, background: c.track, overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${pct}%`, borderRadius: 999, background: `linear-gradient(90deg, ${GOLD}99, ${GOLD})`, transition: 'width .6s ease' }} />
                        </div>
                        <div style={{ marginTop: 6, display: 'flex', alignItems: 'baseline', gap: 5, fontVariantNumeric: 'tabular-nums' }}>
                          <span style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.04em', color: c.ink }}>{left}</span>
                          <span style={{ fontSize: 13, color: c.sub }}>mins to go</span>
                          {perDay && <span style={{ marginLeft: 2, fontSize: 11, color: c.sub }}>· ~{perDay}/day for {days} day{days === 1 ? '' : 's'}</span>}
                        </div>
                        <div style={{ marginTop: 8, fontSize: 11, color: c.sub, lineHeight: 1.5 }}>{promoNote}</div>
                      </>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                        <span style={{ fontSize: 18 }}>★</span>
                        <span style={{ fontSize: 14, fontWeight: 700, color: c.ink }}>You're at the top tier</span>
                        <span style={{ fontSize: 12, color: c.sub }}>· highest rates</span>
                      </div>
                    )}
                  </div>

                  {/* what the next tier unlocks — per stream, no multipliers */}
                  {cur && next && (
                    <>
                      <button
                        onClick={() => setTierOpen(o => !o)}
                        aria-expanded={tierOpen}
                        style={{
                          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '11px 24px',
                          background: 'none', border: 'none', borderTop: `1px solid ${c.line}`, cursor: 'pointer', textAlign: 'left'
                        }}>
                        <span style={{
                          display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, letterSpacing: '0.1em',
                          textTransform: 'uppercase', color: next.color || colorOf(next.key)
                        }}>
                          <TierStar color={next.color || colorOf(next.key)} size={11} />What {next.displayName || nameOf(next.key)} unlocks
                        </span>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={GOLD} strokeWidth="2.2" strokeLinecap="round" aria-hidden
                          style={{ transform: tierOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', opacity: 0.7 }}>
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      </button>

                      {tierOpen && (
                        <div style={{ padding: '2px 24px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {streams.map(({ key, label, Icon, color, field }) => {
                            const from = cur[field];
                            const to = next[field];
                            const diff = (to ?? 0) - (from ?? 0);
                            return (
                              <div key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontVariantNumeric: 'tabular-nums' }}>
                                <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color }}><Icon size={11} color={color} />{label}</span>
                                <span style={{ fontSize: 13 }}>
                                  <span style={{ color: c.sub }}>{rateText(from, field)}</span>
                                  <span style={{ color: c.sub, margin: '0 6px' }}>→</span>
                                  <span style={{ fontWeight: 800, color }}>{rateText(to, field)}</span>
                                  {diff > 0 && <span style={{ marginLeft: 8, fontSize: 10.5, fontWeight: 700, color: '#10b981' }}>+{inr(diff)}</span>}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {/* all tiers — one table, icons in the header, driven by the admin-managed tier catalog */}
                  {tiers.length > 0 && (
                    <div style={{ padding: '14px 24px 18px', borderTop: `1px solid ${c.line}` }}>
                      <div style={{ ...label, marginBottom: 10 }}>All tiers</div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr', gap: 6, alignItems: 'center', padding: '0 12px 6px' }}>
                        <span />
                        {tierStreams.map(({ key, label: l, Icon, color }) => (
                          <span key={key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4, fontSize: 9, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color }}>
                            <Icon size={10} color={color} />{l}
                          </span>
                        ))}
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {tiers.map((t, i) => {
                          const tc = t.color || colorOf(t.key);
                          const isCur = i === curIdx;
                          return (
                            <div key={t.key} style={{
                              display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr', gap: 6, alignItems: 'center', padding: '9px 12px', borderRadius: 12,
                              background: isCur ? `${tc}14` : 'transparent', border: `1px solid ${isCur ? `${tc}66` : c.line}`, opacity: curIdx > 0 && i < curIdx ? 0.65 : 1
                            }}>
                              <span style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                                <TierStar color={tc} size={16} />
                                <span style={{ fontSize: 13, fontWeight: 700, color: tc, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.displayName || nameOf(t.key)}</span>
                                {isCur && <span style={{ fontSize: 8.5, fontWeight: 800, letterSpacing: '0.1em', textTransform: 'uppercase', padding: '1px 6px', borderRadius: 99, background: `${tc}26`, color: tc }}>You</span>}
                              </span>
                              {tierStreams.map(({ key, color, field }) => (
                                <span key={key} style={{ textAlign: 'right', fontSize: 12.5, fontWeight: 700, color, fontVariantNumeric: 'tabular-nums' }}>{rateText(t[field], field)}</span>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Earnings card — season + minutes earned + promo + convertible + wallet */}
            {(() => {
              const eq = dash?.qualification;
              // Paid call minutes — audio + video from the performance period (qualification counts)
              const paidAudio = eq ? Math.round(Number(eq.audioMinutes) || 0) : 0;
              const paidVideo = eq ? Math.round(Number(eq.videoMinutes) || 0) : 0;
              const paidTotal = paidAudio + paidVideo;
              // Promo minutes counted toward tier (capped)
              const promoEligible = eq ? Math.round(Number(eq.promoMinutesEligible) || 0) : 0;
              const promoGranted = eq ? Math.round(Number(eq.promoGranted || eq.promoMinutesGranted) || 0) : 0;
              const promoCapped = eq ? Number(eq.promoMinutesExcluded) > 0 : false;
              const season = dash?.season;
              return (
                <div style={{ marginTop: 16, borderRadius: 20, overflow: 'hidden', border: `1px solid ${c.line}`, background: c.card, boxShadow: dm ? 'none' : '0 8px 24px -12px rgba(17,17,20,0.14)' }}>
                  {/* season header */}
                  <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 20px',
                    borderBottom: `1px solid ${c.line}`, background: dm ? 'rgba(212,162,76,0.05)' : 'rgba(212,162,76,0.04)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <SeasonDropdown
                        currentSeason={season}
                        history={dash?.history || []}
                        selected={selectedHistory}
                        onSelect={setSelectedHistory}
                        darkMode={dm}
                      />
                      {!selectedHistory && season && <span style={{ fontSize: 11, color: c.sub }}>· {fmtSeasonDate(season.startAt)} – {fmtSeasonDate(season.endAt)}</span>}
                    </div>
                    {!selectedHistory && (
                      <span style={{ fontSize: 11, fontWeight: 600, color: c.sub }}>
                        {season
                          ? (season.daysRemaining > 0 ? `${season.daysRemaining} day${season.daysRemaining === 1 ? '' : 's'} left` : 'Ends today')
                          : '—'}
                      </span>
                    )}
                  </div>

                  {selectedHistory ? (
                    <div style={{ padding: '16px 20px' }}>
                      <SeasonHistoryCard season={selectedHistory} nameOf={nameOf} colorOf={colorOf} darkMode={dm} />
                    </div>
                  ) : (
                    <>
                      {/* paid + promo minutes — two stat tiles side by side */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: `1px solid ${c.line}` }}>
                        <div style={{ padding: '16px 20px', borderRight: `1px solid ${c.line}` }}>
                          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: INDIGO }}>Paid minutes</div>
                          <div style={{ marginTop: 6, fontSize: 30, fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', color: paidTotal > 0 ? c.ink : c.sub, lineHeight: 1 }}>
                            {paidTotal}
                          </div>
                          {paidTotal > 0 ? (
                            <div style={{ marginTop: 5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                              {paidAudio > 0 && <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: INDIGO }}><MicIcon size={10} color={INDIGO} />{paidAudio} audio</span>}
                              {paidVideo > 0 && <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#f59e0b' }}><VidIcon size={10} color="#f59e0b" />{paidVideo} video</span>}
                            </div>
                          ) : (
                            <div style={{ marginTop: 5, fontSize: 11, color: c.sub }}>Take calls to earn</div>
                          )}
                        </div>

                        <div style={{ padding: '16px 20px' }}>
                          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: GOLD }}>Promo minutes</div>
                          <div style={{ marginTop: 6, fontSize: 30, fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', color: promoEligible > 0 ? GOLD : c.sub, lineHeight: 1 }}>
                            {promoEligible}
                          </div>
                          <div style={{ marginTop: 5, fontSize: 11, color: c.sub, lineHeight: 1.4 }}>
                            {promoCapped
                              ? <span style={{ color: '#f59e0b' }}>Cap hit · {promoGranted} granted, {promoEligible} counted</span>
                              : promoEligible > 0
                                ? 'Count toward tier only'
                                : 'None this season'}
                          </div>
                        </div>
                      </div>

                      {/* chat + referral earnings this season */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: `1px solid ${c.line}` }}>
                        {[
                          { key: 'chat', label: 'Chat earnings', Icon: MsgIcon, color: TEAL, value: (dash?.seasonEarnings?.chatPaise || 0) / 100 },
                          { key: 'referral', label: 'Referral earnings', Icon: UsersIcon, color: RATE_COLORS.referral, value: dash?.seasonEarnings?.referralInr || 0 },
                        ].map(({ key, label: l, Icon, color, value }, i) => (
                          <div key={key} style={{ padding: '14px 20px', borderRight: i === 0 ? `1px solid ${c.line}` : 'none' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color }}>
                              <Icon size={11} color={color} />{l}
                            </div>
                            <div style={{ marginTop: 6, fontSize: 22, fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums', color: value > 0 ? c.ink : c.sub, lineHeight: 1 }}>
                              ₹{value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

            {dash?.demotionEnabled && r?.cooldownActive && (
              <div style={{
                marginTop: 14, borderRadius: 16, padding: '14px 18px', border: '1px solid rgba(212,162,76,0.35)',
                background: dm ? 'rgba(212,162,76,0.08)' : 'rgba(212,162,76,0.07)', fontSize: 12.5, color: c.ink
              }}>
                Below threshold · {r.missedPeriodCount} of {r.cooldownPeriods} periods missed. Review in {r.daysRemaining} day{r.daysRemaining === 1 ? '' : 's'}.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
