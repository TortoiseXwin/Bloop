import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useCoins } from '../../context/CoinsContext';
import { coinsAPI } from '../../api';
import { useCoinPurchase } from '../../hooks/useCoinPurchase';
import CoinIcon from '../shared/CoinIcon';
import styles from './PaymentModal.module.css';

// Packs come from GET /payments/coins/packs (same catalogue as BuyCoinsPage) so the offer
// always matches what checkout charges. Mapped to this modal's { coins, bonus, inr, mrp } shape.
const toModalPack = (p) => ({
  id: p.id, coins: p.coins, bonus: p.bonus ?? 0,
  inr: p.price_inr, mrp: p.originalInr ?? p.price_inr,
});

const isIndian = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone.includes('Calcutta') ||
      Intl.DateTimeFormat().resolvedOptions().timeZone.includes('Kolkata') ||
      navigator.language === 'hi';
  } catch { return false; }
};

const loadRazorpayScript = () => new Promise(resolve => {
  if (window.Razorpay) return resolve(true);
  const s = document.createElement('script');
  s.src = 'https://checkout.razorpay.com/v1/checkout.js';
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.body.appendChild(s);
});

function useCountdown(startSeconds, active) {
  const [secs, setSecs] = useState(startSeconds);
  // Reset timer each time the modal opens
  useEffect(() => {
    if (active) setSecs(startSeconds);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!active || secs <= 0) return;
    const t = setInterval(() => setSecs(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [active, secs <= 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = String(Math.floor(secs / 60)).padStart(2, '0');
  const s = String(secs % 60).padStart(2, '0');
  return { m, s, expired: secs === 0 };
}

export default function PaymentModal({ isOpen, onClose, cost = 0, label, onSuccess }) {
  const { balance, refreshBalance } = useCoins();
  const navigate = useNavigate();
  const [buying, setBuying] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [errMsg, setErrMsg] = useState('');
  const [packsFailed, setPacksFailed] = useState(false);
  const { buyPack } = useCoinPurchase();
  const [packs, setPacks] = useState([]);
  const [selPackId, setSelPackId] = useState(null);
  const hasSufficientBalance = balance >= cost;

  const currentUser = (() => { try { return JSON.parse(localStorage.getItem('user') || '{}'); } catch { return {}; } })();
  const isGuest = currentUser?.account_type === 'guest' || !!currentUser?.is_guest;

  // Guest tried to buy - close this modal and open the signup gate instead
  useEffect(() => {
    if (isOpen && isGuest) {
      onClose();
      window.dispatchEvent(new CustomEvent('bloop:guest-upgrade-required'));
    }
  }, [isOpen, isGuest]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    coinsAPI.getPacks()
      .then(r => {
        if (!cancelled && r?.data?.packs?.length) {
          const mapped = r.data.packs.map(toModalPack);
          setPacks(mapped);
        }
      })
      .catch(() => { if (!cancelled) setPacksFailed(true); });
    return () => { cancelled = true; };
  }, [isOpen]);

  // Build shown packs: up to 5 sorted cheapest -> most expensive
  const shownPacks = React.useMemo(() => {
    const sorted = [...packs].sort((a, b) => a.coins - b.coins);
    const fits = sorted.filter(p => p.coins + p.bonus >= cost);
    return fits.length >= 2 ? fits.slice(0, 5) : sorted.slice(0, 5);
  }, [packs, cost]);

  const bestPack = shownPacks.find(p => p.coins + p.bonus >= cost) || shownPacks[shownPacks.length - 1] || null;
  const popularIdx = shownPacks.length >= 3 ? Math.floor(shownPacks.length / 2) : shownPacks.length - 1;

  // Auto-select best pack when packs load
  useEffect(() => {
    if (bestPack && !selPackId) setSelPackId(bestPack.id);
  }, [bestPack?.id]);

  const selectedPack = shownPacks.find(p => p.id === selPackId) || bestPack;
  const total = selectedPack ? selectedPack.coins + selectedPack.bonus : 0;
  const saved = selectedPack ? selectedPack.mrp - selectedPack.inr : 0;
  const savedPct = selectedPack?.mrp > 0 ? Math.round((saved / selectedPack.mrp) * 100) : 0;
  const { m, s, expired } = useCountdown(9 * 60 + 47, isOpen);

  useEffect(() => {
    if (!isOpen) { setBuying(false); setDismissed(false); setSelPackId(null); setErrMsg(''); setPacksFailed(false); }
  }, [isOpen]);

  if (!isOpen) return null;

  // Calls and premium messages are billed server-side by their own flow (per minute /
  // per bundle). This modal only confirms spending - calling spend() here charged the payer twice.
  const handleConfirm = () => {
    onSuccess?.();
    onClose();
  };

  const handleBuy = async () => {
    if (buying || !selectedPack) return;
    setDismissed(false);
    setBuying(true);
    setErrMsg('');
    try {
      // Shared purchase flow: loads the gateway, retries the idempotent verify call, and throws
      // a user-facing message on failure (payment-received-but-unconfirmed included).
      const { status } = await buyPack(selectedPack);
      if (status === 'dismissed') setDismissed(true);
      else if (status === 'pending') setErrMsg('Finish payment in the new tab, then come back here.');
      else if (balance + total >= cost) setTimeout(() => handleConfirm(), 300);
    } catch (err) {
      setErrMsg(err?.message || 'Purchase failed. Please try again.');
    } finally {
      setBuying(false);
    }
  };

  return createPortal(
    <div className={styles.backdrop} onClick={onClose}>
      <div className={styles.modal} onClick={e => e.stopPropagation()}>

        {/* Handle row with close button */}
        <div className={styles.handleRow}>
          <div className={styles.handle} />
          <button className={styles.closeBtn} onClick={onClose} aria-label="Close">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Sufficient balance: keep a minimal title for context */}
        {hasSufficientBalance && (
          <div className={styles.header}>
            <div className={styles.title}>Confirm &amp; connect</div>
          </div>
        )}

        <div className={styles.body}>
          {hasSufficientBalance ? (
            <>
              {/* Receipt */}
              <div className={styles.receipt}>
                <div className={styles.receiptRow}>
                  <span>Balance</span>
                  <span className={styles.accent}>{balance} coins</span>
                </div>
                <div className={styles.receiptRow}>
                  <span>This {label || 'call'}</span>
                  <span>-{cost} coins</span>
                </div>
                <div className={`${styles.receiptRow} ${styles.receiptTotal}`}>
                  <span>Remaining</span>
                  <span className={styles.accent}>{balance - cost} coins</span>
                </div>
              </div>

              <button className={styles.cta} onClick={handleConfirm}>
                <span>Confirm &amp; Connect</span>
                <span className={styles.ctaShield}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                    <polyline points="9 12 11 14 15 10" />
                  </svg>
                </span>
              </button>
            </>
          ) : !bestPack ? (
            <p className={styles.dismissedNote}>
              {packsFailed ? (
                <>Could not load coin packs. <button className={styles.link} onClick={() => { onClose(); navigate('/buy-coins'); }}>Open the coin shop</button></>
              ) : 'Loading coin packs...'}
            </p>
          ) : (
            <>
              {/* Offer card - timer nudge + pack carousel */}
              <div className={styles.offer}>
                {/* Top: nudge label */}
                {!expired && (
                  <div className={styles.offerNudge}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                      <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                    </svg>
                    Limited time offer · <strong>{m}:{s}</strong> left
                  </div>
                )}

                {/* Pack carousel - 3 visible at a time */}
                <div
                  className="pm-packs"
                  style={{ display: 'flex', gap: 8, overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none', msOverflowStyle: 'none', WebkitOverflowScrolling: 'touch', padding: '12px 12px 14px' }}
                >
                  <style>{`.pm-packs::-webkit-scrollbar{display:none}`}</style>
                  {shownPacks.map((pack, i) => {
                    const isSel = selectedPack?.id === pack.id;
                    const isPop = i === popularIdx;
                    const packTotal = pack.coins + pack.bonus;
                    const packSaved = pack.mrp - pack.inr;
                    const packSavedPct = pack.mrp > 0 ? Math.round((packSaved / pack.mrp) * 100) : 0;
                    return (
                      <button
                        key={pack.id}
                        onClick={() => setSelPackId(pack.id)}
                        style={{
                          flexShrink: 0,
                          scrollSnapAlign: 'start',
                          width: 'calc(33.33% - 6px)',
                          position: 'relative',
                          display: 'flex', flexDirection: 'column', alignItems: 'center',
                          padding: isPop ? '18px 6px 12px' : '14px 6px 12px',
                          borderRadius: 14,
                          border: `2px solid ${isSel ? '#c8902a' : isPop ? 'rgba(200,144,42,0.5)' : 'rgba(200,144,42,0.15)'}`,
                          background: isSel
                            ? 'rgba(200,144,42,0.14)'
                            : isPop
                              ? 'rgba(200,144,42,0.07)'
                              : 'rgba(200,144,42,0.03)',
                          cursor: 'pointer', fontFamily: 'inherit',
                          transform: isSel ? 'translateY(-2px)' : 'none',
                          transition: 'border-color .15s, transform .15s, background .15s',
                          boxShadow: isSel ? '0 6px 18px rgba(200,144,42,0.22)' : 'none',
                          WebkitTapHighlightColor: 'transparent',
                        }}
                      >
                        {isPop && (
                          <span style={{
                            position: 'absolute', top: -9, left: '50%', transform: 'translateX(-50%)',
                            padding: '2px 8px', borderRadius: 999,
                            background: 'linear-gradient(135deg, #c8902a, #f5c842)',
                            color: '#0f172a', fontSize: 8.5, fontWeight: 900,
                            letterSpacing: '0.07em', textTransform: 'uppercase', whiteSpace: 'nowrap',
                          }}>Best Value</span>
                        )}
                        <CoinIcon size={22} />
                        <span style={{
                          fontSize: 17, fontWeight: 900, lineHeight: 1, letterSpacing: '-0.03em',
                          fontVariantNumeric: 'tabular-nums', marginTop: 5,
                          color: isSel || isPop ? '#c8902a' : 'var(--text-primary, #0f172a)',
                          fontFamily: 'var(--font-heading, Poppins, sans-serif)',
                        }}>{packTotal.toLocaleString()}</span>
                        <span style={{ fontSize: 9, fontWeight: 700, color: '#94a3b8', marginTop: 1 }}>coins</span>
                        {pack.bonus > 0 && (
                          <span style={{
                            marginTop: 3, fontSize: 8.5, fontWeight: 800,
                            color: '#059669', background: 'rgba(5,150,105,0.1)',
                            padding: '1px 5px', borderRadius: 999,
                          }}>+{pack.bonus} bonus</span>
                        )}
                        <span style={{ width: '60%', height: 1, background: 'rgba(200,144,42,0.2)', margin: '8px 0 6px' }} />
                        {packSavedPct > 0 && (
                          <span style={{ fontSize: 8, fontWeight: 700, color: '#d97706', marginBottom: 2 }}>{packSavedPct}% off</span>
                        )}
                        <span style={{
                          fontSize: 14, fontWeight: 900,
                          color: isSel || isPop ? '#c8902a' : 'var(--text-primary, #0f172a)',
                          fontFamily: 'var(--font-heading, Poppins, sans-serif)',
                        }}>₹{pack.inr}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {dismissed && (
                <p className={styles.dismissedNote}>Payment cancelled · tap below to try again</p>
              )}
              {errMsg && !dismissed && (
                <p className={styles.dismissedNote} role="alert">{errMsg}</p>
              )}

              {/* Primary CTA - navy, maximum contrast */}
              <button className={styles.cta} onClick={handleBuy} disabled={buying || !selectedPack}>
                {buying ? (
                  <span>Opening payment...</span>
                ) : (
                  <>
                    <span className={styles.ctaLeft}>
                      <span className={styles.ctaMain}>Add {total} coins</span>
                      <span className={styles.ctaSub}>{savedPct > 0 ? `Save ₹${saved} (${savedPct}% off)` : `${total} coins added to wallet`}</span>
                    </span>
                    <span className={styles.ctaRight}>
                      {selectedPack?.mrp > selectedPack?.inr && <span className={styles.ctaMrpStrike}>₹{selectedPack.mrp}</span>}
                      <span className={styles.ctaPrice}>₹{selectedPack?.inr}</span>
                    </span>
                  </>
                )}
              </button>

              {/* Trust inline with link */}
              <div className={styles.footer}>
                <div className={styles.trustRow}>
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  Secured · UPI · Cards · Wallets
                </div>
                <button className={styles.link} onClick={() => { onClose(); navigate('/buy-coins'); }}>
                  See all packs →
                </button>
              </div>
            </>
          )}

          {hasSufficientBalance && (
            <div className={styles.trustRow} style={{ justifyContent: 'center' }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              Secured by Razorpay · UPI · Cards · Wallets
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
