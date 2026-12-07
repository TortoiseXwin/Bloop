import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useCoins } from '../../context/CoinsContext';
import { useWallet } from '../../context/WalletContext';
import { referralAPI, walletAPI, earnerAPI, coinsAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';
// Temporarily disabled until the withdrawal and verification modal sources are restored.
// import WithdrawalModal from './WithdrawalModal';
// import GenderVerifyModal from './GenderVerifyModal';
import styles from './CoinsShop.module.css';
import s from './EarnerWallet.module.css';
import { Users, Copy, Share2, Check, ArrowDownToLine, Receipt, Wallet, TrendingUp, ChevronRight, IndianRupee, Percent, UserPlus } from 'lucide-react';
import usePublicConfig from '../../hooks/usePublicConfig';
import CoinIcon from '../shared/CoinIcon';
import { TierStar } from '../shared/TierStar';
import useTierCatalog from '../../hooks/useTierCatalog';
import NotificationBellButton from '../shared/NotificationBellButton';
import { ModeIcon } from '../earner/modeConfig';
import { useEarnerAvailability } from '../earner/useEarnerAvailability';
import { EARNER_RATE_LABELS_FLAT } from '../../config/callConfig';
import { DAILY_CLAIM_EVENT, isTodayClaimed, markTodayClaimed } from '../../utils/dailyReward';

function fmtINR(v) {
  return `₹${Math.round(v || 0).toLocaleString('en-IN')}`;
}

// const MIN_WITHDRAW_INR = 50;

function EarnerWallet({ user }) {
  const { balance: balancePaise, earnerTier, refreshBalance: refreshWallet } = useWallet();
  const { nameOf: tierName, colorOf: tierColor } = useTierCatalog();
  const { darkMode: dm } = useTheme();
  const navigate = useNavigate();

  // Temporarily disabled until the withdrawal modal source is restored.
  // const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [summary, setSummary] = useState(null);
  const [network, setNetwork] = useState(null);
  const [dashboard, setDashboard] = useState(null);

  const av = useEarnerAvailability({ enabled: !user?.is_guest });

  const isGuest = !!user?.is_guest;
  const inrValue = Math.floor(balancePaise / 100);
  // const canWithdraw = balancePaise >= MIN_WITHDRAW_INR * 100;

  useEffect(() => {
    if (isGuest) return;
    refreshWallet();
    Promise.allSettled([
      walletAPI.getSummary(),
      referralAPI.getNetworkEarnings(),
      earnerAPI.getDashboard(),
    ]).then(([summaryRes, netRes, dashRes]) => {
      if (summaryRes.status === 'fulfilled') setSummary(summaryRes.value.data);
      if (netRes.status === 'fulfilled') setNetwork(netRes.value.data);
      if (dashRes.status === 'fulfilled') setDashboard(dashRes.value.data);
    });
  }, [isGuest]);

  const reveal = {
    initial: { opacity: 0, y: 14 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: '-32px' },
    transition: { duration: 0.26, ease: [0.25, 0.1, 0.25, 1] },
  };

  // Home-page style card factory
  const promoCard = (bg, borderColor) => ({
    display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
    padding: '14px 12px', borderRadius: 18, minHeight: 130,
    border: `1px solid ${borderColor}`, background: bg,
    cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
    position: 'relative', overflow: 'hidden',
    WebkitTapHighlightColor: 'transparent',
  });
  const iconBox = (gradient, shadow) => ({
    width: 36, height: 36, borderRadius: 10, background: gradient,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    marginBottom: 10, flexShrink: 0, boxShadow: shadow,
  });

  /* — Guest gate — */
  if (isGuest) {
    return (
      <div className={s.page}>
        <header className={s.header} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h1 className={s.headerTitle}>Earnings</h1>
          <NotificationBellButton />
        </header>
        <div className={s.guestWrap}>
          <div className={s.guestIco}>
            <Wallet size={28} aria-hidden="true" />
          </div>
          <h2 className={s.guestTitle}>Sign up to earn</h2>
          <p className={s.guestSub}>
            Guest accounts can join calls but can't earn.<br />Create a free account to start.
          </p>
          <button className={s.guestBtn} onClick={() => navigate('/')}>
            Create Free Account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={s.page}>
      {/* — Hero: Earnings balance + breakdown — */}
      <motion.section className={s.hero} {...reveal}>
        <div className={s.heroBalance}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <div className={s.heroLabel} style={{ margin: 0 }}>Earnings</div>
            {dashboard?.tierVisible && earnerTier && <span className={s.heroTierBadge} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <TierStar color={tierColor(earnerTier)} size={12} />{tierName(earnerTier)}</span>}
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <span className={s.heroCurrency}>
                <span className={s.heroCurrencySymbol}>₹</span>
                <span className={s.heroNum}>{inrValue.toLocaleString('en-IN')}</span>
              </span>
            </div>
            {/*
            <button
              onClick={() => setWithdrawOpen(true)}
              title={canWithdraw ? undefined : `Minimum ₹${MIN_WITHDRAW_INR} to withdraw - you can still complete KYC`}
              style={{
                padding: '9px 16px', borderRadius: 12,
                border: canWithdraw ? 'none' : '1px solid rgba(13,148,136,0.22)',
                background: canWithdraw ? '#0d9488' : 'rgba(13,148,136,0.08)',
                color: canWithdraw ? '#ffffff' : 'rgba(13,148,136,0.5)',
                fontSize: 12, fontWeight: 800, cursor: canWithdraw ? 'pointer' : 'default',
                flexShrink: 0, opacity: canWithdraw ? 1 : 0.6,
                boxShadow: canWithdraw ? '0 2px 14px rgba(13,148,136,0.28)' : 'none',
                fontFamily: 'inherit', transition: 'opacity 0.25s, background 0.25s',
              }}
            >
              Withdraw →
            </button>
            */}
            <button
              type="button"
              disabled
              title="Withdrawals are temporarily unavailable"
              style={{
                padding: '9px 16px', borderRadius: 12,
                border: '1px solid rgba(13,148,136,0.22)',
                background: 'rgba(13,148,136,0.08)',
                color: 'rgba(13,148,136,0.5)',
                fontSize: 12, fontWeight: 800,
                cursor: 'not-allowed',
                flexShrink: 0,
                opacity: 0.6,
                boxShadow: 'none',
                fontFamily: 'inherit',
                transition: 'opacity 0.25s, background 0.25s',
              }}
            >
              Withdrawals paused
            </button>
          </div>
        </div>

        {/* — Earnings breakdown: 4-source grid — */}
        {(() => {
          const callsPaise = summary
            ? (summary.allTime.audio_paise + summary.allTime.video_paise + summary.allTime.messages_paise)
            : null;
          const bonusPaise = summary ? summary.allTime.gifts_paise : null;
          const referralINR = network ? network.totalCommissionEarnedINR : null;

          const tile = (label, paise, inrOverride, color) => (
            <div key={label} style={{
              display: 'flex', flexDirection: 'column', gap: 3,
              padding: '9px 10px', borderRadius: 10,
              background: 'rgba(13,148,136,0.06)',
              border: '1px solid rgba(13,148,136,0.12)',
            }}>
              <span style={{ fontSize: 9, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '.07em' }}>
                {label}
              </span>
              <span style={{ fontSize: 14, fontWeight: 900, color, letterSpacing: '-0.03em', lineHeight: 1 }}>
                {paise !== null ? fmtINR(paise / 100) : (inrOverride !== null ? fmtINR(inrOverride) : '–')}
              </span>
            </div>
          );

          return (
            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8,
              marginTop: 14, paddingTop: 14,
              borderTop: '1px solid rgba(13,148,136,0.12)',
            }}>
              {tile('Calls', callsPaise, null, '#0d9488')}
              {tile('Gifts', bonusPaise, null, '#f59e0b')}
              {tile('Referrals', null, referralINR, '#06b6d4')}
            </div>
          );
        })()}
      </motion.section>

      {/* — Your Rates — */}
      <motion.div {...reveal} style={{ margin: '12px 14px 0' }}>
        <div style={{
          borderRadius: 18, padding: '16px 16px 14px',
          background: 'var(--ew-card)',
          border: '1px solid var(--ew-border)',
          boxShadow: 'var(--ew-shadow)',
        }}>
          {/* Card header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <div style={{
              width: 36, height: 36, borderRadius: 10,
              background: 'rgba(245,158,11,0.10)',
              border: '1px solid rgba(217,119,6,0.22)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Percent size={16} color="#d97706" aria-hidden="true" />
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ew-head)', fontFamily: 'var(--font-heading)', lineHeight: 1.2 }}>
                Your Rates
              </div>
              <div style={{ fontSize: 11, color: 'var(--ew-sub)', fontWeight: 500, marginTop: 1 }}>
                {dashboard?.tierVisible
                  ? `${tierName(earnerTier) || 'Earner'} · Per minute`
                  : 'Per minute'}
              </div>
            </div>
          </div>

          {/* Call rate rows */}
          {(() => {
            const modeColors = {
              audio: { bg: 'rgba(59,130,246,0.09)',  border: 'rgba(59,130,246,0.18)',  icon: '#3b82f6', rate: '#2563eb' },
              video: { bg: 'rgba(139,92,246,0.09)',  border: 'rgba(139,92,246,0.18)',  icon: '#8b5cf6', rate: '#7c3aed' },
              chat:  { bg: 'rgba(13,148,136,0.08)',  border: 'rgba(13,148,136,0.16)',  icon: '#0d9488', rate: '#0d9488' },
            };
            const rows = [
              {
                key: 'audio', label: 'Audio',
                rateLabel: dashboard?.rates?.audio?.display || EARNER_RATE_LABELS_FLAT.audio,
              },
              {
                key: 'video', label: 'Video',
                rateLabel: dashboard?.rates?.video?.display || EARNER_RATE_LABELS_FLAT.video,
              },
              {
                key: 'chat', label: 'Chat',
                rateLabel: EARNER_RATE_LABELS_FLAT.chat,
              },
            ];
            return rows.map(({ key, label, rateLabel }, i) => {
              const mc = modeColors[key] || modeColors.chat;
              return (
                <div key={key} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                  padding: '9px 0',
                  borderTop: i > 0 ? '1px solid var(--ew-border)' : 'none',
                }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13, fontWeight: 600, color: 'var(--ew-text)' }}>
                    <span style={{
                      width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                      background: mc.bg, border: `1px solid ${mc.border}`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: mc.icon,
                    }}>
                      <ModeIcon mode={key} size={15} />
                    </span>
                    {label}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 800, color: mc.rate, whiteSpace: 'nowrap' }}>
                    {rateLabel}
                  </span>
                </div>
              );
            });
          })()}

          {/* Referral rate row */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
            padding: '9px 0', borderTop: '1px solid var(--ew-border)',
          }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 9, fontSize: 13, fontWeight: 600, color: 'var(--ew-text)' }}>
              <span style={{
                width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                background: 'rgba(6,182,212,0.08)', border: '1px solid rgba(6,182,212,0.16)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#06b6d4',
              }}>
                <Users size={15} />
              </span>
              Referrals
            </span>
            <span style={{ fontSize: 13, fontWeight: 800, color: '#06b6d4', whiteSpace: 'nowrap' }}>
              {network?.currentTier?.rate != null ? `${network.currentTier.rate}% commission` : 'up to 10%'}
            </span>
          </div>
        </div>
      </motion.div>

      {/* — Quick actions — */}
      <motion.div
        {...reveal}
        style={{ margin: '10px 14px 0', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}
      >
        {/* Weekly Report */}
        <button
          onClick={() => navigate('/earner-earnings')}
          style={{
            display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
            padding: '14px 12px', borderRadius: 18, minHeight: 130,
            border: '1px solid rgba(15,23,42,0.08)',
            background: 'var(--ew-card)',
            cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
            position: 'relative', overflow: 'hidden',
            WebkitTapHighlightColor: 'transparent',
            boxShadow: 'var(--ew-shadow)',
          }}
          aria-label="Weekly Report"
        >
          <div style={{
            width: 36, height: 36, borderRadius: 10,
            background: 'rgba(245,158,11,0.10)',
            border: '1px solid rgba(217,119,6,0.20)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: 10, flexShrink: 0,
          }}>
            <TrendingUp size={18} color="#d97706" aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--ew-head)', fontFamily: 'var(--font-heading)', marginBottom: 4 }}>
              Weekly Report
            </div>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#d97706' }}>View →</div>
          </div>
        </button>

        {/* Transactions */}
        <button
          onClick={() => navigate('/transactions')}
          style={{
            display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
            padding: '14px 12px', borderRadius: 18, minHeight: 130,
            border: '1px solid rgba(15,23,42,0.08)',
            background: 'var(--ew-card)',
            cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
            position: 'relative', overflow: 'hidden',
            WebkitTapHighlightColor: 'transparent',
            boxShadow: 'var(--ew-shadow)',
          }}
          aria-label="Transactions"
        >
          <div style={{
            width: 36, height: 36, borderRadius: 10,
            background: 'rgba(139,92,246,0.09)',
            border: '1px solid rgba(139,92,246,0.18)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: 10, flexShrink: 0,
          }}>
            <Receipt size={18} color="#8b5cf6" aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--ew-head)', fontFamily: 'var(--font-heading)', marginBottom: 4 }}>
              Transactions
            </div>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#8b5cf6' }}>View →</div>
          </div>
        </button>

        {/* Refer & Earn */}
        <button
          onClick={() => navigate('/referrals')}
          style={{
            display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
            padding: '14px 12px', borderRadius: 18, minHeight: 130,
            border: '1px solid rgba(15,23,42,0.08)',
            background: 'var(--ew-card)',
            cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
            position: 'relative', overflow: 'hidden',
            WebkitTapHighlightColor: 'transparent',
            boxShadow: 'var(--ew-shadow)',
          }}
          aria-label="Refer & Earn"
        >
          <div style={{
            width: 36, height: 36, borderRadius: 10,
            background: 'rgba(249,115,22,0.08)',
            border: '1px solid rgba(249,115,22,0.18)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: 10, flexShrink: 0,
          }}>
            <Users size={18} color="#f97316" aria-hidden="true" />
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--ew-head)', fontFamily: 'var(--font-heading)', marginBottom: 4 }}>
              Refer &amp; Earn
            </div>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#f97316' }}>Earn more →</div>
          </div>
        </button>
      </motion.div>

      {/* — Modals — */}
      {/*
      {withdrawOpen && <WithdrawalModal onClose={() => setWithdrawOpen(false)} />}
      */}
      {/*
      {av.verifyOpen && (
        <GenderVerifyModal
          userEmail={user?.email}
          onVerified={av.markVerified}
          onClose={av.closeVerify}
        />
      )}
      */}
    </div>
  );
}

function DailyRewardCard({ darkMode: dm }) {
  const { applyBalance, refreshBalance } = useCoins();
  const [claimed, setClaimed] = useState(isTodayClaimed());
  const [loading, setLoading] = useState(false);
  const [earned, setEarned] = useState(null);
  const [claimErr, setClaimErr] = useState(null);

  useEffect(() => {
    if (isTodayClaimed()) return;
    let cancelled = false;
    const check = async () => {
      try {
        const res = await coinsAPI.getDailyStatus();
        if (!cancelled && res.data?.claimed) { markTodayClaimed(); setClaimed(true); }
      } catch {
        // Status endpoint unavailable - skip silent auto-claim, let user tap
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    check();
    const handler = () => { markTodayClaimed(); setClaimed(true); };
    window.addEventListener(DAILY_CLAIM_EVENT, handler);
    return () => { cancelled = true; window.removeEventListener(DAILY_CLAIM_EVENT, handler); };
  }, []);

  const handleClaim = async () => {
    if (loading || claimed) return;
    setClaimErr(null);
    setLoading(true);
    try {
      const res = await coinsAPI.earnDaily();
      markTodayClaimed();
      if (res.data?.balance != null) applyBalance(res.data.balance); else refreshBalance?.();
      setEarned(res.data?.earned ?? null);
      setClaimed(true);
      window.dispatchEvent(new Event(DAILY_CLAIM_EVENT));
    } catch (err) {
      const data = err?.response?.data;
      if (data?.alreadyClaimed) {
        markTodayClaimed(); setClaimed(true); refreshBalance();
      } else if (data?.capReached) {
        markTodayClaimed();
        setClaimErr("You've hit today's free coin limit. Come back tomorrow.");
      } else if (data?.code === 'PHONE_VERIFICATION_REQUIRED' || data?.code === 'VERIFICATION_REQUIRED') {
        setClaimErr('Verify your phone number first to claim free coins.');
      } else {
        setClaimErr('Something went wrong. Try again in a moment.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ padding: '12px 16px 0' }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: dm ? '#e2e8f0' : '#1e293b', marginBottom: 8 }}>Daily Reward</div>
      {claimed ? (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 12,
          background: dm ? 'rgba(16,185,129,0.10)' : 'rgba(16,185,129,0.08)',
          border: `1px solid ${dm ? 'rgba(52,211,153,0.22)' : 'rgba(16,185,129,0.20)'}`,
        }}>
          <span style={{ fontSize: 13, color: dm ? '#34d399' : '#059669' }}>✓</span>
          <span style={{ fontSize: 12, fontWeight: 600, color: dm ? '#a7f3d0' : '#065f46', flex: 1 }}>
            {earned !== null ? `+${earned} coins added` : 'Claimed for today'}
          </span>
          <span style={{ fontSize: 11, color: dm ? 'rgba(253,230,138,0.55)' : 'rgba(146,64,14,0.60)' }}>Come back tomorrow</span>
        </div>
      ) : (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14,
          background: dm ? 'rgba(251,191,36,0.08)' : 'rgba(251,191,36,0.10)',
          border: `1px solid ${dm ? 'rgba(251,191,36,0.20)' : 'rgba(217,119,6,0.22)'}`,
        }}>
          {claimErr ? (
            <>
              {/* NOTE: emoji glyphs below were hard to read in the screenshot - verify */}
              <span style={{ fontSize: 20, flexShrink: 0 }}>{claimErr.startsWith('Verify') ? '📱' : claimErr.startsWith("You've hit") ? '⏳' : '⚠️'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: dm ? '#fca5a5' : '#991b1b', lineHeight: 1.35 }}>{claimErr}</div>
              </div>
              {!claimErr.startsWith('Verify') && !claimErr.startsWith("You've hit") && (
                <button
                  onClick={handleClaim}
                  disabled={loading}
                  style={{
                    flexShrink: 0, padding: '6px 13px', borderRadius: 50,
                    border: `1px solid ${dm ? 'rgba(252,165,165,0.35)' : 'rgba(185,28,28,0.25)'}`,
                    background: 'transparent',
                    color: dm ? '#fca5a5' : '#991b1b',
                    fontSize: 12, fontWeight: 700, fontFamily: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  Retry
                </button>
              )}
            </>
          ) : (
            <>
              <span style={{ fontSize: 22, flexShrink: 0 }}>🪙</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: dm ? '#fde68a' : '#78350f' }}>75 coins waiting</div>
                <div style={{ fontSize: 11, color: dm ? 'rgba(253,230,138,0.50)' : 'rgba(120,53,15,0.50)', marginTop: 2 }}>Tap to claim your daily reward</div>
              </div>
              <button
                onClick={handleClaim}
                disabled={loading}
                style={{
                  flexShrink: 0, padding: '7px 16px', borderRadius: 50, border: 'none',
                  cursor: loading ? 'default' : 'pointer',
                  background: 'linear-gradient(135deg,#fbbf24,#f59e0b,#b45309)',
                  color: '#fff', fontSize: 12, fontWeight: 700,
                  fontFamily: 'inherit',
                  opacity: loading ? 0.65 : 1,
                }}
              >
                {loading ? 'Claiming…' : 'Claim'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function CoinsShop() {
  const { balance, promoBalance } = useCoins();
  const { darkMode } = useTheme();
  const navigate = useNavigate();
  const { config: pubConfig } = usePublicConfig();
  const promoCoins = pubConfig?.referee_reward?.PROMO_COINS ?? 50;

  const currentUser = useMemo(() => {
    try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; }
  }, []);
  const isEarner = useMemo(() => {
    const g = (currentUser?.gender || '').toLowerCase();
    return g === 'female' || g === 'woman';
  }, [currentUser]);

  const [referral, setReferral] = useState(null);
  const [network, setNetwork] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isEarner) return;
    referralAPI.getMyCode().then(res => setReferral(res.data)).catch(() => {});
    referralAPI.getNetworkEarnings().then(res => setNetwork(res.data)).catch(() => {});
  }, [isEarner]);

  if (isEarner) return <EarnerWallet user={currentUser} />;

  const dm = darkMode;
  const text = dm ? '#f1f5f9' : '#0f172a';
  const sub = dm ? 'rgba(255,255,255,0.45)' : '#64748b';
  const card = dm ? 'rgba(255,255,255,0.04)' : '#fff';
  const border = dm ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)';

  return (
    <div className={styles.page}>
      {/* Header */}
      <div className={styles.pageHeader} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 className={styles.pageTitle}>Wallet</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={() => navigate('/transactions')}
            style={{
              height: 32, borderRadius: 9, padding: '0 12px',
              border: `1px solid ${border}`,
              background: card, color: sub,
              fontSize: 12, fontWeight: 600, cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: 5,
            }}
            aria-label="Transaction history"
          >
            <Wallet size={13} aria-hidden="true" />
            History
          </button>
          <NotificationBellButton />
        </div>
      </div>

  {/* Balance hero */}
  <div style={{
    margin: '12px 16px 0', borderRadius: 16, padding: '16px 18px',
    background: card, border: `1px solid ${border}`,
    boxShadow: dm ? 'none' : '0 1px 6px rgba(0,0,0,0.05)',
    display: 'flex', alignItems: 'center', gap: 12,
  }}>
    <div style={{
      width: 46, height: 46, borderRadius: 13, flexShrink: 0,
      background: dm ? 'rgba(245,158,11,0.15)' : 'rgba(245,158,11,0.10)',
      border: `1px solid ${dm ? 'rgba(245, 158, 11, 0.30)' : 'rgba(217,119,6,0.20)'}`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} aria-hidden="true">
      <CoinIcon size={24} />
    </div>

    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 10, fontWeight: 600, color: sub, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>
        Available balance
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 5 }}>
        <span style={{ fontSize: 28, fontWeight: 900, color: text, letterSpacing: '-1px', lineHeight: 1 }}>
          {balance.toLocaleString()}
        </span>
        <span style={{ fontSize: 13, fontWeight: 600, color: sub }}>coins</span>
      </div>
    </div>

    <button
      onClick={() => navigate('/buy-coins')}
      style={{
        padding: '10px 16px', borderRadius: 10,
        border: '1.5px solid #1e3a5f',
        background: dm ? '#1e3a5f' : '#1e3a5f',
        color: '#ffffff',
        fontSize: 13, fontWeight: 700, cursor: 'pointer',
        display: 'flex', alignItems: 'center', gap: 6,
        fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0,
        boxShadow: 'none',
      }}
      aria-label="Buy coins"
    >
      <Wallet size={14} aria-hidden="true" />
      Buy Coins
    </button>
  </div>

  {promoBalance > 0 && (
    <div style={{
      margin: '8px 16px 0', borderRadius: 12, padding: '11px 16px',
      background: dm ? 'rgba(249,115,22,0.10)' : 'rgba(249,115,22,0.07)',
      border: `1px solid ${dm ? 'rgba(249,115,22,0.25)' : 'rgba(234,88,12,0.18)'}`,
      display: 'flex', alignItems: 'center', gap: 10,
    }}>
      <span style={{ fontSize: 18, lineHeight: 1, flexShrink: 0 }}>🎁</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 9.5, fontWeight: 700, color: dm ? '#fdba74' : '#c2410c', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>
          Promotional coins
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
          <span style={{ fontSize: 18, fontWeight: 900, color: dm ? '#fb923c' : '#ea580c', letterSpacing: '-0.5px', lineHeight: 1 }}>
            {promoBalance.toLocaleString()}
          </span>
          <span style={{ fontSize: 11, fontWeight: 600, color: dm ? '#fdba74' : '#c2410c' }}>coins</span>
        </div>
      </div>
      <span style={{ fontSize: 10, color: dm ? '#fdba74' : '#c2410c', fontWeight: 600, textAlign: 'right', flexShrink: 0 }}>
        Spent first<br />on calls
      </span>
    </div>
  )}

  {/* Daily Reward real accounts only */}
  {currentUser?.account_type !== 'guest' && <DailyRewardCard darkMode={darkMode} />}

  <div className={styles.content}>
    {/* Refer & Earn commission model */}
    {referral && (() => {
      const accent = '#10b981';
      const accentDark = '#059669';
      const tier = network?.currentTier;
      const rate = tier?.rate ?? 3;
      const tierName = tier?.name ?? 'Starter';
      const commBalance = network?.commissionBalanceINR ?? 0;
      const totalEarned = network?.totalCommissionEarnedINR ?? 0;
      const refCount = network?.totalReferredCount ?? 0;

      const handleCopyReferral = () => {
        navigator.clipboard?.writeText(referral.code).catch(() => {});
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      };

      const handleShareReferral = () => {
        navigator
          .share({
            title: 'Join Bloop!',
            text: `Join me on Bloop! Use my invite code ${referral.code} - you'll get ${promoCoins} coins on signup!`,
          })
          .catch(() => {});
      };

      const stats = [
        { label: 'Referrals', value: String(refCount), Icon: UserPlus, color: '#10b981' },
        { label: 'Total Earned', value: fmtINR(totalEarned), Icon: IndianRupee, color: '#f59e0b' },
        { label: 'Rate', value: `${rate}%`, Icon: Percent, color: '#06b6d4' },
      ];

      return (
        <>
          <h2 className={styles.sectionTitle}>Refer &amp; Earn</h2>
          <div
            style={{
              borderRadius: 16,
              padding: 16,
              background: card,
              border: `1px solid ${border}`,
              boxShadow: dm ? 'none' : '0 8px 24px rgba(15,23,42,0.05)',
              marginBottom: 8,
            }}
          >
            {/* Tagline */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 11, marginBottom: 14 }}>
              <div
                style={{
                  width: 38, height: 38, borderRadius: 12, flexShrink: 0,
                  background: dm ? 'rgba(16,185,129,0.14)' : 'rgba(16,185,129,0.08)',
                  border: '1px solid rgba(16,185,129,0.20)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', color: accent,
                }}
              >
                <TrendingUp size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 800, color: text, letterSpacing: '-0.02em' }}>
                  Track your referral earnings
                </div>
                <div style={{ fontSize: 11, color: sub, marginTop: 2, lineHeight: 1.4 }}>
                  Referral earnings depend on <span style={{ fontWeight: 700, color: '#22c55e' }}>eligible activity</span> and the applicable program rules.
                </div>
              </div>
            </div>

            {/* Tier + commission balance */}
            <div
              style={{
                display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10,
                padding: '13px 14px', borderRadius: 13,
                background: dm ? 'rgba(16,185,129,0.08)' : 'rgba(16,185,129,0.05)',
                border: '1px solid rgba(16,185,129,0.18)', marginBottom: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 9.5, fontWeight: 800, color: accent, textTransform: 'uppercase', letterSpacing: '0.09em', marginBottom: 1 }}>
                  {tierName}
                </div>
                <div style={{ fontSize: 30, fontWeight: 900, color: accent, letterSpacing: '-0.04em', lineHeight: 1 }}>
                  {rate}%
                </div>
                <div style={{ fontSize: 10, color: sub, marginTop: 2 }}>commission rate</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: sub, marginBottom: 2 }}>
                  Available
                </div>
                <div style={{ fontSize: 20, fontWeight: 900, color: text, letterSpacing: '-0.03em', lineHeight: 1 }}>
                  {fmtINR(commBalance)}
                </div>
                {commBalance > 0 ? (
                  <button
                    onClick={() => navigate('/referrals')}
                    style={{
                      marginTop: 7, padding: '6px 11px', borderRadius: 8, border: 'none',
                      background: 'rgba(16,185,129,0.12)', color: accentDark,
                      fontSize: 11, fontWeight: 700, cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit',
                    }}
                  >
                    <ArrowDownToLine size={12} /> Withdraw
                  </button>
                ) : (
                  <div style={{ fontSize: 10, color: sub, marginTop: 5 }}>Refer to earn</div>
                )}
              </div>
            </div>

            {/* 3-stat row */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', marginBottom: 14 }}>
              {stats.map((st, i) => (
                <div key={st.label} style={{ textAlign: 'center', borderLeft: i > 0 ? `1px solid ${border}` : 'none', padding: '0 4px' }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 6 }}>
                    <div style={{
                      width: 30, height: 30, borderRadius: 9, flexShrink: 0,
                      background: `${st.color}15`, border: `1.5px solid ${st.color}28`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      <st.Icon size={13} color={st.color} strokeWidth={2} />
                    </div>
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 900, color: st.color, letterSpacing: '-0.03em', lineHeight: 1 }}>
                    {st.value}
                  </div>
                  <div style={{ fontSize: 8.5, fontWeight: 700, color: sub, textTransform: 'uppercase', letterSpacing: '0.06em', marginTop: 3 }}>
                    {st.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Referral code + copy */}
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '12px 12px 12px 14px', borderRadius: 12,
                background: dm ? 'rgba(16,185,129,0.08)' : 'rgba(16,185,129,0.05)',
                border: '1px solid rgba(16,185,129,0.18)', marginBottom: 10,
              }}
            >
              <span style={{ flex: 1, fontFamily: 'monospace', fontSize: 18, fontWeight: 900, color: accent, letterSpacing: '0.12em', lineHeight: 1 }}>
                {referral.code}
              </span>
              <button
                onClick={handleCopyReferral}
                style={{
                  width: 34, height: 34, borderRadius: 9, border: 'none',
                  background: copied ? 'rgba(245,158,11,0.12)' : 'rgba(16,185,129,0.12)',
                  color: copied ? '#d97706' : accentDark,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  cursor: 'pointer', flexShrink: 0,
                }}
                aria-label={copied ? 'Copied referral code' : 'Copy referral code'}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            </div>

            {/* Share + View details */}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={typeof navigator.share === 'function' ? handleShareReferral : handleCopyReferral}
                style={{
                  flex: 1, height: 40, borderRadius: 10, border: 'none',
                  background: dm ? 'rgba(16,185,129,0.10)' : 'rgba(16,185,129,0.07)',
                  border: `1.5px solid ${dm ? 'rgba(16,185,129,0.30)' : 'rgba(5,150,105,0.25)'}`,
                  color: dm ? '#34d399' : '#059669', fontSize: 13, fontWeight: 800,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                  cursor: 'pointer', fontFamily: 'inherit',
                  boxShadow: 'none',
                }}
              >
                {typeof navigator.share === 'function'
                  ? <><Share2 size={14} /> Share invite</>
                  : <><Copy size={14} /> Copy invite code</>}
              </button>
              <button
                onClick={() => navigate('/referrals')}
                style={{
                  height: 40, borderRadius: 10, padding: '0 14px',
                  border: `1px solid ${border}`, background: 'transparent',
                  color: text, fontSize: 12.5, fontWeight: 700,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3,
                  cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
                }}
                aria-label="View referral details"
              >
                Details <ChevronRight size={14} />
              </button>
            </div>

            <div style={{ marginTop: 10, fontSize: 11, color: sub, textAlign: 'center' }}>
              Check referral details for current rewards, eligibility, and payout conditions.
            </div>
          </div>
        </>
      );
    })()}
  </div>
</div>
);
}
