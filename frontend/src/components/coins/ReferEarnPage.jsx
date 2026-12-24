import React, { useState, useEffect, useRef, useCallback } from 'react';
import { referralAPI, coinsAPI } from '../../api';
import { useTheme } from '../../context/ThemeContext';
import {
  ArrowDownToLine, Users, TrendingUp, Percent,
  UserPlus, Activity, Lock, Unlock,
  IndianRupee, Copy, Share2, Check,
} from 'lucide-react';
import styles from './CoinsShop.module.css';
import { Star, Flame, Zap, Crown, Gem, Sparkles } from 'lucide-react';

/* ─── referUtils ──────────────────────────────────────────────── */
const TIER_STYLE = [
  { color: '#22c55e', glow: 'rgba(34,197,94,0.28)',   emoji: '⭐', label: 'Starter'  },
  { color: '#CD7F32', glow: 'rgba(205,127,50,0.28)',  emoji: '🥉', label: 'Bronze'   },
  { color: '#A8B8C8', glow: 'rgba(200,200,210,0.28)', emoji: '🥈', label: 'Silver'   },
  { color: '#F59E0B', glow: 'rgba(245,158,11,0.3)',   emoji: '🏆', label: 'Gold'     },
  { color: '#86BC25', glow: 'rgba(134,188,37,0.3)',   emoji: '💎', label: 'Platinum' },
  { color: '#6366f1', glow: 'rgba(99,102,241,0.38)',  emoji: '🌟', label: 'Diamond'  },
];

const TIER_ICON_COMPS = [Star, Flame, Zap, Crown, Gem, Sparkles];

const FALLBACK_TIERS = [
  { tier: 0, name: 'Starter',  rate: 3, minReferrals: 0,   minINR: 0      },
  { tier: 1, name: 'Bronze',   rate: 4, minReferrals: 3,   minINR: 1000   },
  { tier: 2, name: 'Silver',   rate: 5, minReferrals: 5,   minINR: 3000   },
  { tier: 3, name: 'Gold',     rate: 6, minReferrals: 25,  minINR: 45000  },
  { tier: 4, name: 'Platinum', rate: 7, minReferrals: 50,  minINR: 150000 },
  { tier: 5, name: 'Diamond',  rate: 8, minReferrals: 100, minINR: 300000 },
];

const MIN_WITHDRAW_INR = 100;

function fmtINR(v) {
  return `₹${Math.round(v).toLocaleString('en-IN')}`;
}

function fmtK(v) {
  if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
  if (v >= 1000)   return `₹${(v / 1000).toFixed(0)}k`;
  return v === 0 ? '—' : fmtINR(v);
}

function payoutDetailsError(amount, min, max, upi, bank, ifsc) {
  const amt = parseFloat(amount);
  if (!amt || amt < min) return `Minimum withdrawal is ${fmtINR(min)}.`;
  if (max != null && amt > max) return `You can withdraw up to ${fmtINR(max)}.`;
  if (upi.trim()) return /^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi.trim()) ? null : 'Enter a valid UPI ID, like name@bank.';
  if (!bank.trim() && !ifsc.trim()) return 'Enter a UPI ID or your bank account and IFSC.';
  if (!/^\d{9,18}$/.test(bank.trim())) return 'Bank account number should be 9–18 digits.';
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.trim().toUpperCase())) return 'Enter a valid IFSC code, like SBIN0001234.';
  return null;
}

function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => true, () => legacyCopy(text));
  }
  return Promise.resolve(legacyCopy(text));
}

function legacyCopy(text) {
  const el = document.createElement('textarea');
  try {
    el.value = text;
    el.style.cssText = 'position:fixed;top:-9999px;left:-9999px';
    document.body.appendChild(el);
    el.select();
    return document.execCommand('copy');
  } catch (_) {
    return false;
  } finally {
    el.remove();
  }
}


export default function ReferEarnPage() {
  const { darkMode } = useTheme();
  const withdrawRef      = useRef(null);
  const payerWithdrawRef = useRef(null);
  const tiersScrollRef   = useRef(null);
  const currentTierCardRef = useRef(null);

  const currentUser  = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
  const userGender   = (currentUser?.gender || '').toLowerCase();
  // Role comes from the server's is_earner flag; gender is only a fallback for sessions
  // stored before is_earner was cached locally.
  const isEarner     = typeof currentUser?.is_earner === 'boolean'
    ? currentUser.is_earner
    : (userGender === 'female' || userGender === 'woman');
  const isPayer      = !isEarner;

  const [referral,     setReferral]     = useState(null);
  const [network,      setNetwork]      = useState(null);
  const [copied,       setCopied]       = useState(false);
  const [linkCopied,   setLinkCopied]   = useState(false);
  const [loading,      setLoading]      = useState(true);
  const [fetchErrors,  setFetchErrors]  = useState({ code: false, network: false });
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [wdAmount,     setWdAmount]     = useState('');
  const [wdUpi,        setWdUpi]        = useState('');
  const [wdBank,       setWdBank]       = useState('');
  const [wdIfsc,       setWdIfsc]       = useState('');
  const [wdLoading,    setWdLoading]    = useState(false);
  const [wdMsg,        setWdMsg]        = useState(null);
  const [shareError,   setShareError]   = useState(null);
  const [networkDetailError, setNetworkDetailError] = useState(false);
  const [networkDetail, setNetworkDetail] = useState(null);
  const [networkDetailOpen, setNetworkDetailOpen] = useState(false);
  const [networkDetailLoading, setNetworkDetailLoading] = useState(false);

  const [payerBalance,      setPayerBalance]      = useState(null);
  const [showPayerWithdraw, setShowPayerWithdraw] = useState(false);
  const [showConvert,       setShowConvert]       = useState(false);
  const [pwdAmount,         setPwdAmount]         = useState('');
  const [pwdUpi,            setPwdUpi]            = useState('');
  const [pwdBank,           setPwdBank]           = useState('');
  const [pwdIfsc,           setPwdIfsc]           = useState('');
  const [pwdLoading,        setPwdLoading]        = useState(false);
  const [pwdMsg,            setPwdMsg]            = useState(null);
  const [cvPackId,          setCvPackId]          = useState('');
  const [coinPacks,         setCoinPacks]         = useState(null);
  const [cvLoading,         setCvLoading]         = useState(false);
  const [cvMsg,             setCvMsg]             = useState(null);

  const dm        = darkMode;

  // Refined token palette — charcoal+amber for earnings, indigo for actions
  const text    = dm ? '#f1f5f9'                : '#0f172a';
  const tc      = text;
  const sub     = dm ? 'rgba(255,255,255,0.45)' : '#64748b';
  const card    = dm ? 'rgba(14,16,28,0.92)'    : '#ffffff';
  const border  = dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';
  const muted   = dm ? 'rgba(255,255,255,0.22)' : '#94a3b8';
  const inputBg = dm ? 'rgba(255,255,255,0.05)' : '#f8fafc';
  // Amber reads poorly on white — deep gold in light mode (matches the wallet card).
  const gold    = dm ? '#fbbf24'                : '#b45309';
  const btnEdge = dm ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.09)';

  // One loader for first load and every retry, so retries also refresh the payer
  // balance and clear stale error flags.
  const loadAll = useCallback(() => {
    setLoading(true);
    const fetches = [referralAPI.getMyCode(), referralAPI.getNetworkEarnings()];
    if (isPayer) fetches.push(referralAPI.getPayerBalance());
    return Promise.allSettled(fetches)
      .then(([codeRes, netRes, balRes]) => {
        if (codeRes.status === 'fulfilled') setReferral(codeRes.value.data);
        if (netRes.status  === 'fulfilled') setNetwork(netRes.value.data);
        if (balRes?.status === 'fulfilled') setPayerBalance(balRes.value.data?.balanceINR ?? 0);
        setFetchErrors({
          code:    codeRes.status !== 'fulfilled',
          network: netRes.status  !== 'fulfilled',
          balance: !!balRes && balRes.status !== 'fulfilled',
        });
      })
      .finally(() => setLoading(false));
  }, [isPayer]);

  useEffect(() => { loadAll(); }, [loadAll]);

  // Clear pending "Copied!" timers on unmount.
  const timersRef = useRef([]);
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);
  const flash = (setter, ms) => {
    setter(true);
    timersRef.current.push(setTimeout(() => setter(false), ms));
  };

  const handleCopyCode = async () => {
    if (!referral?.code) return;
    if (await copyToClipboard(referral.code)) flash(setCopied, 2000);
    else setShareError("Couldn't copy. Long-press the code to copy it.")
  };

  const handleShare = () => {
    if (!referral?.code) return;
    const inviteUrl = `${window.location.origin}?ref=${referral.code}`;
    const msg = isEarner
      ? `Join me on Bloop! You'll get 50 coins on signup and we'll be matched first 🦋 ${inviteUrl}`
      : `Join me on Bloop! You'll get 50 coins on signup 🦋 ${inviteUrl}`;
    setShareError(null);
    if (navigator.share) {
      // Some share targets append `url` themselves; pass the text without it to avoid a doubled link.
      navigator.share({ title: 'Join me on Bloop', text: msg.replace(` ${inviteUrl}`, ''), url: inviteUrl }).catch(() => {});
    } else {
      copyToClipboard(inviteUrl).then(ok => {
        if (ok) flash(setLinkCopied, 2500);
        else setShareError(`Couldn't copy. Your link: ${inviteUrl}`);
      });
    }
  };

  useEffect(() => {
    if (!currentTierCardRef.current || !tiersScrollRef.current) return;
    const container = tiersScrollRef.current;
    const card = currentTierCardRef.current;
    const offset = card.offsetLeft - container.offsetWidth / 2 + card.offsetWidth / 2;
    container.scrollTo({ left: Math.max(0, offset), behavior: 'smooth' });
  }, [network]);

  const openWithdraw = () => {
    setShowWithdraw(true);
    setTimeout(() => withdrawRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  const handleWithdraw = async (e) => {
    e.preventDefault();
    const invalid = payoutDetailsError(wdAmount, MIN_WITHDRAW_INR, balance, wdUpi, wdBank, wdIfsc);
    if (invalid) { setWdMsg({ ok: false, text: invalid }); return; }
    setWdLoading(true);
    setWdMsg(null);
    try {
      const body = { amount: parseFloat(wdAmount) };
      if (wdUpi.trim()) {
        body.upi_id = wdUpi.trim();
      } else {
        body.bank_account = wdBank.trim();
        body.ifsc_code    = wdIfsc.trim().toUpperCase();
      }
      const res = await referralAPI.withdrawCommission(body);
      const remaining = res.data?.remainingBalanceINR ?? 0;
      setNetwork(prev => prev ? { ...prev, commissionBalanceINR: remaining } : prev);
      setWdMsg({ ok: true, text: res.data?.message || 'Withdrawal submitted.' });
      setWdAmount(''); setWdUpi(''); setWdBank(''); setWdIfsc('');
    } catch (err) {
      setWdMsg({ ok: false, text: err?.response?.data?.error || 'Withdrawal failed. Try again.' });
    } finally {
      setWdLoading(false);
    }
  };

  const handlePayerWithdraw = async (e) => {
    e.preventDefault();
    const invalid = payoutDetailsError(pwdAmount, MIN_WITHDRAW_INR, payerBalance, pwdUpi, pwdBank, pwdIfsc);
    if (invalid) { setPwdMsg({ ok: false, text: invalid }); return; }
    setPwdLoading(true); setPwdMsg(null);
    try {
      const body = { amount: parseFloat(pwdAmount) };
      if (pwdUpi.trim()) body.upi_id = pwdUpi.trim();
      else { body.bank_account = pwdBank.trim(); body.ifsc_code = pwdIfsc.trim().toUpperCase(); }
      const res = await referralAPI.payerWithdraw(body);
      setPayerBalance(res.data?.remainingBalanceINR ?? 0);
      setPwdMsg({ ok: true, text: res.data?.message || 'Withdrawal submitted.' });
      setPwdAmount(''); setPwdUpi(''); setPwdBank(''); setPwdIfsc('');
    } catch (err) {
      setPwdMsg({ ok: false, text: err?.response?.data?.error || 'Withdrawal failed. Try again.' });
    } finally { setPwdLoading(false); }
  };

  // Coin packs for "Buy Coins" — the server charges the chosen pack's full price to the wallet.
  useEffect(() => {
    if (!showConvert || coinPacks) return;
    coinsAPI.getPacks()
      .then(r => setCoinPacks(r.data?.packs || []))
      .catch(() => setCoinPacks([]));
  }, [showConvert, coinPacks]);

  const handleConvertToCoins = async (e) => {
    e.preventDefault();
    if (!cvPackId) { setCvMsg({ ok: false, text: 'Pick a coin pack first.' }); return; }
    setCvLoading(true); setCvMsg(null);
    try {
      const res = await referralAPI.payerConvertToCoins(cvPackId);
      setPayerBalance(res.data?.remainingBalanceINR ?? 0);
      setCvMsg({ ok: true, text: `Done! ${res.data?.coinsAdded} coins added to your wallet.` });
      setCvPackId('');
    } catch (err) {
      setCvMsg({ ok: false, text: err?.response?.data?.error || 'Conversion failed. Try again.' });
    } finally { setCvLoading(false); }
  };

  const fetchNetworkDetail = () => {
    setNetworkDetailLoading(true);
    setNetworkDetailError(false);
    referralAPI.getNetworkDetail()
      .then(r => setNetworkDetail(r.data))
      .catch(() => setNetworkDetailError(true))
      .finally(() => setNetworkDetailLoading(false));
  };

  const toggleNetworkDetail = () => {
    if (!networkDetailOpen && !networkDetail) fetchNetworkDetail();
    setNetworkDetailOpen(o => !o);
  };

  const currentTier = network?.currentTier;
  const nextTier    = network?.nextTier;
  const progress    = network?.progress;
  const tiers       = (network?.tiers?.length > 0) ? network.tiers : FALLBACK_TIERS;
  const ts          = TIER_STYLE[currentTier?.tier ?? 0];
  const balance     = network?.commissionBalanceINR     ?? 0;
  const totalEarned = network?.totalCommissionEarnedINR ?? 0;
  const totalCount  = network?.totalReferredCount       ?? 0;
  const bonusINR    = network?.bonusCommissionINR       ?? 0;
  const refMet      = progress ? progress.referrals.pct >= 100 : false;
  const moneyMet    = progress ? progress.money.pct >= 100     : false;

  const effectiveCurrentTierIdx = currentTier?.tier ?? 0;
  const effectiveNextTier       = nextTier ?? (tiers[effectiveCurrentTierIdx + 1] ?? null);
  const effectiveProgress       = progress ?? (effectiveNextTier ? {
    referrals: {
      current: totalCount,
      needed:  effectiveNextTier.minReferrals,
      pct: Math.min(100, effectiveNextTier.minReferrals > 0
        ? Math.round((totalCount / effectiveNextTier.minReferrals) * 100) : 100),
    },
    money: { current: 0, needed: effectiveNextTier.minINR, pct: 0 },
  } : null);

  const inputStyle = {
    width: '100%', padding: '11px 14px', borderRadius: 10,
    border: `1px solid ${dm ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'}`,
    background: dm ? 'rgba(255,255,255,0.05)' : '#f8fafc',
    color: text, fontSize: 13, fontFamily: 'inherit', outline: 'none',
    boxSizing: 'border-box',
    transition: 'border-color 0.15s',
  };

  return (
    <div className={styles.page} style={{ paddingTop: 0 }}>
      <style>{`
        @keyframes refer-pulse { 0%,100% { opacity:1; } 50% { opacity:0.5; } }
        @keyframes refer-tier-pulse {
          0%,100% { filter: brightness(1); }
          50% { filter: brightness(1.04); }
        }
        @keyframes gold-shimmer {
          0% { background-position: -200% center; }
          100% { background-position: 200% center; }
        }
        @keyframes refer-fade-up {
          from { opacity:0; transform:translateY(10px); }
          to   { opacity:1; transform:translateY(0); }
        }
        .refer-input:focus {
          border-color: rgba(251,191,36,0.5) !important;
          box-shadow: 0 0 0 3px rgba(251,191,36,0.1);
        }
        .tiers-scroll::-webkit-scrollbar { display: none; }
      `}</style>

      <div className={styles.content} style={{ paddingTop: 16 }}>
        <h1 className="sr-only" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>Refer and earn</h1>

        {/* ── 1. Invite a friend ── */}
        {(() => {
          if (loading) {
            return (
              <div style={{ height: 116, borderRadius: 20, background: dm ? 'rgba(255,255,255,0.04)' : '#f1f5f9', border: `1px solid ${border}`, animation: 'refer-pulse 1.4s ease infinite' }} />
            );
          }
          if (!referral) {
            return (
              <div style={{
                padding: '20px 18px', textAlign: 'center',
                borderRadius: 18, background: card, border: `1px solid ${border}`,
              }}>
                <p style={{ margin: '0 0 10px', fontSize: 13, color: sub }}>
                  Could not load your referral code.
                </p>
                <button
                  onClick={loadAll}
                  style={{
                    padding: '9px 18px', borderRadius: 9, border: 'none', cursor: 'pointer',
                    background: 'rgba(251,191,36,0.12)', color: gold,
                    fontSize: 12, fontWeight: 700, fontFamily: 'inherit',
                  }}
                >
                  Try again
                </button>
              </div>
            );
          }
          return (
            <div style={{
              borderRadius: 22,
              background: dm
                ? 'linear-gradient(145deg,rgba(14,16,30,0.98),rgba(20,22,38,0.95))'
                : 'linear-gradient(145deg,#ffffff,#fafbff)',
              border: `1px solid ${dm ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)'}`,
              padding: '18px 18px 16px',
              boxShadow: dm
                ? '0 24px 64px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.04), 0 8px 24px rgba(251,191,36,0.08)'
                : '0 8px 32px rgba(0,0,0,0.08), 0 1px 4px rgba(0,0,0,0.04)',
              animation: 'refer-fade-up 0.3s ease',
            }}>
              {/* Row 1: label + joined badge */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 40, height: 40, borderRadius: 12, flexShrink: 0,
                    background: dm
                      ? 'linear-gradient(135deg,rgba(251,191,36,0.18),rgba(202,138,4,0.10))'
                      : 'linear-gradient(135deg,rgba(251,191,36,0.16),rgba(245,158,11,0.08))',
                    border: '1px solid rgba(251,191,36,0.28)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    boxShadow: '0 4px 14px rgba(251,191,36,0.18)',
                  }}>
                    <Share2 size={17} color={gold} strokeWidth={2} />
                  </div>
                  <div>
                    <span style={{ fontSize: 14, fontWeight: 800, color: tc, letterSpacing: '-0.3px' }}>Invite a friend</span>
                    <div style={{ fontSize: 11, color: sub, marginTop: 2 }}>They get 50 coins · you earn on every coin purchase they make</div>
                  </div>
                </div>
                {referral.uses > 0 && (
                  <span style={{
                    fontSize: 11, fontWeight: 700, color: gold,
                    background: dm ? 'rgba(251,191,36,0.12)' : 'rgba(251,191,36,0.10)',
                    border: '1px solid rgba(251,191,36,0.25)',
                    padding: '4px 11px', borderRadius: 999, flexShrink: 0,
                    boxShadow: '0 2px 8px rgba(251,191,36,0.15)',
                  }}>
                    🎉 {referral.uses} joined
                  </span>
                )}
              </div>

              {/* Code chip */}
              <div style={{
                position: 'relative', overflow: 'hidden',
                borderRadius: 14,
                background: dm
                  ? 'linear-gradient(135deg, rgba(202,138,4,0.14), rgba(251,191,36,0.07))'
                  : 'linear-gradient(135deg, rgba(251,191,36,0.12), rgba(245,158,11,0.05))',
                border: '1.5px solid rgba(251,191,36,0.30)',
                padding: '13px 16px',
                marginBottom: 10,
                boxShadow: dm ? '0 0 0 4px rgba(251,191,36,0.08), inset 0 1px 0 rgba(255,255,255,0.04)' : '0 2px 10px rgba(202,138,4,0.12)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <div aria-hidden style={{
                  position: 'absolute', inset: 0, pointerEvents: 'none',
                  background: 'linear-gradient(105deg,transparent 35%,rgba(255,255,255,0.08) 50%,transparent 65%)',
                  backgroundSize: '200% 100%',
                  animation: 'gold-shimmer 3s linear infinite',
                }} />
                <span style={{
                  fontFamily: 'monospace',
                  fontSize: 'clamp(18px, 6vw, 26px)',
                  fontWeight: 900,
                  color: dm ? '#fbbf24' : '#92400e',
                  letterSpacing: 'clamp(0.12em, 1.5vw, 0.24em)',
                  textShadow: dm ? '0 0 22px rgba(251,191,36,0.5)' : 'none',
                  position: 'relative',
                  userSelect: 'all',
                  wordBreak: 'break-all',
                  textAlign: 'center',
                  lineHeight: 1.2,
                }}>
                  {referral.code}
                </span>
              </div>

              {/* Copy + Share row */}
              <div style={{ display: 'flex', gap: 9 }}>
                <button
                  onClick={handleCopyCode}
                  style={{
                    flex: 1, padding: '12px 0', borderRadius: 13,
                    border: `1.5px solid ${copied ? 'rgba(34,197,94,0.35)' : (dm ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.09)')}`,
                    background: copied
                      ? (dm ? 'rgba(34,197,94,0.12)' : 'rgba(34,197,94,0.07)')
                      : (dm ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)'),
                    color: copied ? '#22c55e' : sub,
                    fontSize: 13, fontWeight: 700, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    fontFamily: 'inherit', transition: 'all 0.18s',
                  }}
                >
                  {copied ? <><Check size={14} /> Copied!</> : <><Copy size={14} /> Copy code</>}
                </button>
                <button
                  onClick={handleShare}
                  style={{
                    flex: 1, padding: '12px 0', borderRadius: 13,
                    border: 'none',
                    background: linkCopied
                      ? 'linear-gradient(135deg,#059669,#10b981)'
                      : 'linear-gradient(135deg,#ca8a04,#fbbf24)',
                    color: '#fff',
                    fontSize: 13, fontWeight: 700, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    fontFamily: 'inherit', transition: 'all 0.2s',
                    boxShadow: linkCopied
                      ? '0 4px 14px rgba(5,150,105,0.4)'
                      : '0 6px 18px rgba(202,138,4,0.45)',
                  }}
                >
                  {linkCopied ? <><Check size={14} /> Copied!</> : <><Share2 size={14} /> Share link</>}
                </button>
              </div>

              {shareError && (
                <p role="alert" style={{ margin: '10px 0 0', fontSize: 11.5, color: '#ef4444', wordBreak: 'break-all' }}>{shareError}</p>
              )}
              {!fetchErrors.network && totalCount === 0 && (
                <p style={{ margin: '11px 0 0', fontSize: 11.5, color: sub, lineHeight: 1.5 }}>
                  No referrals yet. Share your code to earn commission on everything your friends do: calls, chats and more.
                </p>
              )}
              {referral.coinsEarned > 0 && (
                <div style={{ marginTop: 11, fontSize: 11, color: sub, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>🪙</span>
                  <span><strong style={{ color: gold }}>{referral.coinsEarned}</strong> coins earned from referrals</span>
                </div>
              )}
            </div>
          );
        })()}

        {/* ── 2. Your earnings dashboard ── */}
        <h2 className={styles.sectionTitle}>Your earnings</h2>
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[130, 72].map(h => (
              <div key={h} style={{ height: h, borderRadius: 20, background: dm ? 'rgba(255,255,255,0.04)' : '#f1f5f9', border: `1px solid ${border}`, animation: 'refer-pulse 1.4s ease infinite' }} />
            ))}
          </div>
        ) : (
          <div style={{
            borderRadius: 22,
            background: dm
              ? `linear-gradient(145deg,${ts.color}1a,rgba(14,16,28,0.96))`
              : `linear-gradient(145deg,${ts.color}12,#ffffff)`,
            border: `1.5px solid ${ts.color}45`,
            overflow: 'hidden',
            boxShadow: dm
              ? `0 0 0 1px ${ts.color}18, 0 24px 56px rgba(0,0,0,0.65), 0 8px 24px ${ts.glow}`
              : `0 8px 36px ${ts.glow}, 0 2px 8px rgba(0,0,0,0.06)`,
            animation: 'refer-tier-pulse 4s ease-in-out infinite',
          }}>
            {/* Tier + balance row */}
            <div style={{ padding: '20px 20px 16px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <div style={{
                  width: 56, height: 56, borderRadius: 17,
                  background: `linear-gradient(135deg,${ts.color}30,${ts.color}16)`,
                  border: `2px solid ${ts.color}50`,
                  boxShadow: `0 6px 24px ${ts.glow}, 0 0 0 4px ${ts.color}10`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  {(() => {
                    const TierMainIcon = TIER_ICON_COMPS[currentTier?.tier ?? 0];
                    return TierMainIcon ? <TierMainIcon size={28} color={ts.color} strokeWidth={1.8} /> : null;
                  })()}
                </div>
                <div>
                  <div style={{
                    fontSize: 9.5, fontWeight: 800, color: ts.color,
                    textTransform: 'uppercase', letterSpacing: '0.12em', marginBottom: 2,
                    opacity: 0.85,
                  }}>
                    {currentTier?.name ?? 'Starter'}{!nextTier ? ' · Max tier' : ''}
                  </div>
                  <div style={{
                    fontSize: 34, fontWeight: 900, color: ts.color,
                    letterSpacing: '-0.06em', lineHeight: 1,
                    textShadow: `0 0 28px ${ts.glow}`,
                  }}>
                    {currentTier?.rate ?? 3}%
                  </div>
                  <div style={{ fontSize: 10, color: sub, marginTop: 3, letterSpacing: '0.02em' }}>commission rate · payers only</div>
                  {bonusINR > 0 && (
                    <div style={{
                      marginTop: 7,
                      display: 'inline-flex', alignItems: 'center', gap: 5,
                      background: dm ? 'rgba(16,185,129,0.14)' : 'rgba(16,185,129,0.09)',
                      border: '1px solid rgba(16,185,129,0.3)',
                      borderRadius: 8, padding: '4px 10px',
                    }}>
                      <span style={{ fontSize: 10, fontWeight: 800, color: '#10b981' }}>+{fmtINR(bonusINR)} bonus/purchase</span>
                    </div>
                  )}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{
                  fontSize: 8.5, fontWeight: 700, textTransform: 'uppercase',
                  letterSpacing: '0.1em', color: muted, marginBottom: 4,
                }}>
                  Available
                </div>
                <div style={{
                  fontSize: 26, fontWeight: 900, letterSpacing: '-0.05em', lineHeight: 1,
                  background: dm ? 'linear-gradient(135deg,#fbbf24,#f59e0b)' : 'linear-gradient(135deg,#b45309,#92400e)',
                  WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                  filter: dm ? 'drop-shadow(0 0 16px rgba(251,191,36,0.4))' : 'none',
                }}>
                  {fmtINR(balance)}
                </div>
                {balance >= MIN_WITHDRAW_INR ? (
                  <button
                    onClick={() => (showWithdraw ? setShowWithdraw(false) : openWithdraw())}
                    aria-expanded={showWithdraw}
                    style={{
                      marginTop: 8, padding: '6px 12px', borderRadius: 9, border: 'none',
                      background: 'linear-gradient(135deg,rgba(202,138,4,0.22),rgba(251,191,36,0.12))',
                      border: '1px solid rgba(251,191,36,0.3)',
                      color: gold,
                      fontSize: 11, fontWeight: 700, cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: 5,
                      fontFamily: 'inherit',
                    }}
                  >
                    <ArrowDownToLine size={12} /> Withdraw
                  </button>
                ) : (
                  <div style={{ fontSize: 10, color: muted, marginTop: 6 }}>
                    {balance > 0 ? `Withdraw from ${fmtINR(MIN_WITHDRAW_INR)}` : 'Refer to earn'}
                  </div>
                )}
              </div>
            </div>

            {/* Divider */}
            <div style={{ height: 1, background: dm ? `${ts.color}18` : `${ts.color}14`, margin: '0 20px' }} />

            {/* Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', padding: '14px 16px 16px', gap: 10 }}>
              {[
                { label: 'Referrals',    value: String(totalCount),      Icon: UserPlus,    color: '#818cf8', glow: 'rgba(129,140,248,0.3)',  grad: 'linear-gradient(135deg,#6366f1,#818cf8)' },
                { label: 'Total Earned', value: fmtINR(totalEarned),     Icon: IndianRupee, color: gold,      glow: 'rgba(251,191,36,0.35)',  grad: 'linear-gradient(135deg,#ca8a04,#fbbf24)' },
                { label: 'Rate',         value: `${currentTier?.rate ?? 3}%`, Icon: Percent, color: ts.color, glow: ts.glow,                  grad: `linear-gradient(135deg,${ts.color},${ts.color}cc)` },
              ].map((s) => (
                <div key={s.label} style={{
                  borderRadius: 15,
                  background: dm
                    ? `linear-gradient(135deg,${s.color}14,${s.color}06)`
                    : `linear-gradient(135deg,${s.color}10,${s.color}05)`,
                  border: `1.5px solid ${s.color}28`,
                  padding: '12px 6px 10px',
                  textAlign: 'center',
                  boxShadow: `0 4px 20px ${s.glow.replace('0.3', '0.15')}`,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 8 }}>
                    <div style={{
                      width: 34, height: 34, borderRadius: 11, flexShrink: 0,
                      background: s.grad,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      boxShadow: `0 4px 14px ${s.glow}`,
                    }}>
                      <s.Icon size={15} color="#fff" strokeWidth={2.2} />
                    </div>
                  </div>
                  <div style={{
                    fontSize: 18, fontWeight: 900, color: s.color,
                    letterSpacing: '-0.04em', lineHeight: 1,
                    textShadow: dm ? `0 0 14px ${s.glow.replace('0.3','0.35')}` : 'none',
                  }}>
                    {s.value}
                  </div>
                  <div style={{ fontSize: 9, fontWeight: 700, color: s.color, opacity: 0.6, textTransform: 'uppercase', letterSpacing: '0.08em', marginTop: 4 }}>
                    {s.label}
                  </div>
                </div>
              ))}
            </div>

            {/* Progress to next tier */}
            {nextTier && progress && (
              <div style={{
                margin: '0 16px 16px',
                borderRadius: 14,
                background: dm ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.7)',
                border: `1px solid ${dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'}`,
                padding: '14px 16px',
                backdropFilter: dm ? 'blur(12px)' : 'none',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 11, marginBottom: 13 }}>
                  {(() => {
                    const nts = TIER_STYLE[nextTier.tier];
                    const NI = TIER_ICON_COMPS[nextTier.tier];
                    return (
                      <div style={{
                        width: 38, height: 38, borderRadius: 11, flexShrink: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: `${nts?.color}18`, border: `1.5px solid ${nts?.color}35`,
                        boxShadow: `0 3px 12px ${nts?.color}20`,
                      }}>
                        {NI && <NI size={18} color={nts?.color} strokeWidth={1.9} />}
                      </div>
                    );
                  })()}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: text, lineHeight: 1.25 }}>
                      {refMet
                        ? <span style={{ color: gold }}>✓ Referrals met — grow network earnings</span>
                        : <><span style={{ color: '#818cf8' }}>{progress.referrals.needed - progress.referrals.current}
                          {' '}more referral{progress.referrals.needed - progress.referrals.current !== 1 ? 's' : ''}</span> to unlock {nextTier.name}</>
                      }
                    </div>
                    <div style={{ fontSize: 10.5, color: sub, marginTop: 3 }}>
                      {nextTier.rate}% commission · both goals must be met
                    </div>
                  </div>
                </div>

                {[
                  {
                    icon: <Users size={11} strokeWidth={2.5} />,
                    label: 'Referrals',
                    current: progress.referrals.current,
                    needed: progress.referrals.needed,
                    pct: progress.referrals.pct,
                    met: refMet,
                    fill: '#818cf8',
                    fillMet: 'linear-gradient(90deg,#6366f1,#818cf8)',
                    deficitFmt: n => `${n} more`,
                  },
                  {
                    icon: <TrendingUp size={11} strokeWidth={2.5} />,
                    label: 'Network earnings',
                    current: progress.money.current,
                    needed: progress.money.needed,
                    pct: progress.money.pct,
                    met: moneyMet,
                    fill: '#fbbf24',
                    fillMet: 'linear-gradient(90deg,#ca8a04,#fbbf24)',
                    deficitFmt: n => fmtK(n),
                  },
                ].map(bar => (
                  <div key={bar.label} style={{ marginBottom: bar.label === 'Referrals' ? 11 : 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: bar.met ? bar.fill : sub, display: 'flex', alignItems: 'center', gap: 5 }}>
                        <span style={{ color: bar.met ? bar.fill : sub }}>{bar.icon}</span>
                        {bar.label}
                      </span>
                      <span style={{ fontSize: 10.5, fontWeight: 800, color: bar.met ? bar.fill : text }}>
                        {typeof bar.current === 'number' && bar.current >= 1000 ? fmtK(bar.current) : bar.current}
                        {' / '}
                        {typeof bar.needed === 'number' && bar.needed >= 1000 ? fmtK(bar.needed) : bar.needed}
                        {!bar.met && (
                          <span style={{ color: bar.fill, marginLeft: 5, fontWeight: 700 }}>
                            · {bar.deficitFmt(bar.needed - bar.current)}
                          </span>
                        )}
                      </span>
                    </div>
                    <div style={{
                      height: 7, borderRadius: 999,
                      background: dm ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)',
                      overflow: 'hidden',
                      boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.12)',
                    }}>
                      <div style={{
                        height: '100%', borderRadius: 999,
                        width: `${Math.min(bar.pct, 100)}%`,
                        background: bar.met ? bar.fillMet : bar.fill,
                        transition: 'width 0.8s cubic-bezier(0.4,0,0.2,1)',
                        boxShadow: `0 0 8px ${bar.fill}60`,
                      }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Withdraw form ── */}
        <div ref={withdrawRef}>
          {showWithdraw && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h2 style={{ fontSize: 13, fontWeight: 700, color: sub, margin: '16px 0 10px', textTransform: 'uppercase', letterSpacing: '0.07em' }}>Withdraw commission</h2>
                <button type="button" onClick={() => { setShowWithdraw(false); setWdMsg(null); }}
                  style={{ background: 'none', border: 'none', color: sub, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                  Cancel
                </button>
              </div>
              <form
                onSubmit={handleWithdraw}
                style={{
                  borderRadius: 18,
                  background: dm ? 'rgba(14,16,28,0.94)' : '#ffffff',
                  border: `1px solid ${dm ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.07)'}`,
                  padding: 20, display: 'flex', flexDirection: 'column', gap: 13,
                  boxShadow: dm ? '0 16px 48px rgba(0,0,0,0.5)' : '0 4px 20px rgba(0,0,0,0.06)',
                }}
              >
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, color: sub, display: 'block', marginBottom: 6 }}>
                    Amount (min {fmtINR(MIN_WITHDRAW_INR)} · available {fmtINR(balance)})
                  </label>
                  <div style={{ display: 'flex', alignItems: 'stretch' }}>
                    <span style={{
                      padding: '11px 13px', borderRadius: '10px 0 0 10px',
                      border: `1px solid ${dm ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)'}`,
                      borderRight: 'none',
                      background: dm ? 'rgba(255,255,255,0.04)' : '#f1f5f9',
                      color: gold, fontSize: 14, fontWeight: 800,
                    }}>₹</span>
                    <input
                      className="refer-input"
                      type="number" min="100" step="1"
                      value={wdAmount} onChange={e => setWdAmount(e.target.value)}
                      placeholder={String(Math.floor(balance))}
                      required
                      style={{ ...inputStyle, borderRadius: '0 10px 10px 0', fontSize: 14, fontWeight: 700, flex: 1 }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, color: sub, display: 'block', marginBottom: 6 }}>
                    UPI ID
                  </label>
                  <input className="refer-input" type="text" value={wdUpi} onChange={e => setWdUpi(e.target.value)}
                    placeholder="yourname@upi" style={inputStyle} />
                </div>

                <p style={{ margin: 0, fontSize: 11, color: muted, textAlign: 'center' }}>— or —</p>

                <div style={{ display: 'flex', gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ fontSize: 11, fontWeight: 700, color: sub, display: 'block', marginBottom: 6 }}>
                      Bank Account
                    </label>
                    <input className="refer-input" type="text" value={wdBank} onChange={e => setWdBank(e.target.value)}
                      placeholder="Account number" style={inputStyle} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label style={{ fontSize: 11, fontWeight: 700, color: sub, display: 'block', marginBottom: 6 }}>
                      IFSC Code
                    </label>
                    <input className="refer-input" type="text" value={wdIfsc} onChange={e => setWdIfsc(e.target.value)}
                      placeholder="SBIN0001234" style={inputStyle} />
                  </div>
                </div>

                {wdMsg && (
                  <div style={{
                    padding: '10px 14px', borderRadius: 10, fontSize: 12, fontWeight: 600,
                    color: wdMsg.ok ? '#10b981' : '#ef4444',
                    background: wdMsg.ok ? 'rgba(16,185,129,0.08)' : 'rgba(239,68,68,0.08)',
                    border: `1px solid ${wdMsg.ok ? 'rgba(16,185,129,0.2)' : 'rgba(239,68,68,0.2)'}`,
                  }}>
                    {wdMsg.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={wdLoading || !wdAmount}
                  style={{
                    width: '100%', padding: '13px 0', borderRadius: 12, border: 'none',
                    background: (wdLoading || !wdAmount)
                      ? (dm ? 'rgba(255,255,255,0.07)' : '#e2e8f0')
                      : 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                    color: (wdLoading || !wdAmount) ? muted : '#fff',
                    fontSize: 13.5, fontWeight: 700,
                    cursor: (wdLoading || !wdAmount) ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit', transition: 'all 0.18s',
                    boxShadow: (wdLoading || !wdAmount) ? 'none' : '0 6px 20px rgba(99,102,241,0.45)',
                  }}
                >
                  {wdLoading ? 'Submitting…' : `Withdraw ${wdAmount ? fmtINR(parseFloat(wdAmount) || 0) : ''}`}
                </button>
              </form>
            </div>
          )}
        </div>

        {/* ── Payer referral wallet ── */}
        {isPayer && payerBalance !== null && (
          <div ref={payerWithdrawRef} style={{
            borderRadius: 20,
            background: dm
              ? 'linear-gradient(140deg,rgba(14,16,28,0.96),rgba(20,22,40,0.92))'
              : 'linear-gradient(140deg,#ffffff,#fafffe)',
            border: '1.5px solid rgba(251,191,36,0.22)',
            overflow: 'hidden',
            boxShadow: dm
              ? '0 24px 56px rgba(0,0,0,0.55), 0 0 0 1px rgba(251,191,36,0.06)'
              : '0 8px 28px rgba(0,0,0,0.07)',
          }}>
            <div style={{ padding: '20px 20px 18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: 8,
                    background: 'linear-gradient(135deg,rgba(202,138,4,0.2),rgba(251,191,36,0.1))',
                    border: '1px solid rgba(251,191,36,0.3)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <IndianRupee size={13} color={gold} />
                  </div>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: gold, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                    Referral Wallet
                  </span>
                </div>
              </div>
              <p style={{
                margin: '0 0 5px',
                fontSize: 32, fontWeight: 900, letterSpacing: '-0.04em',
                background: dm ? 'linear-gradient(135deg,#fbbf24,#f59e0b)' : 'linear-gradient(135deg,#b45309,#92400e)',
                WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
                filter: dm ? 'drop-shadow(0 0 18px rgba(251,191,36,0.35))' : 'none',
              }}>
                {fmtINR(payerBalance)}
              </p>
              <p style={{ margin: '0 0 16px', fontSize: 11.5, color: sub, lineHeight: 1.55 }}>
                Earned from your referrals' activity. Withdraw as cash or convert to coins for calls.
              </p>

              <div style={{ display: 'flex', gap: 9 }}>
                <button
                  onClick={() => { setShowConvert(o => !o); setShowPayerWithdraw(false); setCvMsg(null); }}
                  style={{
                    flex: 1, padding: '11px 0', borderRadius: 11, cursor: 'pointer',
                    border: `1.5px solid ${showConvert ? 'rgba(129,140,248,0.4)' : btnEdge}`,
                    background: showConvert
                      ? (dm ? 'rgba(99,102,241,0.15)' : 'rgba(99,102,241,0.08)')
                      : (dm ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)'),
                    color: '#818cf8', fontSize: 12, fontWeight: 700,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    fontFamily: 'inherit', transition: 'all 0.18s',
                  }}
                >
                  🪙 Buy Coins
                </button>
                <button
                  onClick={() => { setShowPayerWithdraw(o => !o); setShowConvert(false); setPwdMsg(null); }}
                  disabled={(payerBalance ?? 0) < MIN_WITHDRAW_INR}
                  title={(payerBalance ?? 0) < MIN_WITHDRAW_INR ? `Withdraw from ${fmtINR(MIN_WITHDRAW_INR)}` : undefined}
                  style={{
                    opacity: (payerBalance ?? 0) < MIN_WITHDRAW_INR ? 0.45 : 1,
                    flex: 1, padding: '11px 0', borderRadius: 11, cursor: (payerBalance ?? 0) < MIN_WITHDRAW_INR ? 'not-allowed' : 'pointer',
                    border: `1.5px solid ${showPayerWithdraw ? 'rgba(251,191,36,0.4)' : btnEdge}`,
                    background: showPayerWithdraw
                      ? 'linear-gradient(135deg,rgba(202,138,4,0.18),rgba(251,191,36,0.10))'
                      : (dm ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)'),
                    color: gold, fontSize: 12, fontWeight: 700,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                    fontFamily: 'inherit', transition: 'all 0.18s',
                  }}
                >
                  <ArrowDownToLine size={13} /> Withdraw
                </button>
              </div>

              {showPayerWithdraw && (
                <form onSubmit={handlePayerWithdraw} style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <input className="refer-input" type="number" placeholder="Amount (₹)" min="100" step="1"
                    value={pwdAmount} onChange={e => setPwdAmount(e.target.value)} style={inputStyle} required />
                  <input className="refer-input" type="text" placeholder="UPI ID (or leave blank for bank)"
                    value={pwdUpi} onChange={e => setPwdUpi(e.target.value)} style={inputStyle} />
                  {!pwdUpi && <>
                    <input className="refer-input" type="text" placeholder="Bank account number"
                      value={pwdBank} onChange={e => setPwdBank(e.target.value)} style={inputStyle} />
                    <input className="refer-input" type="text" placeholder="IFSC code"
                      value={pwdIfsc} onChange={e => setPwdIfsc(e.target.value)} style={inputStyle} />
                  </>}
                  {pwdMsg && (
                    <p style={{ margin: 0, fontSize: 12, color: pwdMsg.ok ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                      {pwdMsg.text}
                    </p>
                  )}
                  <button type="submit" disabled={pwdLoading} style={{
                    padding: '12px 0', borderRadius: 11, border: 'none',
                    background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                    color: '#fff', fontSize: 13, fontWeight: 700,
                    cursor: pwdLoading ? 'default' : 'pointer',
                    opacity: pwdLoading ? 0.7 : 1, fontFamily: 'inherit',
                    boxShadow: '0 4px 16px rgba(99,102,241,0.4)',
                  }}>
                    {pwdLoading ? 'Submitting…' : 'Submit withdrawal'}
                  </button>
                </form>
              )}

              {showConvert && (
                <form onSubmit={handleConvertToCoins} style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {coinPacks === null ? (
                    <p style={{ margin: 0, fontSize: 11.5, color: sub }}>Loading coin packs…</p>
                  ) : coinPacks.length === 0 ? (
                    <p style={{ margin: 0, fontSize: 11.5, color: '#ef4444' }}>Couldn't load coin packs. Try again later.</p>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 7 }}>
                      {coinPacks.map(p => {
                        const affordable = (payerBalance ?? 0) >= p.price_inr;
                        const selected   = cvPackId === p.id;
                        return (
                          <button
                            key={p.id} type="button" disabled={!affordable}
                            onClick={() => { setCvPackId(p.id); setCvMsg(null); }}
                            style={{
                              padding: '9px 6px', borderRadius: 10, fontFamily: 'inherit',
                              cursor: affordable ? 'pointer' : 'not-allowed', opacity: affordable ? 1 : 0.4,
                              border: `1.5px solid ${selected ? 'rgba(129,140,248,0.7)' : border}`,
                              background: selected ? (dm ? 'rgba(99,102,241,0.18)' : 'rgba(99,102,241,0.1)') : inputBg,
                              color: text, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                            }}
                          >
                            <span style={{ fontSize: 13, fontWeight: 800 }}>🪙 {p.coins.toLocaleString('en-IN')}</span>
                            <span style={{ fontSize: 11, color: sub }}>{fmtINR(p.price_inr)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  {cvMsg && (
                    <p style={{ margin: 0, fontSize: 12, color: cvMsg.ok ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                      {cvMsg.text}
                    </p>
                  )}
                  <button type="submit" disabled={cvLoading || !cvPackId} style={{
                    padding: '12px 0', borderRadius: 11, border: 'none',
                    background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                    color: '#fff', fontSize: 13, fontWeight: 700,
                    cursor: cvLoading || !cvPackId ? 'default' : 'pointer',
                    opacity: cvLoading || !cvPackId ? 0.7 : 1, fontFamily: 'inherit',
                    boxShadow: '0 4px 16px rgba(99,102,241,0.4)',
                  }}>
                    {cvLoading ? 'Converting…' : 'Convert to coins'}
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* ── My Network ── */}
        {!loading && totalCount > 0 && (
          <>
            <h2 className={styles.sectionTitle}>My Network</h2>
            <div style={{
              borderRadius: 18,
              background: dm ? 'rgba(14,16,28,0.92)' : '#ffffff',
              border: `1px solid ${dm ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)'}`,
              overflow: 'hidden',
              boxShadow: dm ? '0 12px 40px rgba(0,0,0,0.45)' : '0 4px 20px rgba(0,0,0,0.06)',
            }}>
              <button
                onClick={toggleNetworkDetail}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '16px 18px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 38, height: 38, borderRadius: 11, flexShrink: 0,
                    background: dm ? 'rgba(129,140,248,0.12)' : 'rgba(99,102,241,0.08)',
                    border: '1px solid rgba(99,102,241,0.2)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    <Users size={18} color="#818cf8" />
                  </div>
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: text }}>{totalCount} referred {totalCount === 1 ? 'person' : 'people'}</div>
                    {networkDetail?.summary && (
                      <div style={{ fontSize: 11, color: sub, marginTop: 2 }}>
                        Total commission: <span style={{ fontWeight: 800, color: gold }}>{fmtINR(networkDetail.summary.totalCommissionINR)}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div style={{
                  width: 28, height: 28, borderRadius: 8,
                  background: dm ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
                  border: `1px solid ${border}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 16, color: sub,
                  transform: networkDetailOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                  transition: 'transform 0.2s',
                }}>›</div>
              </button>
              {networkDetailOpen && (
                <div style={{ borderTop: `1px solid ${border}` }}>
                  {networkDetailLoading ? (
                    <div style={{ padding: '20px 16px', textAlign: 'center', color: sub, fontSize: 12 }}>Loading…</div>
                  ) : networkDetailError ? (
                    <div style={{ padding: '20px 18px', textAlign: 'center', fontSize: 12, color: sub }}>
                      Couldn't load your network.{' '}
                      <button onClick={fetchNetworkDetail}
                        style={{ background: 'none', border: 'none', color: gold, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12 }}>
                        Retry
                      </button>
                    </div>
                  ) : networkDetail?.members?.length > 0 ? (
                    <>
                      <div style={{
                        display: 'grid', gridTemplateColumns: 'minmax(0,1.5fr) repeat(3, minmax(0,1fr))', columnGap: 6,
                        padding: '9px 18px',
                        background: dm ? 'rgba(255,255,255,0.025)' : '#f8fafc',
                        borderBottom: `1px solid ${border}`,
                      }}>
                        {['User', 'Spent', 'Earned', 'My Cut'].map((h, i) => (
                          <div key={h} style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: muted, textAlign: i === 0 ? 'left' : 'center' }}>{h}</div>
                        ))}
                      </div>
                      {networkDetail.members.map((m, i) => (
                        <div key={i} style={{
                          display: 'grid', gridTemplateColumns: 'minmax(0,1.5fr) repeat(3, minmax(0,1fr))', columnGap: 6,
                          padding: '12px 18px',
                          borderBottom: i < networkDetail.members.length - 1 ? `1px solid ${border}` : 'none',
                          alignItems: 'center',
                        }}>
                          <div>
                            <div style={{ fontSize: 12.5, fontWeight: 600, color: text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.label}</div>
                            <div style={{ fontSize: 10.5, color: sub, marginTop: 1 }}>{m.role === 'earner' ? '🎀 Companion' : '💬 Payer'}</div>
                          </div>
                          <div style={{ textAlign: 'center', fontSize: 11.5, fontWeight: 700, color: m.coinsPurchasedINR > 0 ? '#fbbf24' : muted }}>
                            {m.coinsPurchasedINR > 0 ? fmtK(m.coinsPurchasedINR) : '—'}
                          </div>
                          <div style={{ textAlign: 'center', fontSize: 11.5, fontWeight: 700, color: m.earningsINR > 0 ? '#a78bfa' : muted }}>
                            {m.earningsINR > 0 ? fmtK(m.earningsINR) : '—'}
                          </div>
                          <div style={{ textAlign: 'center', fontSize: 12, fontWeight: 800, color: m.myCommissionINR > 0 ? '#10b981' : muted }}>
                            {m.myCommissionINR > 0 ? fmtINR(m.myCommissionINR) : '—'}
                          </div>
                        </div>
                      ))}
                      {networkDetail.summary && (
                        <div style={{
                          display: 'grid', gridTemplateColumns: 'minmax(0,1.5fr) repeat(3, minmax(0,1fr))', columnGap: 6,
                          padding: '11px 18px',
                          borderTop: `1px solid ${border}`,
                          background: dm ? 'rgba(251,191,36,0.04)' : 'rgba(251,191,36,0.04)',
                        }}>
                          <div style={{ fontSize: 11.5, fontWeight: 800, color: gold }}>Total</div>
                          <div style={{ gridColumn: '2 / 4' }} />
                          <div style={{ textAlign: 'center', fontSize: 13, fontWeight: 900, color: gold }}>
                            {fmtINR(networkDetail.summary.totalCommissionINR)}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div style={{ padding: '20px 18px', textAlign: 'center', color: sub, fontSize: 12 }}>
                      No commission generated yet. Your referred users haven't spent or earned.
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* ── 4. Commission levels ── */}
        {!loading && (
          <>
            <h2 className={styles.sectionTitle}>Commission levels</h2>
            {currentTier && currentTier.minINR > 0 && (() => {
              const curPotential = Math.round(currentTier.minINR * currentTier.rate / 100);
              const ts2 = TIER_STYLE[currentTier.tier] ?? TIER_STYLE[0];
              return curPotential > 0 ? (
                <div style={{
                  marginBottom: 12,
                  borderRadius: 16,
                  padding: '16px 18px',
                  background: dm
                    ? `linear-gradient(135deg,${ts2.color}1e,rgba(14,16,28,0.9))`
                    : `linear-gradient(135deg,${ts2.color}12,#ffffff)`,
                  border: `1.5px solid ${ts2.color}40`,
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  boxShadow: `0 6px 24px ${ts2.glow.replace('0.3','0.15')}`,
                }}>
                  <div>
                    <div style={{ fontSize: 10, fontWeight: 700, color: ts2.color, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 4, opacity: 0.85 }}>
                      Your {currentTier.name} tier potential
                    </div>
                    <div style={{ fontSize: 11.5, color: sub }}>
                      At this tier's minimum referral network
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 14 }}>
                    <div style={{
                      fontSize: 28, fontWeight: 900, letterSpacing: '-0.05em', lineHeight: 1,
                      color: ts2.color,
                      textShadow: dm ? `0 0 20px ${ts2.glow}` : 'none',
                    }}>
                      {fmtK(curPotential)}
                    </div>
                    <div style={{ fontSize: 9, fontWeight: 700, color: ts2.color, opacity: 0.7, textTransform: 'uppercase', letterSpacing: '0.09em' }}>
                      per month
                    </div>
                  </div>
                </div>
              ) : null;
            })()}
            <div
              ref={tiersScrollRef}
              className="tiers-scroll"
              style={{
                display: 'flex', gap: 10,
                overflowX: 'auto', scrollSnapType: 'x mandatory',
                WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none',
                paddingBottom: 4, marginLeft: -2, paddingLeft: 2,
              }}
            >
              {tiers.map((t) => {
                const ts2          = TIER_STYLE[t.tier] ?? TIER_STYLE[0];
                const TierIconComp = TIER_ICON_COMPS[t.tier] ?? TIER_ICON_COMPS[0];
                const isCurrent    = currentTier ? t.tier === currentTier.tier : t.tier === 0;
                const isUnlocked   = currentTier ? t.tier <= currentTier.tier : t.tier === 0;
                const isNextTier   = effectiveNextTier ? t.tier === effectiveNextTier.tier : false;
                const potential    = t.minINR > 0 ? Math.round(t.minINR * t.rate / 100) : null;
                return (
                  <div
                    key={t.tier}
                    ref={isCurrent ? currentTierCardRef : null}
                    style={{
                      borderRadius: 20,
                      minWidth: 155, flexShrink: 0,
                      scrollSnapAlign: 'start',
                      background: isCurrent
                        ? (dm
                          ? `linear-gradient(145deg,${ts2.color}28,${ts2.color}10,rgba(14,16,28,0.95))`
                          : `linear-gradient(145deg,${ts2.color}1c,${ts2.color}0a,#ffffff)`)
                        : (isUnlocked
                          ? (dm ? `linear-gradient(145deg,${ts2.color}12,rgba(14,16,28,0.9))` : `linear-gradient(145deg,${ts2.color}0c,#ffffff)`)
                          : (dm ? 'rgba(14,16,28,0.7)' : 'rgba(248,250,252,0.8)')),
                      border: `${isCurrent ? '2px' : '1.5px'} solid ${
                        isCurrent
                          ? ts2.color + '65'
                          : (isUnlocked ? ts2.color + '30' : (dm ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'))
                      }`,
                      padding: '18px 13px 16px',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center',
                      position: 'relative',
                      opacity: !isUnlocked && !isCurrent && !isNextTier ? 0.4 : 1,
                      boxShadow: isCurrent
                        ? `0 12px 36px ${ts2.glow}, 0 0 0 1px ${ts2.color}18`
                        : (isUnlocked ? `0 4px 18px ${ts2.color}14` : 'none'),
                      transition: 'all 0.25s',
                      animation: isCurrent ? 'refer-tier-pulse 4s ease-in-out infinite' : 'none',
                    }}>
                    {isCurrent && (
                      <div style={{
                        position: 'absolute', top: 0, right: 0,
                        background: `linear-gradient(135deg,${ts2.color},${ts2.color}cc)`,
                        color: '#fff',
                        fontSize: 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.07em',
                        padding: '4px 9px', borderRadius: '0 16px 0 9px',
                      }}>You</div>
                    )}
                    {isNextTier && !isCurrent && (
                      <div style={{
                        position: 'absolute', top: 0, right: 0,
                        background: 'linear-gradient(135deg,#ca8a04,#fbbf24)', color: '#fff',
                        fontSize: 7.5, fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.07em',
                        padding: '4px 9px', borderRadius: '0 16px 0 9px',
                      }}>Next</div>
                    )}

                    <div style={{
                      width: 54, height: 54, borderRadius: 16, marginBottom: 10, flexShrink: 0,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: isCurrent
                        ? `linear-gradient(135deg,${ts2.color},${ts2.color}cc)`
                        : `linear-gradient(135deg,${ts2.color}28,${ts2.color}12)`,
                      border: `2px solid ${isCurrent ? ts2.color : ts2.color + '45'}`,
                      boxShadow: isCurrent
                        ? `0 8px 24px ${ts2.glow}, 0 0 0 4px ${ts2.color}18`
                        : `0 4px 14px ${ts2.color}18`,
                    }}>
                      <TierIconComp
                        size={25}
                        color={isCurrent ? '#fff' : ts2.color}
                        strokeWidth={isCurrent ? 2.2 : 1.9}
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 6 }}>
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: isCurrent ? ts2.color : (isUnlocked ? text : muted) }}>
                        {t.name}
                      </span>
                      {isUnlocked && !isCurrent && <Unlock size={9} color="#818cf8" strokeWidth={2.5} />}
                      {!isUnlocked && !isNextTier && <Lock size={9} color={muted} strokeWidth={2.5} />}
                    </div>

                    <div style={{
                      fontSize: 26, fontWeight: 900, letterSpacing: '-0.05em', lineHeight: 1,
                      color: isCurrent ? ts2.color : (isUnlocked ? ts2.color : muted),
                      marginBottom: 2,
                      textShadow: isCurrent && dm ? `0 0 20px ${ts2.glow}` : 'none',
                    }}>
                      {t.rate}%
                    </div>
                    <div style={{ fontSize: 8.5, color: muted, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 9 }}>
                      commission
                    </div>

                    <div style={{ width: '100%', height: 1, background: isCurrent ? `${ts2.color}25` : (dm ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'), marginBottom: 9 }} />

                    {t.minReferrals > 0 ? (
                      <div style={{ fontSize: 9.5, fontWeight: 600, color: isUnlocked ? '#818cf8' : sub, lineHeight: 1.5, whiteSpace: 'pre-line' }}>
                        {isUnlocked ? '✓ Unlocked' : `${t.minReferrals} refs\n${fmtK(t.minINR)} net`}
                      </div>
                    ) : (
                      <div style={{ fontSize: 9.5, fontWeight: 700, color: '#818cf8' }}>Default</div>
                    )}

                    {potential && (
                      <div style={{
                        marginTop: 9,
                        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
                        background: isCurrent
                          ? `${ts2.color}14`
                          : (isUnlocked ? 'rgba(251,191,36,0.08)' : 'transparent'),
                        borderRadius: 11,
                        padding: isCurrent || isUnlocked ? '7px 10px 6px' : '0',
                        border: isCurrent
                          ? `1px solid ${ts2.color}28`
                          : (isUnlocked ? '1px solid rgba(251,191,36,0.2)' : 'none'),
                        minWidth: 56,
                      }}>
                        <span style={{
                          fontSize: isCurrent ? 16 : 12.5, fontWeight: 900,
                          letterSpacing: '-0.03em', lineHeight: 1,
                          color: isCurrent ? ts2.color : (isUnlocked ? gold : muted),
                        }}>
                          {fmtK(potential)}
                        </span>
                        <span style={{
                          fontSize: 7.5, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase',
                          color: isCurrent ? ts2.color : (isUnlocked ? gold : muted), opacity: 0.72,
                        }}>
                          /month
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p style={{ margin: '9px 0 0', fontSize: 10.5, color: muted, lineHeight: 1.6 }}>
              💡 Monthly estimate at each tier's minimum network threshold. Earner income + payer spend both count toward your commission.
            </p>
          </>
        )}

        {/* ── How it works ── */}
        <h2 className={styles.sectionTitle}>How it works</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {[
            {
              Icon: UserPlus, num: 1,
              grad: 'linear-gradient(135deg,#6366f1,#818cf8)',
              glow: 'rgba(99,102,241,0.35)',
              accentBg: dm ? 'rgba(99,102,241,0.08)' : 'rgba(99,102,241,0.05)',
              accentBorder: dm ? 'rgba(99,102,241,0.20)' : 'rgba(99,102,241,0.15)',
              stepGrad: 'linear-gradient(135deg,#6366f1,#818cf8)',
              title: 'Share your invite code',
              desc: 'Your friend gets 50 coins on signup. You start earning commission on everything they do from day one.',
            },
            {
              Icon: Activity, num: 2,
              grad: 'linear-gradient(135deg,#ca8a04,#fbbf24)',
              glow: 'rgba(202,138,4,0.35)',
              accentBg: dm ? 'rgba(202,138,4,0.08)' : 'rgba(245,158,11,0.05)',
              accentBorder: dm ? 'rgba(202,138,4,0.22)' : 'rgba(245,158,11,0.18)',
              stepGrad: 'linear-gradient(135deg,#ca8a04,#fbbf24)',
              title: 'They join and go active',
              desc: 'Companions make money from calls and chats. Payers spend coins. Both generate commission for you.',
            },
            {
              Icon: TrendingUp, num: 3,
              grad: 'linear-gradient(135deg,#059669,#10b981)',
              glow: 'rgba(5,150,105,0.35)',
              accentBg: dm ? 'rgba(5,150,105,0.08)' : 'rgba(16,185,129,0.05)',
              accentBorder: dm ? 'rgba(5,150,105,0.22)' : 'rgba(16,185,129,0.18)',
              stepGrad: 'linear-gradient(135deg,#059669,#10b981)',
              title: `You earn ${currentTier?.rate ?? 3}% — and it only grows`,
              desc: 'Refer more people to unlock higher rates — up to 8%. The same network earns you more as you level up.',
            },
          ].map((step) => (
            <div key={step.title} style={{
              display: 'flex', alignItems: 'flex-start', gap: 16,
              padding: '18px 18px',
              borderRadius: 20,
              background: dm
                ? `linear-gradient(145deg,${step.accentBg.replace('rgba','rgba').replace('0.08','0.1')},rgba(14,16,28,0.9))`
                : `linear-gradient(145deg,${step.accentBg},#ffffff)`,
              border: `1.5px solid ${step.accentBorder}`,
              boxShadow: dm
                ? `0 8px 28px rgba(0,0,0,0.35), 0 0 0 1px rgba(255,255,255,0.02)`
                : `0 4px 20px ${step.glow.replace('0.35', '0.08')}`,
              position: 'relative', overflow: 'hidden',
            }}>
              <div aria-hidden style={{
                position: 'absolute', top: -24, right: -24,
                width: 90, height: 90, borderRadius: '50%',
                background: step.glow.replace('0.35', '0.06'),
                pointerEvents: 'none',
              }} />
              <div style={{
                width: 48, height: 48, borderRadius: 15, flexShrink: 0,
                background: step.grad,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: `0 6px 20px ${step.glow}`,
              }}>
                <step.Icon size={22} color="#fff" strokeWidth={2} />
              </div>
              <div style={{ paddingTop: 2, flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 7 }}>
                  <span style={{
                    fontSize: 9, fontWeight: 900, color: '#fff',
                    background: step.stepGrad,
                    padding: '3px 9px', borderRadius: 999,
                    letterSpacing: '0.08em', textTransform: 'uppercase',
                    boxShadow: `0 2px 8px ${step.glow.replace('0.35', '0.40')}`,
                  }}>
                    Step {step.num}
                  </span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 800, color: text, marginBottom: 5, letterSpacing: '-0.25px' }}>{step.title}</div>
                <div style={{ fontSize: 12, color: sub, lineHeight: 1.55 }}>{step.desc}</div>
              </div>
            </div>
          ))}
        </div>

        {/* ── Earning potential banner ── */}
        <div style={{
          borderRadius: 16,
          background: dm
            ? 'linear-gradient(135deg, rgba(16,24,8,0.95) 0%, rgba(10,18,4,0.95) 100%)'
            : 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)',
          border: `1.5px solid ${dm ? 'rgba(34,197,94,0.28)' : 'rgba(34,197,94,0.35)'}`,
          padding: '18px 18px 14px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 900, color: dm ? '#4ade80' : '#15803d', letterSpacing: '-0.3px' }}>
                Earn up to 8% commission
              </div>
              <div style={{ fontSize: 11, color: dm ? 'rgba(74,222,128,0.65)' : '#166534', marginTop: 2 }}>
                on every coin purchase your referrals make
              </div>
            </div>
            <div style={{
              background: dm ? 'rgba(251,191,36,0.12)' : 'rgba(251,191,36,0.15)',
              border: `1px solid ${dm ? 'rgba(251,191,36,0.35)' : 'rgba(217,119,6,0.30)'}`,
              borderRadius: 10, padding: '6px 10px', textAlign: 'center',
            }}>
              <div style={{ fontSize: 17, fontWeight: 900, color: dm ? '#fbbf24' : '#d97706', letterSpacing: '-0.5px', lineHeight: 1 }}>₹24,000+</div>
              <div style={{ fontSize: 9, fontWeight: 700, color: dm ? 'rgba(251,191,36,0.60)' : '#b45309', marginTop: 2, letterSpacing: '0.04em', textTransform: 'uppercase' }}>potential/yr</div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
            {[
              { name: 'Starter',  refs: 0,   rate: '3%', monthly: '₹250',   color: '#94a3b8' },
              { name: 'Bronze',   refs: 3,   rate: '4%', monthly: '₹700',   color: '#f59e0b' },
              { name: 'Silver',   refs: 5,   rate: '5%', monthly: '₹1,500', color: '#94a3b8' },
              { name: 'Gold',     refs: 25,  rate: '6%', monthly: '₹4,500', color: '#f59e0b' },
              { name: 'Diamond',  refs: 100, rate: '8%', monthly: '₹10k+',  color: '#818cf8' },
            ].map(tier => (
              <div key={tier.name} style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '7px 10px', borderRadius: 9,
                background: dm ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.65)',
                border: `1px solid ${dm ? 'rgba(255,255,255,0.07)' : 'rgba(34,197,94,0.12)'}`,
              }}>
                <div style={{
                  width: 7, height: 7, borderRadius: '50%',
                  background: tier.color, flexShrink: 0,
                  boxShadow: `0 0 6px ${tier.color}88`,
                }} />
                <div style={{ flex: 1, fontSize: 11.5, fontWeight: 700, color: dm ? 'rgba(255,255,255,0.80)' : '#1e293b' }}>
                  {tier.name}
                  <span style={{ fontWeight: 500, color: dm ? 'rgba(255,255,255,0.38)' : '#64748b', marginLeft: 4 }}>
                    · {tier.refs === 0 ? 'start here' : `${tier.refs}+ referrals`}
                  </span>
                </div>
                <div style={{ fontSize: 11, fontWeight: 800, color: dm ? '#4ade80' : '#16a34a' }}>{tier.monthly}/mo</div>
                <div style={{
                  fontSize: 10, fontWeight: 900,
                  background: dm ? 'rgba(34,197,94,0.15)' : 'rgba(34,197,94,0.12)',
                  color: dm ? '#4ade80' : '#15803d',
                  padding: '2px 6px', borderRadius: 5,
                  minWidth: 30, textAlign: 'center',
                }}>{tier.rate}</div>
              </div>
            ))}
          </div>

          <div style={{
            padding: '10px 12px', borderRadius: 10,
            background: dm ? 'rgba(34,197,94,0.08)' : 'rgba(34,197,94,0.10)',
            border: `1px dashed ${dm ? 'rgba(34,197,94,0.25)' : 'rgba(34,197,94,0.30)'}`,
            display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <TrendingUp size={14} color={dm ? '#4ade80' : '#16a34a'} strokeWidth={2.5} />
            <div style={{ fontSize: 11, color: dm ? 'rgba(255,255,255,0.65)' : '#334155', lineHeight: 1.5 }}>
              <span style={{ fontWeight: 700, color: dm ? '#4ade80' : '#15803d' }}>Example:</span>{' '}
              10 friends each spend ₹299/mo → you earn{' '}
              <span style={{ fontWeight: 800, color: dm ? '#4ade80' : '#15803d' }}>₹120–₹239/mo</span> passively
            </div>
          </div>
        </div>

        {/* ── Tagline strip ── */}
        <div style={{
          borderRadius: 20,
          background: dm
            ? 'linear-gradient(135deg,rgba(202,138,4,0.14),rgba(14,16,28,0.9))'
            : 'linear-gradient(135deg,rgba(251,191,36,0.10),rgba(255,255,255,0.98))',
          border: '1.5px solid rgba(251,191,36,0.25)',
          padding: '16px 18px',
          display: 'flex', alignItems: 'center', gap: 16,
          boxShadow: dm
            ? '0 8px 28px rgba(0,0,0,0.4), 0 0 0 1px rgba(251,191,36,0.06)'
            : '0 4px 20px rgba(202,138,4,0.10)',
        }}>
          <div style={{
            width: 48, height: 48, borderRadius: 14, flexShrink: 0,
            background: 'linear-gradient(135deg,#ca8a04,#fbbf24)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 6px 20px rgba(202,138,4,0.5)',
            fontSize: 24,
          }}>
            🎁
          </div>
          <div>
            <p style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 900, color: tc, letterSpacing: '-0.3px' }}>
              {isEarner ? 'Track your referral earnings' : 'Invite friends. Explore referral rewards.'}
            </p>
            <p style={{ margin: 0, fontSize: 12, color: sub, lineHeight: 1.5 }}>
              {isEarner
                ? <>Earnings depend on <span style={{ fontWeight: 800, color: gold }}>eligible referral activity</span> and the applicable program rules.</>
                : 'Review your eligible balance, redemption options, and any minimums before continuing.'
              }
            </p>
          </div>
        </div>

        {/* Partial fetch error notice */}
        {!loading && referral && (fetchErrors.network || fetchErrors.balance) && (
          <div style={{
            padding: '11px 15px', borderRadius: 13, marginBottom: 4,
            background: dm ? 'rgba(245,158,11,0.08)' : 'rgba(245,158,11,0.07)',
            border: '1px solid rgba(245,158,11,0.22)',
            fontSize: 12, color: gold, fontWeight: 600,
            display: 'flex', alignItems: 'center', gap: 9,
          }}>
            <span>⚠</span>
            <span style={{ flex: 1 }}>Some data couldn't be loaded, so stats may be incomplete.</span>
            <button onClick={loadAll}
              style={{ padding: '5px 12px', borderRadius: 8, border: '1px solid rgba(245,158,11,0.35)', background: 'transparent', color: gold, fontSize: 11.5,
                fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0 }}>
              Retry
            </button>
          </div>
        )}

      </div>
    </div>
  );
}
