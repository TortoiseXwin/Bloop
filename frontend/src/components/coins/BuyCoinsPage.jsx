import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCoins } from '../../context/CoinsContext';
import { useTheme } from '../../context/ThemeContext';
import { coinsAPI, referralAPI } from '../../api';
import {
  ShieldCheck, CreditCard, Zap, Gift, ChevronRight, HelpCircle, RefreshCw,
  Clock, MessageCircle, ExternalLink, Copy, Share2, Check, ArrowDownToLine,
  Users, IndianRupee, Sun, Moon, TrendingUp,
} from 'lucide-react';
import CoinIcon from '../shared/CoinIcon';
import { useCoinPurchase } from '../../hooks/useCoinPurchase';

/* ── buyCoinsTheme ─────────────────────────────────────────────── */
export const FALLBACK_PACKS = [
  { id: 'coins_030',   coins: 30,    price_inr: 25,    originalInr: 35,    discountPct: 29, fresher:   true },
  { id: 'coins_200',   coins: 200,   price_inr: 83,    originalInr: 119,   discountPct: 30 },
  { id: 'coins_500',   coins: 500,   price_inr: 155,   originalInr: 221,   discountPct: 30 },
  { id: 'coins_1000',  coins: 1000,  price_inr: 299,   originalInr: 499,   discountPct: 40, popular:   true },
  { id: 'coins_2300',  coins: 2300,  price_inr: 599,   originalInr: 856,   discountPct: 30, upsell:    true },
  { id: 'coins_5000',  coins: 5000,  price_inr: 1199,  originalInr: 1713,  discountPct: 30, bestValue: true },
  { id: 'coins_10000', coins: 10000, price_inr: 2199,  originalInr: 3427,  discountPct: null, whale:   true },
  { id: 'coins_27000', coins: 27000, price_inr: 5799,  originalInr: 9999,  discountPct: null, whale:   true },
  { id: 'coins_55000', coins: 55000, price_inr: 11499, originalInr: 19999, discountPct: null, whale:   true },
];

function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).catch(() => legacyCopy(text));
  return Promise.resolve(legacyCopy(text));
}

function legacyCopy(text) {
  try {
    const el = document.createElement('textarea');
    el.value = text; el.style.cssText = 'position:fixed;top:-9999px;left:-9999px';
    document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el);
  } catch (_) {}
}

const COUPONS_ENABLED = false;

function fmtRupee(n) { return '₹' + n.toLocaleString('en-IN'); }

function makeTheme(dark) {
  return dark ? {
    pageBg:           '#0d0d0d',
    sectionBg:        '#111111',
    cardBg:           '#1a1a1a',
    border:           'rgba(255,255,255,0.08)',
    borderSubtle:     'rgba(255,255,255,0.06)',
    text:             '#ffffff',
    textSec:          'rgba(255,255,255,0.65)',
    textMuted:        'rgba(255,255,255,0.38)',
    handle:           'rgba(255,255,255,0.10)',
    couponWrapBg:     'rgba(255,255,255,0.05)',
    couponWrapBorder: 'rgba(255,255,255,0.10)',
    inputBg:          'rgba(255,255,255,0.06)',
    inputBorder:      'rgba(255,255,255,0.16)',
    inputColor:       '#ffffff',
    rateBg:           'rgba(255,255,255,0.04)',
    rateBorder:       'rgba(255,255,255,0.07)',
    rateText:         'rgba(255,255,255,0.72)',
    trustBg:          '#1a1a1a',
    helpBg:           '#1a1a1a',
    helpDivider:      'rgba(255,255,255,0.06)',
    helpText:         '#ffffff',
    helpAnswer:       'rgba(255,255,255,0.45)',
    helpChevron:      'rgba(255,255,255,0.35)',
    refCardBg:        '#1a1a1a',
    refCodeBg:        'rgba(255,255,255,0.05)',
    refCodeBorder:    'rgba(255,255,255,0.10)',
    walletBg:         'linear-gradient(140deg, rgba(34,197,94,0.08), rgba(34,197,94,0.03))',
    walletBorder:     'rgba(34,197,94,0.25)',
    walletText:       '#ffffff',
    walletTextSec:    'rgba(255,255,255,0.50)',
    walletAmtColor:   '#f1f5f9',
    refUsesBg:        'rgba(99,102,241,0.07)',
    refUsesBorder:    'rgba(99,102,241,0.16)',
    coinIcoBg_default: 'radial-gradient(circle, rgba(109,40,217,0.08), rgba(109,40,217,0.02))',
  } : {
    pageBg:           '#fdfaf6',
    sectionBg:        '#ffffff',
    cardBg:           '#ffffff',
    border:           '#e2e8f0',
    borderSubtle:     '#f1f5f9',
    text:             '#0f172a',
    textSec:          '#475569',
    textMuted:        '#94a3b8',
    handle:           'rgba(0,0,0,0.10)',
    couponWrapBg:     '#ffffff',
    couponWrapBorder: '#e2e8f0',
    inputBg:          '#f8fafc',
    inputBorder:      '#cbd5e1',
    inputColor:       '#0f172a',
    rateBg:           '#ffffff',
    rateBorder:       '#e2e8f0',
    rateText:         '#64748b',
    trustBg:          '#ffffff',
    helpBg:           '#ffffff',
    helpDivider:      '#f1f5f9',
    helpText:         '#0f172a',
    helpAnswer:       '#64748b',
    helpChevron:      '#94a3b8',
    refCardBg:        '#ffffff',
    refCodeBg:        '#f8fafc',
    refCodeBorder:    '#e2e8f0',
    walletBg:         'linear-gradient(140deg, rgba(34,197,94,0.06), #fafff9)',
    walletBorder:     'rgba(34,197,94,0.30)',
    walletText:       '#0f172a',
    walletTextSec:    '#64748b',
    walletAmtColor:   '#0f172a',
    refUsesBg:        'rgba(99,102,241,0.06)',
    refUsesBorder:    'rgba(99,102,241,0.18)',
    coinIcoBg_default: 'radial-gradient(circle, rgba(241,245,249,1), rgba(226,232,240,1))',
  };
}

/* ── packStyles ────────────────────────────────────────────────── */
function packStyle(pack, dark) {
  const darkBase   = '#161616';
  const darkFoot   = 'rgba(255,255,255,0.045)';
  const darkFootB  = '1px solid rgba(255,255,255,0.08)';
  const darkOrig   = 'rgba(163,230,53,0.82)';
  const darkOrigBg = 'rgba(20,30,8,0.70)';
  const darkOrigBdr = '1px solid rgba(163,230,53,0.28)';
  const darkCoinIco = 'radial-gradient(circle at 35% 35%, rgba(255,255,255,0.13), rgba(255,255,255,0.04))';

  if (dark) {
    if (pack.popular) return {
      cardBorder:   '2px solid #f59e0b',
      cardShadow:   '0 8px 32px rgba(245,158,11,0.30), 0 2px 8px rgba(0,0,0,0.60)',
      hoverShadow:  '0 18px 48px rgba(245,158,11,0.44)',
      bodyBg:       'radial-gradient(ellipse at top, #2a1c00 0%, #161616 70%)',
      footerBg:     'rgba(251,191,36,0.09)',
      footerBorder: '1px solid rgba(251,191,36,0.20)',
      priceColor:   '#fef3c7',
      origColor:    'rgba(163,230,53,0.82)',
      origPillBg:   'rgba(20,30,8,0.75)',
      origPillBdr:  '1px solid rgba(163,230,53,0.30)',
      coinCountCol: '#fcd34d',
      coinLabelCol: '#fbbf24',
      badgeBg:      '#fbbf24',
      badgeColor:   '#78350f',
      spinBorder:   '#fbbf24',
      coinIcoBg:    darkCoinIco,
      glowAnim:     'buyCoins-glowGold 2.8s ease-in-out infinite',
      pricePillBg:  '#ffffff',
      pricePillColor: '#d97706',
    };
    if (pack.upsell) return {
      cardBorder:   '1.5px solid rgba(139,92,246,0.55)',
      cardShadow:   '0 4px 20px rgba(0,0,0,0.55)',
      hoverShadow:  '0 12px 36px rgba(0,0,0,0.68)',
      bodyBg:       darkBase,
      footerBg:     darkFoot,
      footerBorder: darkFootB,
      priceColor:   '#e9d5ff',
      origColor:    darkOrig,
      origPillBg:   'rgba(10,6,22,0.75)',
      origPillBdr:  darkOrigBdr,
      coinCountCol: '#c4b5fd',
      coinLabelCol: '#a78bfa',
      badgeBg:      '#7c3aed',
      badgeColor:   '#ede9fe',
      spinBorder:   '#a78bfa',
      coinIcoBg:    darkCoinIco,
      glowAnim:     'none',
      pricePillBg:  '#ffffff',
      pricePillColor: '#7c3aed',
    };
    if (pack.bestValue) return {
      cardBorder:   '1.5px solid rgba(34,197,94,0.50)',
      cardShadow:   '0 4px 20px rgba(0,0,0,0.55)',
      hoverShadow:  '0 12px 36px rgba(0,0,0,0.68)',
      bodyBg:       darkBase,
      footerBg:     darkFoot,
      footerBorder: darkFootB,
      priceColor:   '#bbf7d0',
      origColor:    darkOrig,
      origPillBg:   'rgba(5,18,10,0.75)',
      origPillBdr:  darkOrigBdr,
      coinCountCol: '#4ade80',
      coinLabelCol: '#22c55e',
      badgeBg:      '#22c55e',
      badgeColor:   '#14532d',
      spinBorder:   '#4ade80',
      coinIcoBg:    darkCoinIco,
      glowAnim:     'none',
      pricePillBg:  '#ffffff',
      pricePillColor: '#16a34a',
    };
    if (pack.whale) return {
      cardBorder:   '1.5px solid rgba(59,130,246,0.50)',
      cardShadow:   '0 4px 20px rgba(0,0,0,0.55)',
      hoverShadow:  '0 12px 36px rgba(0,0,0,0.68)',
      bodyBg:       darkBase,
      footerBg:     darkFoot,
      footerBorder: darkFootB,
      priceColor:   '#bfdbfe',
      origColor:    darkOrig,
      origPillBg:   'rgba(4,8,20,0.75)',
      origPillBdr:  darkOrigBdr,
      coinCountCol: '#93c5fd',
      coinLabelCol: '#60a5fa',
      badgeBg:      '#3b82f6',
      badgeColor:   '#ffffff',
      spinBorder:   '#60a5fa',
      coinIcoBg:    darkCoinIco,
      glowAnim:     'none',
      pricePillBg:  '#ffffff',
      pricePillColor: '#2563eb',
    };
    if (pack.fresher) return {
      cardBorder:   '1.5px solid rgba(251,146,60,0.40)',
      cardShadow:   '0 4px 18px rgba(0,0,0,0.52)',
      hoverShadow:  '0 10px 30px rgba(0,0,0,0.65)',
      bodyBg:       darkBase,
      footerBg:     darkFoot,
      footerBorder: darkFootB,
      priceColor:   '#fed7aa',
      origColor:    darkOrig,
      origPillBg:   'rgba(20,10,4,0.75)',
      origPillBdr:  darkOrigBdr,
      coinCountCol: '#fb923c',
      coinLabelCol: '#f97316',
      badgeBg:      'rgba(251,146,60,0.20)',
      badgeColor:   '#fed7aa',
      spinBorder:   '#fb923c',
      coinIcoBg:    darkCoinIco,
      glowAnim:     'none',
      pricePillBg:  '#ffffff',
      pricePillColor: '#ea580c',
    };
    return {
      cardBorder:   '1.5px solid rgba(255,255,255,0.12)',
      cardShadow:   '0 4px 16px rgba(0,0,0,0.48)',
      hoverShadow:  '0 10px 30px rgba(0,0,0,0.62)',
      bodyBg:       darkBase,
      footerBg:     darkFoot,
      footerBorder: darkFootB,
      priceColor:   '#e2e8f0',
      origColor:    darkOrig,
      origPillBg:   darkOrigBg,
      origPillBdr:  darkOrigBdr,
      coinCountCol: '#94a3b8',
      coinLabelCol: '#64748b',
      badgeBg:      'rgba(255,255,255,0.12)',
      badgeColor:   '#ffffff',
      spinBorder:   'rgba(255,255,255,0.55)',
      coinIcoBg:    darkCoinIco,
      glowAnim:     'none',
      pricePillBg:  '#ffffff',
      pricePillColor: '#475569',
    };
  }

  const lIco = 'radial-gradient(circle at 35% 35%, rgba(255,255,255,0.13), rgba(255,255,255,0.04))';
  if (pack.popular) return {
    cardBorder:   '2px solid #f59e0b',
    cardShadow:   '0 6px 28px rgba(245,158,11,0.30), 0 2px 8px rgba(0,0,0,0.18)',
    hoverShadow:  '0 16px 48px rgba(245,158,11,0.44)',
    bodyBg:       'radial-gradient(ellipse at top, #2a1c00 0%, #161410 70%)',
    footerBg:     'rgba(251,191,36,0.11)',
    footerBorder: '1px solid rgba(251,191,36,0.22)',
    priceColor:   '#fef3c7',
    origColor:    'rgba(163,230,53,0.82)',
    origPillBg:   'rgba(20,30,8,0.75)',
    origPillBdr:  '1px solid rgba(163,230,53,0.30)',
    coinCountCol: '#fcd34d',
    coinLabelCol: '#fbbf24',
    badgeBg:      '#fbbf24',
    badgeColor:   '#78350f',
    spinBorder:   '#fbbf24',
    coinIcoBg:    lIco,
    glowAnim:     'buyCoins-glowGold 2.8s ease-in-out infinite',
    pricePillBg:  '#ffffff',
    pricePillColor: '#d97706',
  };
  if (pack.upsell) return {
    cardBorder:   '1.5px solid rgba(139,92,246,0.60)',
    cardShadow:   '0 4px 22px rgba(124,58,237,0.22), 0 2px 6px rgba(0,0,0,0.16)',
    hoverShadow:  '0 12px 38px rgba(124,58,237,0.38)',
    bodyBg:       '#161220',
    footerBg:     'rgba(124,58,237,0.12)',
    footerBorder: '1px solid rgba(139,92,246,0.28)',
    priceColor:   '#e9d5ff',
    origColor:    'rgba(163,230,53,0.82)',
    origPillBg:   'rgba(10,6,22,0.75)',
    origPillBdr:  '1px solid rgba(163,230,53,0.28)',
    coinCountCol: '#c4b5fd',
    coinLabelCol: '#a78bfa',
    badgeBg:      '#7c3aed',
    badgeColor:   '#ede9fe',
    spinBorder:   '#a78bfa',
    coinIcoBg:    lIco,
    glowAnim:     'none',
    pricePillBg:  '#ffffff',
    pricePillColor: '#7c3aed',
  };
  if (pack.bestValue) return {
    cardBorder:   '1.5px solid rgba(34,197,94,0.55)',
    cardShadow:   '0 4px 22px rgba(34,197,94,0.18), 0 2px 6px rgba(0,0,0,0.16)',
    hoverShadow:  '0 12px 38px rgba(34,197,94,0.32)',
    bodyBg:       '#0e1a12',
    footerBg:     'rgba(34,197,94,0.10)',
    footerBorder: '1px solid rgba(34,197,94,0.28)',
    priceColor:   '#bbf7d0',
    origColor:    'rgba(163,230,53,0.82)',
    origPillBg:   'rgba(5,18,10,0.75)',
    origPillBdr:  '1px solid rgba(163,230,53,0.28)',
    coinCountCol: '#4ade80',
    coinLabelCol: '#22c55e',
    badgeBg:      '#22c55e',
    badgeColor:   '#14532d',
    spinBorder:   '#4ade80',
    coinIcoBg:    lIco,
    glowAnim:     'none',
    pricePillBg:  '#ffffff',
    pricePillColor: '#16a34a',
  };
  if (pack.whale) return {
    cardBorder:   '1.5px solid rgba(59,130,246,0.55)',
    cardShadow:   '0 4px 22px rgba(59,130,246,0.20), 0 2px 6px rgba(0,0,0,0.16)',
    hoverShadow:  '0 12px 38px rgba(59,130,246,0.34)',
    bodyBg:       '#0c1220',
    footerBg:     'rgba(59,130,246,0.10)',
    footerBorder: '1px solid rgba(59,130,246,0.28)',
    priceColor:   '#bfdbfe',
    origColor:    'rgba(163,230,53,0.82)',
    origPillBg:   'rgba(4,8,20,0.75)',
    origPillBdr:  '1px solid rgba(163,230,53,0.28)',
    coinCountCol: '#93c5fd',
    coinLabelCol: '#60a5fa',
    badgeBg:      '#3b82f6',
    badgeColor:   '#ffffff',
    spinBorder:   '#60a5fa',
    coinIcoBg:    lIco,
    glowAnim:     'none',
    pricePillBg:  '#ffffff',
    pricePillColor: '#2563eb',
  };
  if (pack.fresher) return {
    cardBorder:   '1.5px solid rgba(251,146,60,0.50)',
    cardShadow:   '0 3px 18px rgba(249,115,22,0.18), 0 2px 6px rgba(0,0,0,0.14)',
    hoverShadow:  '0 10px 32px rgba(249,115,22,0.28)',
    bodyBg:       '#1a1008',
    footerBg:     'rgba(251,146,60,0.09)',
    footerBorder: '1px solid rgba(251,146,60,0.22)',
    priceColor:   '#fed7aa',
    origColor:    'rgba(163,230,53,0.82)',
    origPillBg:   'rgba(20,10,4,0.75)',
    origPillBdr:  '1px solid rgba(163,230,53,0.28)',
    coinCountCol: '#fb923c',
    coinLabelCol: '#f97316',
    badgeBg:      'rgba(251,146,60,0.22)',
    badgeColor:   '#fed7aa',
    spinBorder:   '#fb923c',
    coinIcoBg:    lIco,
    glowAnim:     'none',
    pricePillBg:  '#ffffff',
    pricePillColor: '#ea580c',
  };
  return {
    cardBorder:   '1.5px solid rgba(255,255,255,0.10)',
    cardShadow:   '0 3px 16px rgba(0,0,0,0.22), 0 1px 4px rgba(0,0,0,0.12)',
    hoverShadow:  '0 10px 30px rgba(0,0,0,0.32)',
    bodyBg:       '#1c1c1e',
    footerBg:     'rgba(255,255,255,0.045)',
    footerBorder: '1px solid rgba(255,255,255,0.08)',
    priceColor:   '#e2e8f0',
    origColor:    'rgba(163,230,53,0.82)',
    origPillBg:   darkOrigBg,
    origPillBdr:  darkOrigBdr,
    coinCountCol: '#94a3b8',
    coinLabelCol: '#64748b',
    badgeBg:      'rgba(255,255,255,0.12)',
    badgeColor:   '#ffffff',
    spinBorder:   'rgba(255,255,255,0.55)',
    coinIcoBg:    lIco,
    glowAnim:     'none',
    pricePillBg:  '#ffffff',
    pricePillBdr: 'none',
    pricePillColor: '#475569',
  };
}

const COMMON_BODY = 'radial-gradient(120% 90% at 50% 0%, #2f3542 0%, #1b1f29 55%, #11141b 100%)';

const TIER_BY_ID = {
  coins_030:   { text: 'Starter',    bg: 'linear-gradient(90deg,#fb923c,#ea580c)', color: '#431407', label: '#fb923c' },
  coins_200:   { text: 'Basic',      bg: 'linear-gradient(90deg,#fb923c,#ea580c)', color: '#431407', label: '#fb923c' },
  coins_500:   { text: 'Plus',       bg: 'linear-gradient(90deg,#fb923c,#ea580c)', color: '#431407', label: '#fb923c' },
  coins_1000:  { text: 'Popular',    bg: 'linear-gradient(90deg,#fbbf24,#f59e0b)', color: '#451a03', label: '#fbbf24' },
  coins_2300:  { text: 'Great deal', bg: 'linear-gradient(90deg,#8b5cf6,#6d28d9)', color: '#f5f3ff', label: '#a78bfa' },
  coins_5000:  { text: 'Best value', bg: 'linear-gradient(90deg,#4ade80,#16a34a)', color: '#052e16', label: '#4ade80' },
  coins_10000: { text: 'Elite',      bg: 'linear-gradient(90deg,#60a5fa,#2563eb)', color: '#eff6ff', label: '#60a5fa' },
  coins_27000: { text: 'Elite+',     bg: 'linear-gradient(90deg,#818cf8,#4338ca)', color: '#eef2ff', label: '#818cf8' },
  coins_55000: { text: 'Legend',     bg: 'linear-gradient(90deg,#f3f4f6,#9ca3af)', color: '#111827', label: '#e5e7eb' },
};

function tierBody(pack) {
  const t = TIER_BY_ID[pack.id]
    || (pack.popular ? TIER_BY_ID.coins_1000 : pack.upsell ? TIER_BY_ID.coins_2300 : pack.bestValue ? TIER_BY_ID.coins_5000
      : pack.whale ? TIER_BY_ID.coins_10000 : pack.fresher ? TIER_BY_ID.coins_030
      : { text: '', bg: 'transparent', color: 'transparent', label: '#94a3b8' });
  return { bg: COMMON_BODY, coin: '#f8fafc', label: t.label, tag: t.text ? { text: t.text, bg: t.bg, color: t.color } : null };
}

/* ── PackCard ──────────────────────────────────────────────────── */
function PackCard({ pack, onBuy, purchasing, dark, index = 0 }) {
  const isBuying = purchasing === pack.id;
  const disabled = !!purchasing;
  const ps       = { ...packStyle(pack, dark) };
  const tb       = tierBody(pack);
  ps.bodyBg = `radial-gradient(90% 55% at 50% 0%, ${tb.label}24 0%, transparent 70%), ${tb.bg}`;
  ps.coinCountCol = tb.coin; ps.coinLabelCol = tb.label;
  ps.cardBorder = pack.popular ? `1.5px solid ${tb.label}c0` : '1px solid rgba(255,255,255,0.10)';
  ps.cardShadow = pack.popular
    ? `0 10px 28px ${tb.label}2e, 0 6px 20px rgba(0,0,0,0.45)`
    : (dark ? '0 6px 20px rgba(0,0,0,0.45)' : '0 6px 18px rgba(15,23,42,0.16)');
  ps.hoverShadow = dark ? '0 14px 32px rgba(0,0,0,0.55)' : '0 14px 30px rgba(15,23,42,0.24)';

  const priceFontSize = pack.price_inr >= 10000 ? 17 : pack.price_inr >= 1000 ? 19 : 21;
  const savings = pack.originalInr && pack.originalInr > pack.price_inr ? pack.originalInr - pack.price_inr : 0;
  const choose = () => { if (!disabled) onBuy(pack); };
  const [pressed, setPressed] = useState(false);
  const discountPct = pack.discountPct || (savings > 0 ? Math.round((savings / pack.originalInr) * 100) : null);
  const coinFontSize  = pack.coins >= 10000 ? 20 : pack.coins >= 1000 ? 24 : 28;
  const [hover, setHover] = useState(false);
  const lift = hover && !disabled;
  const baseScale = pack.popular ? 1.03 : 1;

  return (
    <div style={{
      display: 'flex', position: 'relative', zIndex: pack.popular ? 2 : undefined,
      animation: `buyCoins-enter 0.42s cubic-bezier(0.34,1.4,0.64,1) ${index * 0.07}s both`,
    }}>
      <div
        role="button"
        aria-label={`Buy ${pack.coins.toLocaleString()} coins for ${fmtRupee(pack.price_inr)}`}
        aria-busy={isBuying}
        aria-disabled={disabled}
        tabIndex={disabled ? -1 : 0}
        onClick={choose}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } }}
        className="bc-pack"
        onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(true); }}
        onPointerLeave={() => { setHover(false); setPressed(false); }}
        onPointerDown={() => { if (!disabled) setPressed(true); }}
        onPointerUp={() => setPressed(false)}
        onPointerCancel={() => setPressed(false)}
        style={{
          flex: 1,
          borderRadius: 18,
          border: ps.cardBorder,
          background: ps.bodyBg,
          overflow: 'hidden',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          cursor: disabled ? 'not-allowed' : 'pointer',
          opacity: disabled && !isBuying ? 0.60 : 1,
          transition: pressed ? 'transform 0.08s ease, box-shadow 0.08s ease' : 'transform 0.18s ease, box-shadow 0.18s ease',
          boxShadow: isBuying
            ? `0 0 0 2px ${dark ? '#0d0d0d' : '#fdfaf6'}, 0 0 0 4.5px ${tb.label}, ${ps.cardShadow}`
            : (lift ? ps.hoverShadow : ps.cardShadow),
          userSelect: 'none',
          WebkitTapHighlightColor: 'transparent',
          touchAction: 'manipulation',
          animation: pack.bestValue && !lift && !isBuying ? 'bc-glowGreen 2.8s ease-in-out infinite' : 'none',
          transform: pressed
            ? `scale(${baseScale - 0.04})`
            : lift ? `translateY(-4px) scale(${baseScale + 0.02})` : `scale(${baseScale})`,
        }}
      >
        {pack.popular && (
          <div aria-hidden className="bc-anim" style={{
            position: 'absolute', inset: 0, zIndex: 3, pointerEvents: 'none',
            background: 'linear-gradient(110deg, transparent 35%, rgba(255,236,179,0.16) 50%, transparent 65%)',
            backgroundSize: '250% 100%',
            animation: 'bc-sheen 3.6s ease-in-out infinite',
          }} />
        )}

        <div style={{
          position: 'relative', zIndex: 2, flexShrink: 0, height: 26,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: tb.tag ? `linear-gradient(90deg, ${tb.label}14 0%, ${tb.label}2e 50%, ${tb.label}14 100%)` : 'transparent',
          borderBottom: tb.tag ? `1px solid ${tb.label}40` : '1px solid transparent',
          color: tb.label,
          fontSize: 9.5, fontWeight: 800, letterSpacing: '0.14em', textTransform: 'uppercase', whiteSpace: 'nowrap',
        }}>
          {tb.tag ? tb.tag.text : ''}
        </div>

        {isBuying && (
          <div aria-hidden style={{
            position: 'absolute', inset: 0, zIndex: 5,
            background: 'rgba(8,10,14,0.72)', backdropFilter: 'blur(2px)', WebkitBackdropFilter: 'blur(2px)',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
          }}>
            <div style={{
              width: 26, height: 26,
              border: '3px solid rgba(255,255,255,0.16)',
              borderTopColor: tb.label,
              borderRadius: '50%',
              animation: 'buyCoins-spin 0.7s linear infinite',
            }} />
            <span style={{ fontSize: 11, fontWeight: 800, color: '#fff', letterSpacing: '0.02em' }}>Opening…</span>
          </div>
        )}

        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          padding: '30px 8px 30px', flex: 1,
          position: 'relative', zIndex: 1,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, maxWidth: '100%' }}>
            <span className={pack.bestValue ? 'bc-anim' : undefined} style={{
              display: 'flex', flexShrink: 0,
              ...(pack.bestValue ? { animation: 'bc-coinFlip 4s ease-in-out infinite', transformStyle: 'preserve-3d' } : {}),
            }}>
              <CoinIcon size={Math.round(coinFontSize * 0.82)} />
            </span>
            <span style={{
              fontSize: coinFontSize, fontWeight: 800, color: ps.coinCountCol,
              letterSpacing: '-0.5px', lineHeight: 1, fontFamily: 'var(--font-heading)',
              fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
            }}>
              {pack.coins.toLocaleString('en-IN')}
            </span>
          </div>
        </div>

        <div style={{
          background: 'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.03) 100%)',
          borderTop: '1px solid rgba(255,255,255,0.09)',
          padding: '14px 6px 15px',
          position: 'relative', zIndex: 1,
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 7,
        }}>
          <div style={{
            fontSize: priceFontSize, fontWeight: 800, color: '#f5c66b',
            fontFamily: 'var(--font-heading)', letterSpacing: '-0.4px', lineHeight: 1,
            fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
          }}>
            {fmtRupee(pack.price_inr)}
          </div>
          <div style={{
            height: 13, lineHeight: '13px', whiteSpace: 'nowrap',
            display: 'flex', alignItems: 'center', gap: 5,
            fontSize: 10.5, fontWeight: 600,
            visibility: savings > 0 ? 'visible' : 'hidden',
          }}>
            <span style={{ color: 'rgba(226,232,240,0.45)', textDecoration: 'line-through', textDecorationColor: 'rgba(226,232,240,0.45)' }}>
              {pack.originalInr ? fmtRupee(pack.originalInr) : '–'}
            </span>
            <span style={{ color: '#6ee7b7', fontWeight: 700 }}>{discountPct || 0}% off</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function PackRow({ packs, onBuy, purchasing, dark, rowOffset = 0 }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 10 }}>
      {packs.map((pack, i) => (
        <PackCard key={pack.id} pack={pack} onBuy={onBuy} purchasing={purchasing} dark={dark} index={rowOffset + i} />
      ))}
    </div>
  );
}

/* ── HelpItem ──────────────────────────────────────────────────── */
function HelpItem({ icon: Icon, color, question, answer, action, actionLabel, isLast, t }) {
  const [open, setOpen] = useState(false);
  const active = !!action && open;
  return (
    <div style={{
      borderBottom: isLast ? 'none' : `1px solid ${t.helpDivider}`,
      background: active ? `${color}09` : 'transparent',
      transition: 'background 0.18s',
    }}>
      <button
        onClick={() => action ? action() : setOpen(o => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 14,
          padding: '15px 18px',
          background: 'none', border: 'none', cursor: 'pointer',
          fontFamily: 'inherit', textAlign: 'left',
        }}
      >
        <div style={{
          width: 38, height: 38, borderRadius: 11, flexShrink: 0,
          background: active ? `${color}22` : `${color}14`,
          border: `1.5px solid ${color}${active ? '40' : '22'}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.18s',
          boxShadow: active ? `0 2px 8px ${color}30` : 'none',
        }}>
          <Icon size={17} color={color} />
        </div>
        <span style={{ flex: 1, fontSize: 13.5, fontWeight: 700, color: active ? color : t.helpText, transition: 'color 0.18s' }}>{question}</span>
        {action
          ? <ExternalLink size={14} color={t.helpChevron} />
          : <ChevronRight size={15} color={active ? color : t.helpChevron} style={{ transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 0.22s cubic-bezier(0.34,1.4,0.64,1)' }} />
        }
      </button>
      {!action && open && (
        <div style={{ padding: '2px 18px 16px 70px', fontSize: 13, color: t.helpAnswer, lineHeight: 1.65, letterSpacing: '0.01em' }}>
          {answer}
        </div>
      )}
      {action && actionLabel && (
        <div style={{ padding: '0 18px 13px 70px', fontSize: 12.5, color, fontWeight: 600, letterSpacing: '0.01em' }}>
          {actionLabel}
        </div>
      )}
    </div>
  );
}

/* ── Main page ─────────────────────────────────────────────────── */
export default function BuyCoinsPage() {
  const { balance, promoBalance, totalBalance, refreshBalance } = useCoins();
  const { darkMode, toggleDarkMode } = useTheme();
  const navigate = useNavigate();
  const dark = darkMode;
  const t = makeTheme(dark);

  const [packs, setPacks] = useState(FALLBACK_PACKS);
  const { buyPack: purchasePack, purchasing } = useCoinPurchase();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [coupon, setCoupon] = useState('');
  const [couponMsg, setCouponMsg] = useState(null);
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  const currentUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
  const isGuest = currentUser?.account_type === 'guest' || !!currentUser?.is_guest;
  const userGender = (currentUser?.gender || '').toLowerCase();
  const isPlayer = userGender === 'male' || userGender === 'man';

  const [referralCode, setReferralCode] = useState(null);
  const [referralUses, setReferralUses] = useState(0);
  const [referralLoading, setReferralLoading] = useState(true);
  const [codeCopied, setCodeCopied] = useState(false);
  const [inviteCopied, setInviteCopied] = useState(false);

  const [payerRefBalance, setPayerRefBalance] = useState(null);
  const [showRefWithdraw, setShowRefWithdraw] = useState(false);
  const [showRefConvert, setShowRefConvert] = useState(false);
  const [pwdAmount, setPwdAmount] = useState('');
  const [pwdUpi, setPwdUpi] = useState('');
  const [pwdBank, setPwdBank] = useState('');
  const [pwdIfsc, setPwdIfsc] = useState('');
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdMsg, setPwdMsg] = useState(null);
  const [cvPackId, setCvPackId] = useState('');
  const [cvLoading, setCvLoading] = useState(false);
  const [cvMsg, setCvMsg] = useState(null);

  useEffect(() => {
    coinsAPI.getPacks().then(r => {
      if (r?.data?.packs?.length) setPacks(r.data.packs);
    }).catch(() => {});
  }, []);

  const maxDiscountPct = packs.reduce((m, p) => {
    const pct = p.originalInr > p.price_inr ? Math.round(((p.originalInr - p.price_inr) / p.originalInr) * 100) : 0;
    return Math.max(m, pct);
  }, 0);

  // A pack lower down may be tapped, but the result banner sits above the grid - bring it into view.
  const msgRef = useRef(null);
  useEffect(() => {
    if ((error || success) && msgRef.current) msgRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error, success]);

  const buyPack = async (pack) => {
    if (isGuest) { window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required')); return; }
    setError(''); setSuccess('');
    try {
      const { status } = await purchasePack(pack);
      if (status === 'paid') setSuccess(`${pack.coins.toLocaleString()} coins added to your wallet!`);
      else if (status === 'pending') setSuccess('Finish payment in the new tab. Your coins will appear here once it completes.');
    } catch (e) {
      setError(e.message);
    }
  };

  const applyCoupon = async () => {
    if (!coupon.trim()) return;
    setApplyingCoupon(true);
    setCouponMsg(null);
    await new Promise(r => setTimeout(r, 800));
    setCouponMsg({ type: 'error', text: 'Invalid or expired coupon code.' });
    setApplyingCoupon(false);
  };

  useEffect(() => {
    const fetches = [referralAPI.getMyCode()];
    if (isPlayer) fetches.push(referralAPI.getPayerBalance());
    Promise.allSettled(fetches).then(([codeRes, balRes]) => {
      if (codeRes.status === 'fulfilled') {
        setReferralCode(codeRes.value.data?.code ?? null);
        setReferralUses(codeRes.value.data?.uses ?? 0);
      }
      if (balRes?.status === 'fulfilled') setPayerRefBalance(balRes.value.data?.balanceINR ?? 0);
    }).finally(() => setReferralLoading(false));
  }, [isPlayer]);

  const handleCopyCode = () => {
    if (!referralCode) return;
    copyToClipboard(referralCode);
    setCodeCopied(true);
    setTimeout(() => setCodeCopied(false), 2000);
  };

  const handleShareInvite = () => {
    if (!referralCode) return;
    const inviteUrl = `${window.location.origin}?ref=${referralCode}`;
    const msg = `Join me on Bloop! You'll get 50 coins on signup 🎁 ${inviteUrl}`;
    if (navigator.share) navigator.share({ title: 'Join me on Bloop', text: msg, url: inviteUrl }).catch(() => {});
    else { copyToClipboard(inviteUrl); setInviteCopied(true); setTimeout(() => setInviteCopied(false), 2500); }
  };

  const handlePayerWithdraw = async (e) => {
    e.preventDefault();
    setPwdLoading(true); setPwdMsg(null);
    try {
      const body = { amount: parseFloat(pwdAmount) };
      if (pwdUpi.trim()) body.upi_id = pwdUpi.trim();
      else { body.bank_account = pwdBank.trim(); body.ifsc_code = pwdIfsc.trim().toUpperCase(); }
      const res = await referralAPI.payerWithdraw(body);
      setPayerRefBalance(res.data?.remainingBalanceINR ?? 0);
      setPwdMsg({ ok: true, text: res.data?.message || 'Withdrawal submitted.' });
      setPwdAmount(''); setPwdUpi(''); setPwdBank(''); setPwdIfsc('');
    } catch (err) {
      setPwdMsg({ ok: false, text: err?.response?.data?.error || 'Withdrawal failed. Try again.' });
    } finally { setPwdLoading(false); }
  };

  const handleConvertToCoins = async (e) => {
    e.preventDefault();
    if (!cvPackId) { setCvMsg({ ok: false, text: 'Select a coin pack to convert to.' }); return; }
    setCvLoading(true); setCvMsg(null);
    try {
      const res = await referralAPI.payerConvertToCoins(cvPackId);
      setPayerRefBalance(res.data?.remainingBalanceINR ?? 0);
      setCvMsg({ ok: true, text: `Done! ${res.data?.coinsAdded} coins added to your wallet.` });
      setCvPackId('');
      refreshBalance?.();
    } catch (err) {
      setCvMsg({ ok: false, text: err?.response?.data?.error || 'Conversion failed. Try again.' });
    } finally { setCvLoading(false); }
  };

  const inputStyle = {
    width: '100%', padding: '10px 12px', borderRadius: 9,
    border: `1px solid ${t.inputBorder}`,
    background: t.inputBg,
    color: t.inputColor,
    fontSize: 13, fontFamily: 'inherit', outline: 'none',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ maxWidth: 520, margin: '0 auto', minHeight: '100vh', background: t.pageBg }}>
      {/* — Balance pill + theme toggle — */}
      <div style={{ padding: 'calc(env(safe-area-inset-top, 0px) + 14px) 18px 16px', position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{
          display: 'inline-flex', alignItems: 'center',
          padding: '6px 12px', borderRadius: 999, gap: 5,
          border: dark ? '1px solid rgba(251,191,36,0.28)' : '1.5px solid rgba(180,83,9,0.28)',
          background: dark ? 'rgba(251,191,36,0.08)' : 'rgba(251,191,36,0.14)',
          boxShadow: dark ? 'none' : '0 1px 0px rgba(180,83,9,0.10)',
        }}>
          <CoinIcon size={16} />
          <span style={{ fontSize: 13, fontWeight: 800, fontFamily: 'var(--font-heading)', color: dark ? '#fcd34d' : '#92400e', minWidth: 20, textAlign: 'right' }}>
            {(isPlayer ? balance : totalBalance).toLocaleString()}
          </span>
          <span style={{ fontSize: 11, fontWeight: 700, color: dark ? 'rgba(253,211,77,0.65)' : '#b45309', marginLeft: 1 }}>coins</span>
        </div>

        {/* Dark / Light toggle */}
        <button
          onClick={toggleDarkMode}
          aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
          style={{
            display: 'flex', alignItems: 'center', gap: 5,
            padding: '6px 12px', borderRadius: 999,
            border: `1px solid ${dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)'}`,
            background: dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)',
            color: dark ? 'rgba(255,255,255,0.70)' : 'rgba(0,0,0,0.50)',
            fontSize: 11.5, fontWeight: 700,
            cursor: 'pointer', fontFamily: 'inherit',
            transition: 'background 0.18s, border-color 0.18s',
            flexShrink: 0,
          }}
        >
          {dark ? <Sun size={13} /> : <Moon size={13} />}
          {dark ? 'Light' : 'Dark'}
        </button>
      </div>

      {isPlayer && promoBalance > 0 && (
        <div style={{ padding: '0 18px 16px', color: t.helpAnswer, fontSize: 13 }}>
          <strong>{promoBalance.toLocaleString()} promotional coins</strong>
          <span> - spent first on calls, separate from paid coins.</span>
        </div>
      )}

      {/* — Coupon field — hidden until a real redeem endpoint exists; applyCoupon is a
          stub that rejects every code. Flip COUPONS_ENABLED once the backend is wired. */}
      {COUPONS_ENABLED && !isGuest && <div style={{ padding: '0 18px 14px', position: 'relative', zIndex: 1 }}>
        <div style={{
          display: 'flex', gap: 8,
          background: t.couponWrapBg,
          border: `1px solid ${t.couponWrapBorder}`,
          borderRadius: 14,
          padding: '10px 10px',
          boxShadow: dark ? 'none' : '0 1px 4px rgba(0,0,0,0.04)',
        }}>
          <input
            value={coupon}
            onChange={e => { setCoupon(e.target.value.toUpperCase()); setCouponMsg(null); }}
            onKeyDown={e => { if (e.key === 'Enter') applyCoupon(); }}
            placeholder="Have a coupon? Enter code"
            maxLength={20}
            style={{
              flex: 1, padding: '9px 12px',
              borderRadius: 9,
              border: `1.5px solid ${t.inputBorder}`,
              background: t.inputBg,
              color: t.inputColor,
              fontSize: 12, fontWeight: 700,
              fontFamily: 'inherit',
              letterSpacing: '0.06em',
              outline: 'none',
            }}
          />
          <button
            onClick={applyCoupon}
            disabled={applyingCoupon || !coupon.trim()}
            style={{
              padding: '9px 16px',
              borderRadius: 9, border: 'none',
              background: coupon.trim()
                ? 'linear-gradient(135deg,#fbbf24,#f59e0b)'
                : dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
              color: coupon.trim() ? '#78350f' : t.textMuted,
              fontSize: 12, fontWeight: 800,
              cursor: coupon.trim() && !applyingCoupon ? 'pointer' : 'not-allowed',
              fontFamily: 'inherit',
              transition: 'all 0.15s',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {applyingCoupon ? '…' : 'Apply'}
          </button>
        </div>
        {couponMsg && (
          <div style={{ marginTop: 7, fontSize: 11.5, fontWeight: 600, paddingLeft: 4, color: couponMsg.type === 'success' ? '#059669' : '#dc2626' }}>
            {couponMsg.text}
          </div>
        )}
      </div>}

      {/* — Pack grid — */}
      <div style={{ padding: '0 18px', position: 'relative', zIndex: 1 }}>
        <div ref={msgRef} />
        {error && (
          <div role="alert" style={{
            padding: '10px 14px', borderRadius: 10, marginBottom: 12,
            background: dark ? 'rgba(239,68,68,0.12)' : '#fef2f2',
            border: dark ? '1px solid rgba(239,68,68,0.25)' : '1px solid #fecaca',
            color: dark ? '#fca5a5' : '#dc2626',
            fontSize: 13, fontWeight: 600,
          }}>
            {error}
          </div>
        )}
        {success && (
          <div style={{
            padding: '10px 14px', borderRadius: 10, marginBottom: 12,
            background: dark ? 'rgba(16,185,129,0.12)' : '#f0fdfa',
            border: dark ? '1px solid rgba(16,185,129,0.25)' : '1px solid #b6f7d0',
            color: dark ? '#6ee7b7' : '#15803d',
            fontSize: 13, fontWeight: 600,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
          }}>
            <span>{success}</span>
            <button
              onClick={() => navigate('/')}
              style={{
                padding: '5px 12px', borderRadius: 7, border: 'none',
                background: dark ? 'rgba(16,185,129,0.25)' : 'rgba(16,185,129,0.15)',
                color: dark ? '#6ee7b7' : '#15803d',
                fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit',
              }}
            >
              Start a call →
            </button>
          </div>
        )}

        {/* Guest sign-up prompt */}
        {isGuest && (
          <div style={{
            margin: '0 0 14px',
            borderRadius: 14,
            background: dark ? 'rgba(99,102,241,0.10)' : 'rgba(99,102,241,0.07)',
            border: `1px solid ${dark ? 'rgba(99,102,241,0.28)' : 'rgba(99,102,241,0.22)'}`,
            padding: '14px 16px',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
          }}>
            <div style={{ fontSize: 12.5, color: dark ? '#a5b4fc' : '#4f46e5', fontWeight: 600, lineHeight: 1.5 }}>
              Sign up to purchase coins and never lose your balance.
            </div>
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required'))}
              style={{
                flexShrink: 0, padding: '8px 14px', borderRadius: 10, border: 'none',
                background: 'linear-gradient(135deg, #7c3aed, #a855f7)',
                color: '#fff', fontSize: 12, fontWeight: 800,
                cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
              }}
            >
              Sign up
            </button>
          </div>
        )}

        {(() => {
          const ROW1 = packs.slice(0, 3);
          const ROW2 = packs.slice(3, 6);
          const ROW3 = packs.slice(6);
          return (
            <div role="group" aria-label="Coin packs">
              <PackRow packs={ROW1} onBuy={buyPack} purchasing={purchasing} dark={dark} rowOffset={0} />
              {ROW2.length > 0 && <div style={{ marginTop: 12 }}><PackRow packs={ROW2} onBuy={buyPack} purchasing={purchasing} dark={dark} rowOffset={3} /></div>}
              {ROW3.length > 0 && <div style={{ marginTop: 12 }}><PackRow packs={ROW3} onBuy={buyPack} purchasing={purchasing} dark={dark} rowOffset={6} /></div>}
            </div>
          );
        })()}
      </div>

      {/* — Rate note — */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
        margin: '14px 18px 0',
        position: 'relative', zIndex: 1,
      }}>
        {[
          { icon: '⏳', label: 'Valid 90 days' },
          // Computed from the live catalogue so it can't drift from the ribbons on the cards.
          { icon: '%', label: `Up to ${maxDiscountPct}% off` },
          { icon: '✓', label: 'One-time payment' },
        ].map(({ icon, label }) => (
          <div key={label} style={{
            display: 'inline-flex', alignItems: 'center', gap: 5,
            padding: '5px 10px',
            background: dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)',
            border: `1px solid ${t.rateBorder}`,
            borderRadius: 20,
          }}>
            <span style={{ fontSize: 9, fontWeight: 900, color: '#f59e0b', lineHeight: 1 }}>{icon}</span>
            <span style={{ fontSize: 10.5, fontWeight: 600, color: t.rateText }}>{label}</span>
          </div>
        ))}
      </div>

      {/* — Bottom section — */}
      <div style={{
        marginTop: 24,
        borderRadius: '28px 28px 0 0',
        background: t.sectionBg,
        borderTop: `1px solid ${t.border}`,
        paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 36px)',
        boxShadow: dark ? 'none' : '0 -4px 24px rgba(0,0,0,0.04)',
      }}>
        {/* Handle bar */}
        <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10, paddingBottom: 4 }}>
          <div style={{ width: 36, height: 5, borderRadius: 3, background: t.handle }} />
        </div>

        <div style={{ padding: '14px 18px 0' }}>
          {/* — Trust strip — */}
          <div style={{
            display: 'flex',
            padding: '16px 0',
            background: t.trustBg,
            border: `1px solid ${t.border}`,
            borderRadius: 16,
            marginBottom: 24,
          }}>
            {[
              { Icon: ShieldCheck, label: 'Payment checkout', color: '#16a34a' },
              { Icon: CreditCard, label: 'UPI · Cards', color: '#2563eb' },
              { Icon: Zap, label: 'Instant Credit', color: '#b45309' },
            ].map(({ Icon, label, color }, i) => (
              <div key={label} style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6,
                flex: 1,
                ...(i > 0 ? { borderLeft: `1px solid ${t.borderSubtle}` } : {}),
              }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 11,
                  background: `${color}14`,
                  border: `1.5px solid ${color}28`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: `0 3px 10px ${color}14`,
                }}>
                  <Icon size={16} color={color} aria-hidden="true" />
                </div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: t.textSec, letterSpacing: '0.01em' }}>{label}</span>
              </div>
            ))}
          </div>

          {/* NOTE: screenshot reads `{isGuest && <>` here, but the logic implies `!isGuest` */}
          {!isGuest && <>{/* — Earn Free Coins — */}
          <h2 style={{
            margin: '0 0 14px', fontSize: 18, fontWeight: 900,
            color: t.text, letterSpacing: '-0.5px',
            fontFamily: 'var(--font-heading)',
          }}>
            Refer &amp; Earn
          </h2>

          {/* — Earning potential banner — */}
          <div style={{
            borderRadius: 16,
            background: dark
              ? 'linear-gradient(135deg, rgba(16,24,8,0.95) 0%, rgba(18,18,4,0.95) 100%)'
              : 'linear-gradient(135deg, #f0fdf4 0%, #dcfce7 100%)',
            border: `1.5px solid ${dark ? 'rgba(34,197,94,0.28)' : 'rgba(34,197,94,0.35)'}`,
            padding: '18px 18px 14px',
            marginBottom: 10,
          }}>
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 900, color: dark ? '#4ade80' : '#15803d', letterSpacing: '-0.3px' }}>
                  Earn up to 8% commission
                </div>
                <div style={{ fontSize: 11, color: dark ? 'rgba(74,222,128,0.65)' : '#166534', marginTop: 2 }}>
                  on every coin purchase your referrals make
                </div>
              </div>
              <div style={{
                background: dark ? 'rgba(34,197,94,0.15)' : 'rgba(34,197,94,0.12)',
                border: `1px solid ${dark ? 'rgba(34,197,94,0.30)' : 'rgba(34,197,94,0.25)'}`,
                borderRadius: 10, padding: '6px 10px', textAlign: 'center',
              }}>
                <div style={{ fontSize: 17, fontWeight: 900, color: dark ? '#4ade80' : '#16a34a', letterSpacing: '-0.5px', lineHeight: 1 }}>₹24k+</div>
                <div style={{ fontSize: 9, fontWeight: 700, color: dark ? 'rgba(74,222,128,0.55)' : '#15803d', marginTop: 2, letterSpacing: '0.04em', textTransform: 'uppercase' }}>potential/yr</div>
              </div>
            </div>

            {/* Tier ladder */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
              {[
                { name: 'Starter', refs: 0,   rate: '3%', monthly: '₹250',    color: '#94a3b8' },
                { name: 'Bronze',  refs: 3,   rate: '4%', monthly: '₹700',    color: '#f59e0b' },
                { name: 'Silver',  refs: 5,   rate: '5%', monthly: '₹1,500',  color: '#94a3b8' },
                { name: 'Gold',    refs: 25,  rate: '6%', monthly: '₹4,500',  color: '#f59e0b' },
                { name: 'Diamond', refs: 100, rate: '8%', monthly: '₹10k+',   color: '#818cf8' },
              ].map((tier, i) => (
                <div key={tier.name} style={{
                  display: 'flex', alignItems: 'center', gap: 8,
                  padding: '7px 10px', borderRadius: 9,
                  background: dark ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.65)',
                  border: `1px solid ${dark ? 'rgba(255,255,255,0.07)' : 'rgba(34,197,94,0.12)'}`,
                }}>
                  <div style={{
                    width: 7, height: 7, borderRadius: '50%',
                    background: tier.color, flexShrink: 0,
                    boxShadow: `0 0 6px ${tier.color}88`,
                  }} />
                  <div style={{ flex: 1, fontSize: 11.5, fontWeight: 700, color: dark ? 'rgba(255,255,255,0.80)' : '#1e293b' }}>
                    {tier.name}
                    <span style={{ fontWeight: 500, color: dark ? 'rgba(255,255,255,0.38)' : '#64748b', marginLeft: 4 }}>
                      {tier.refs === 0 ? 'start here' : `${tier.refs}+ referrals`}
                    </span>
                  </div>
                  <div style={{ fontSize: 11, fontWeight: 800, color: dark ? '#4ade80' : '#16a34a' }}>{tier.monthly}/mo</div>
                  <div style={{
                    fontSize: 10, fontWeight: 900,
                    color: dark ? '#4ade80' : '#15803d',
                    background: dark ? 'rgba(34,197,94,0.15)' : 'rgba(34,197,94,0.12)',
                    padding: '2px 6px', borderRadius: 5,
                    minWidth: 30, textAlign: 'center',
                  }}>{tier.rate}</div>
                </div>
              ))}
            </div>

            {/* Example calculation */}
            <div style={{
              padding: '10px 12px', borderRadius: 10,
              background: dark ? 'rgba(34,197,94,0.08)' : 'rgba(34,197,94,0.10)',
              border: `1px dashed ${dark ? 'rgba(34,197,94,0.25)' : 'rgba(34,197,94,0.30)'}`,
              display: 'flex', alignItems: 'center', gap: 10,
            }}>
              <TrendingUp size={14} color={dark ? '#4ade80' : '#16a34a'} strokeWidth={2.5} />
              <div style={{ fontSize: 11, color: dark ? 'rgba(255,255,255,0.65)' : '#334155', lineHeight: 1.5 }}>
                <span style={{ fontWeight: 700, color: dark ? '#4ade80' : '#15803d' }}>Example:</span>{' '}
                10 friends each spend ₹299/mo → you earn{' '}
                <span style={{ fontWeight: 800, color: dark ? '#4ade80' : '#15803d' }}>₹120–₹239/mo</span> passively
              </div>
            </div>
          </div>

          {/* — Referral section — */}
          <div style={{
            borderRadius: 16,
            background: t.refCardBg,
            border: `1px solid ${t.border}`,
            overflow: 'hidden',
          }}>
            {/* Card header */}
            <div style={{
              padding: '16px 18px 14px',
              display: 'flex', alignItems: 'center', gap: 13,
              borderBottom: `1px solid ${t.borderSubtle}`,
            }}>
              <div style={{
                width: 46, height: 46, borderRadius: 14, flexShrink: 0,
                background: dark ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.08)',
                border: '1.5px solid rgba(99,102,241,0.22)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <Gift size={22} color="#6d28d9" strokeWidth={2} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: t.text, letterSpacing: '-0.2px' }}>Refer a Friend</div>
                <div style={{ fontSize: 11.5, color: t.textMuted, marginTop: 2 }}>You and your friend each get 50 coins</div>
              </div>
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                fontSize: 13, fontWeight: 900, color: '#78350f',
                background: 'linear-gradient(135deg,#fcd34d,#f59e0b)',
                boxShadow: '0 3px 12px rgba(245,158,11,0.30)',
                padding: '5px 10px', borderRadius: 10,
                letterSpacing: '-0.2px',
              }}>
                +50 <CoinIcon size={13} />
              </div>
            </div>

            {/* Code + share */}
            <div style={{ padding: '16px 18px' }}>
              {referralLoading ? (
                <div style={{ height: 58, borderRadius: 12, background: dark ? 'rgba(99,102,241,0.08)' : '#f1f5f9', animation: 'buyCoins-pulse 1.4s ease infinite' }} />
              ) : referralCode ? (
                <>
                  <div style={{
                    display: 'flex', alignItems: 'center',
                    padding: '12px 14px', borderRadius: 12,
                    background: t.refCodeBg,
                    border: `1px solid ${t.refCodeBorder}`,
                    marginBottom: 10,
                  }}>
                    <span style={{
                      flex: 1, fontFamily: 'monospace', fontSize: 18, fontWeight: 900,
                      color: '#f59e0b',
                      letterSpacing: '0.14em',
                    }}>
                      {referralCode}
                    </span>
                    <button
                      onClick={handleCopyCode}
                      style={{
                        padding: '7px 13px', borderRadius: 9, border: 'none',
                        background: codeCopied
                          ? 'rgba(245,158,11,0.12)'
                          : dark ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.08)',
                        color: codeCopied ? '#f59e0b' : '#6366f1',
                        fontSize: 12, fontWeight: 700, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', gap: 4,
                        fontFamily: 'inherit',
                        flexShrink: 0, transition: 'all 0.18s',
                      }}
                    >
                      {codeCopied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}
                    </button>
                  </div>

                  <button
                    onClick={handleShareInvite}
                    style={{
                      width: '100%', padding: '12px 0', borderRadius: 12, border: 'none',
                      background: inviteCopied
                        ? 'linear-gradient(135deg,#f59e0b,#fbbf24)'
                        : 'linear-gradient(135deg,#6366f1,#8b5cf6,#a855f7)',
                      color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                      fontFamily: 'inherit',
                      boxShadow: inviteCopied ? '0 4px 18px rgba(245,158,11,0.30)' : '0 4px 18px rgba(99,102,241,0.30)',
                      transition: 'all 0.25s',
                      letterSpacing: '0.1px',
                    }}
                  >
                    {inviteCopied ? <><Check size={15} /> Invite copied!</> : <><Share2 size={15} /> Share invite</>}
                  </button>

                  {referralUses > 0 && (
                    <div style={{
                      marginTop: 10,
                      display: 'flex', alignItems: 'center', gap: 7,
                      padding: '9px 13px', borderRadius: 10,
                      background: t.refUsesBg,
                      border: `1px solid ${t.refUsesBorder}`,
                    }}>
                      <Users size={13} color="#6366f1" />
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#6366f1' }}>
                        🎉 {referralUses} {referralUses === 1 ? 'friend' : 'friends'} joined
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div style={{ fontSize: 12, color: t.textMuted, textAlign: 'center', padding: '8px 0' }}>
                  Tap <span style={{ color: '#6d28d9', fontWeight: 700 }}>Refer &amp; Earn</span> to get your invite code.
                </div>
              )}
            </div>
          </div>

          {/* — Payer Referral Wallet — */}
          {isPlayer && payerRefBalance !== null && (
            <div style={{
              marginTop: 10,
              borderRadius: 16,
              background: t.walletBg,
              border: t.walletBorder,
              overflow: 'hidden',
            }}>
              <div style={{ padding: '16px 16px 14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#22c55e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                    Referral Wallet
                  </span>
                  <IndianRupee size={15} color="#22c55e" />
                </div>
                <p style={{ margin: '0 0 4px', fontSize: 26, fontWeight: 900, color: t.walletAmtColor, letterSpacing: '-0.02em' }}>
                  {fmtRupee(payerRefBalance)}
                </p>
                <p style={{ margin: '0 0 14px', fontSize: 11, color: t.walletTextSec, lineHeight: 1.5 }}>
                  Earned from your referrals' activity. Withdraw as cash or convert to coins for calls.
                </p>

                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    onClick={() => { setShowRefConvert(o => !o); setShowRefWithdraw(false); setCvMsg(null); }}
                    style={{
                      flex: 1, padding: '11px 0', borderRadius: 12,
                      border: showRefConvert
                        ? '1.5px solid rgba(99,102,241,0.70)'
                        : `1.5px solid ${dark ? 'rgba(99,102,241,0.35)' : 'rgba(99,102,241,0.30)'}`,
                      background: showRefConvert
                        ? 'linear-gradient(135deg,#6366f1,#818cf8)'
                        : dark ? 'rgba(99,102,241,0.12)' : 'rgba(99,102,241,0.08)',
                      color: showRefConvert ? '#ffffff' : '#6366f1',
                      fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                      fontFamily: 'inherit', letterSpacing: '0.01em',
                      boxShadow: showRefConvert ? '0 4px 14px rgba(99,102,241,0.40)' : 'none',
                      transition: 'all 0.18s ease',
                    }}
                  >
                    <CoinIcon size={14} /> Buy Coins
                  </button>
                  <button
                    onClick={() => { setShowRefWithdraw(o => !o); setShowRefConvert(false); setPwdMsg(null); }}
                    style={{
                      flex: 1, padding: '11px 0', borderRadius: 12,
                      border: showRefWithdraw
                        ? '1.5px solid rgba(34,197,94,0.70)'
                        : `1.5px solid ${dark ? 'rgba(34,197,94,0.35)' : 'rgba(34,197,94,0.30)'}`,
                      background: showRefWithdraw
                        ? 'linear-gradient(135deg,#16a34a,#22c55e)'
                        : dark ? 'rgba(34,197,94,0.12)' : 'rgba(34,197,94,0.08)',
                      color: showRefWithdraw ? '#ffffff' : '#16a34a',
                      fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                      fontFamily: 'inherit', letterSpacing: '0.01em',
                      boxShadow: showRefWithdraw ? '0 4px 14px rgba(34,197,94,0.38)' : 'none',
                      transition: 'all 0.18s ease',
                    }}
                  >
                    <ArrowDownToLine size={14} /> Withdraw
                  </button>
                </div>

                {showRefWithdraw && (
                  <form onSubmit={handlePayerWithdraw} style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <input type="number" placeholder="Amount (₹, min ₹100)" value={pwdAmount} onChange={e => setPwdAmount(e.target.value)} style={inputStyle} required min="100" step="1" />
                    <input type="text" placeholder="UPI ID (or leave blank for bank)" value={pwdUpi} onChange={e => setPwdUpi(e.target.value)} style={inputStyle} />
                    {!pwdUpi && <>
                      <input type="text" placeholder="Bank account number" value={pwdBank} onChange={e => setPwdBank(e.target.value)} style={inputStyle} />
                      <input type="text" placeholder="IFSC code" value={pwdIfsc} onChange={e => setPwdIfsc(e.target.value)} style={inputStyle} />
                    </>}
                    {pwdMsg && <p style={{ margin: 0, fontSize: 12, color: pwdMsg.ok ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{pwdMsg.text}</p>}
                    <button type="submit" disabled={pwdLoading} style={{
                      padding: '10px 0', borderRadius: 10, border: 'none',
                      background: '#0f172a', color: '#fff',
                      fontSize: 13, fontWeight: 700,
                      cursor: pwdLoading ? 'default' : 'pointer', opacity: pwdLoading ? 0.7 : 1,
                      fontFamily: 'inherit',
                    }}>
                      {pwdLoading ? 'Submitting…' : 'Submit withdrawal'}
                    </button>
                  </form>
                )}

                {showRefConvert && (
                  <form onSubmit={handleConvertToCoins} style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <select value={cvPackId} onChange={e => setCvPackId(e.target.value)} style={inputStyle} required>
                      <option value="">Choose a coin pack to pay for with your referral balance</option>
                      {packs.filter(p => Number(p.price_inr) <= Number(payerRefBalance || 0)).map(p => (
                        <option key={p.id} value={p.id}>{p.coins.toLocaleString()} coins – ₹{p.price_inr}</option>
                      ))}
                    </select>
                    {!packs.some(p => Number(p.price_inr) <= Number(payerRefBalance || 0)) && (
                      <p style={{ margin: 0, fontSize: 11, color: t.textMuted }}>
                        Your referral balance is below the smallest coin pack.
                      </p>
                    )}
                    {cvMsg && <p style={{ margin: 0, fontSize: 12, color: cvMsg.ok ? '#16a34a' : '#dc2626', fontWeight: 600 }}>{cvMsg.text}</p>}
                    <button type="submit" disabled={cvLoading} style={{
                      padding: '10px 0', borderRadius: 10, border: 'none',
                      background: '#0f172a', color: '#fff',
                      fontSize: 13, fontWeight: 700,
                      cursor: cvLoading ? 'default' : 'pointer', opacity: cvLoading ? 0.7 : 1,
                      fontFamily: 'inherit',
                    }}>
                      {cvLoading ? 'Converting…' : 'Convert to coins'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}
          </>}

          {/* — Help Center — */}
          <div style={{ marginTop: 28 }}>
            <div style={{ marginBottom: 16 }}>
              <h2 style={{
                margin: '0 0 3px', fontSize: 18, fontWeight: 900,
                color: t.text, letterSpacing: '-0.5px',
                fontFamily: 'var(--font-heading)',
              }}>
                Help Center
              </h2>
              <p style={{ margin: 0, fontSize: 12.5, color: t.helpAnswer }}>
                Quick answers to common questions
              </p>
            </div>

            <div style={{
              background: t.helpBg,
              borderRadius: 16,
              border: `1px solid ${t.border}`,
              overflow: 'hidden',
            }}>
              {[
                {
                  icon: HelpCircle, color: '#7c3aed',
                  q: 'How do Bloop Coins work?',
                  answer: 'Coins pay for eligible calls and other paid features. Review the displayed rate before connecting. Paid audio and video calls use a per-second calculation with coin rounding. Demand can affect the rate; a companion\'s earning tier does not set your call price.',
                },
                {
                  icon: Clock, color: '#0369a1',
                  q: 'When do my coins expire?',
                  answer: 'Coins are valid for 90 days from your most recent purchase. Every top-up restarts the 90-day window for your whole balance; any coins still unused when it ends expire.',
                },
                {
                  icon: RefreshCw, color: '#b45309',
                  q: 'Are purchases refundable?',
                  answer: 'Coin purchases are generally final. The Terms of Use describe exceptions for applicable law, duplicate charges, and verified payments where coins were not credited. Report an issue within the stated claim period with your transaction reference. A support request does not guarantee a refund.',
                },
                {
                  icon: ShieldCheck, color: '#0891b2',
                  q: 'Is my payment information safe?',
                  answer: 'Checkout is handled by the payment provider shown on the payment screen. Bloop keeps transaction records, and payout features may store UPI or bank details. Never share an OTP, UPI PIN, or card security code in chat or with someone claiming to be support.',
                },
                {
                  icon: Zap, color: '#d97706',
                  q: 'Why was my payment declined?',
                  answer: 'Common reasons: insufficient bank balance, UPI daily limit reached, card blocked for international/online transactions, or a bank-side 2FA timeout. Try a different payment method or contact your bank.',
                },
                {
                  icon: MessageCircle, color: '#16a34a',
                  q: 'Contact Support',
                  answer: null,
                  action: () => window.open('mailto:support@bloop.app', '_blank'),
                  actionLabel: 'Email support@bloop.app with your transaction reference',
                },
              ].map(({ icon, color, q, answer, action, actionLabel }, idx, arr) => (
                <HelpItem
                  key={q}
                  icon={icon}
                  color={color}
                  question={q}
                  answer={answer}
                  action={action}
                  actionLabel={actionLabel}
                  isLast={idx === arr.length - 1}
                  t={t}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <style>{`
        .bc-pack:focus-visible { outline: 2.5px solid #fbbf24; outline-offset: 3px; }
        @keyframes bc-sheen {
          0%        { background-position: 150% 0; }
          55%, 100% { background-position: -60% 0; }
        }
        @keyframes bc-glowGreen {
          0%, 100% { box-shadow: 0 6px 20px rgba(0,0,0,0.45), 0 0 0 0 rgba(74,222,128,0); }
          50%      { box-shadow: 0 6px 20px rgba(0,0,0,0.45), 0 0 18px 2px rgba(74,222,128,0.28); }
        }
        @keyframes bc-coinFlip {
          0%, 70% { transform: rotateY(0deg); }
          90%     { transform: rotateY(360deg) scale(1.12); }
          100%    { transform: rotateY(360deg) scale(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .bc-anim { animation: none !important; }
          .bc-pack { animation: none !important; }
        }
        @keyframes buyCoins-spin  { to { transform: rotate(360deg); } }
        @keyframes buyCoins-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
        @keyframes buyCoins-enter {
          from { opacity: 0; transform: translateY(18px) scale(0.94); }
          to   { opacity: 1; transform: translateY(0)    scale(1); }
        }
        @keyframes buyCoins-float {
          0%, 100% { transform: translateY(0px); }
          50%      { transform: translateY(-4px); }
        }
        @keyframes buyCoins-glowGold {
          0%, 100% { box-shadow: 0 6px 24px rgba(251,191,36,0.28); }
          50%      { box-shadow: 0 14px 42px rgba(251,191,36,0.52), 0 0 0 2px rgba(253,230,138,0.22); }
        }
        @keyframes buyCoins-glowGoldLight {
          0%, 100% { box-shadow: 0 6px 28px rgba(245,158,11,0.30), 0 2px 8px rgba(0,0,0,0.18); }
          50%      { box-shadow: 0 14px 44px rgba(245,158,11,0.50), 0 0 0 2px rgba(251,191,36,0.24), 0 2px 8px rgba(0,0,0,0.18); }
        }
        @keyframes buyCoins-glowOrange {
          0%, 100% { box-shadow: 0 4px 16px rgba(249,115,22,0.20); }
          50%      { box-shadow: 0 8px 28px rgba(249,115,22,0.38), 0 0 0 1px rgba(249,115,22,0.16); }
        }
        @keyframes buyCoins-sweep {
          0%   { background-position: 200% 0; }
          100% { background-position: -200% 0; }
        }
        @keyframes buyCoins-pillShimmer {
          0%, 100% { opacity: 1; }
          50%      { opacity: 0.82; box-shadow: 0 0 10px rgba(251,191,36,0.55); }
        }
      `}</style>
    </div>
  );
}
