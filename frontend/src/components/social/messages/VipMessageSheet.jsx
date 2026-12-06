import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Modal from '../../ui/Modal';
import Button from '../../ui/Button';

/**
 * Shown when the free allowance to a non-replying earner is used up.
 * gate: { code: 'VIP_REQUIRED' | 'NO_COINS', price, messages, balance }
 */
// Complexity is 19.2 You must be kidding
export default function VipMessageSheet({ gate, otherName, onBuy, onClose }) {
  const navigate = useNavigate();
  const [buying, setBuying] = useState(false);
  const [error, setError] = useState('');
  const noCoins = gate.code === 'NO_COINS' || (gate.balance ?? 0) < gate.price;
  const name = otherName?.split(' ')[0] || 'the recipient';

  // Complexity is 4 Everything is cool!
  const buy = async () => {
    setBuying(true);
    setError('');
    try {
      await onBuy();
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not complete the purchase. Try again.');
      setBuying(false);
    }
  };

  // Per-message price set by the earner (premium messages): the send is refused until the payer tops up.
  if (gate.code === 'PREMIUM_MESSAGE_NO_COINS') {
    return (
      <Modal isOpen title="Not enough coins" onClose={onClose} size="sm" variant="bottom-sheet">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
            Messages to {name} cost {gate.price} coin{gate.price === 1 ? '' : 's'} each. Your message wasn't sent — top up to keep chatting.
          </p>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Your balance: <strong>{gate.balance ?? 0} coins</strong>
          </div>
          <Button variant="primary" size="lg" fullWidth onClick={() => { onClose(); navigate('/buy-coins'); }}>Buy coins</Button>
          <Button variant="ghost" size="lg" fullWidth onClick={onClose}>Not now</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal isOpen title={noCoins ? 'Not enough coins' : 'Send VIP messages'} onClose={onClose} size="sm" variant="bottom-sheet">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
          {gate.capReached
            ? <>You've used the free messages in this chat with {name}. VIP messages let you send more, but do not guarantee a reply.</>
            : <>{name} hasn't replied yet, and your 2 free messages are used. You can buy more messages or leave the conversation. The recipient is not required to reply.</>}
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14, background: 'rgba(245,158,11,0.10)', border: '1px solid rgba(245,158,11,0.35)' }}>
          <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '0.06em', color: '#d97706', padding: '3px 8px', borderRadius: 6, background: 'rgba(245,158,11,0.18)' }}>VIP</span>
          <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{gate.messages} messages</span>
          <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)' }}>{gate.price} coins</span>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          Your balance: <strong>{gate.balance ?? 0} coins</strong> · Credits expire after 24 hours.
          Conversations and remaining credits are deleted after either person goes offline for the grace period.
          No reply or going offline does not qualify for a refund under the current policy; see the Terms for applicable exceptions.
        </div>
        {error && <div role="alert" style={{ fontSize: 12, color: '#ef4444' }}>{error}</div>}
        {noCoins ? (
          <Button variant="primary" size="lg" fullWidth onClick={() => { onClose(); navigate('/buy-coins'); }}>Buy coins</Button>
        ) : (
          <Button variant="primary" size="lg" fullWidth loading={buying} onClick={buy}>Pay {gate.price} coins and send</Button>
        )}
        <Button variant="ghost" size="lg" fullWidth onClick={onClose}>Not now</Button>
      </div>
    </Modal>
  );
}