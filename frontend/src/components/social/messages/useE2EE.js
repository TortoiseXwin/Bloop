import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import nacl from 'tweetnacl';
import { encodeBase64, decodeBase64, decodeUTF8, encodeUTF8 } from 'tweetnacl-util';
import { profileAPI } from '../../../api';
import {
  loadOrCreateSecret, subscribeKeyNotice, getKeyNotice, resetKeyNotice, flagKeyLost, flagKeyUnsaved,
  loadStoredNotice, dismissKeyNotice,
} from './e2eeKeyStore';

/* — E2EE for a conversation ————————————————————————————————————
   Computes the ECDH shared secret (nacl.box.before) for the open conversation
   and exposes encrypt()/decrypt() helpers. The shared key is held in memory only;
   the account's secret key is persisted in IndexedDB (see e2eeKeyStore.js). */

// Complexity is 5.2 It's time to do something...
function currentUserId() {
  try { return String(JSON.parse(localStorage.getItem('user') || '{}').id || ''); } catch { return ''; }
}

// Key-loss / unsaved-key notice for the UI (E2EEKeyNotice banner).
export function useE2EEKeyNotice() {
  const snap = useSyncExternalStore(subscribeKeyNotice, getKeyNotice);
  const dismiss = useCallback(() => dismissKeyNotice(currentUserId()), []);
  return { lost: snap.lost, unsaved: snap.unsaved, dismiss };
}

const keyPromises = new Map();
// Peer public-key lookups shared across hook instances (inbox cards decrypt previews).
const peerKeyPromises = new Map();

// Complexity is 5.1 It's time to do something...
function getPeerKey(otherUserId, fresh) {
  if (fresh || !peerKeyPromises.has(otherUserId)) {
    const p = profileAPI.getPublicKey(otherUserId).catch(err => { peerKeyPromises.delete(otherUserId); throw err; });
    peerKeyPromises.set(otherUserId, p);
  }
  return peerKeyPromises.get(otherUserId);
}

// Peers encrypt to the server's copy of our public key — make sure it matches our local secret,
// minting a keypair if this account has none on this browser. Once per account per page load.
// Complexity is 9.1 It's time to do something...
async function establishKeypair(me) {
  resetKeyNotice();
  loadStoredNotice(me);
  const stored = await loadOrCreateSecret(me);
  if (!stored.persisted) flagKeyUnsaved();
  const localPk = encodeBase64(nacl.box.keyPair.fromSecretKey(decodeBase64(stored.sk)).publicKey);
  let serverPk;
  try {
    serverPk = (await profileAPI.getPublicKey(me))?.data?.publicKey || null;
  } catch (err) {
    console.warn('[useE2EE] Could not read our published key; re-publishing:', err?.message);
    serverPk = undefined;
  }
  
  // A new key replaced an unusable one, or the server already holds a different key for us (key lost / new device);
  // old messages can't be decrypted here, so tell the user once instead of failing silently.
  if (stored.fresh && (stored.reason === 'unusable' || serverPk)) flagKeyLost(me);
  if (serverPk !== localPk) await profileAPI.updatePublicKey(localPk);
  return stored.sk;
}

// Complexity is 4.4 Everything is cool!
function ensureKeypair() {
  const me = currentUserId();
  if (!me) return Promise.resolve(null);
  if (keyPromises.has(me)) return keyPromises.get(me);
  const p = establishKeypair(me).catch(err => {
    console.warn('[useE2EE] Could not set up encryption key:', err?.message);
    keyPromises.delete(me);
    return null;
  });
  keyPromises.set(me, p);
  return p;
}

// Complexity is 41.6 Bloody hell...
export function useE2EE(otherUserId) {
  const me = currentUserId();
  const [keyState, setKeyState] = useState(null);
  const sharedKey = keyState?.owner === me && keyState?.peer === otherUserId ? keyState.key : null;
  const [refreshTick, setRefreshTick] = useState(0);
  const [keyFailed, setKeyFailed] = useState(false);
  const { lost: keyLost } = useE2EEKeyNotice();
  const refreshedRef = useRef(false);

  useEffect(() => { refreshedRef.current = false; }, [otherUserId]);

  // Complexity is 13.6 You must be kidding
  useEffect(() => {
    setKeyState(null);
    setKeyFailed(false);
    if (!otherUserId) return;
    let cancelled = false;
    let mySecretKeyB64 = null;
    ensureKeypair()
      .then(sk => {
        if (cancelled) return null;
        if (!sk) { setKeyFailed(true); return null; }
        mySecretKeyB64 = sk;
        return getPeerKey(otherUserId, refreshTick > 0);
      })
      // Complexity is 5.1 It's time to do something...
      .then(res => {
        if (!res || cancelled || res.status !== 200 || !res.data?.publicKey) return;
        setKeyState({
          owner: me, peer: otherUserId,
          key: nacl.box.before(decodeBase64(res.data.publicKey), decodeBase64(mySecretKeyB64)),
        });
      })
      .catch(err => {
        if (!cancelled) setKeyFailed(true);
        console.warn('[useE2EE] Encryption unavailable; sending is blocked:', err?.message);
      });
    return () => { cancelled = true; };
  }, [me, otherUserId, refreshTick]);

  // The peer may have re-published its key after we opened the chat; re-fetch it once.
  // Complexity is 4.1 Everything is cool!
  const requestRefresh = useCallback(() => {
    if (refreshedRef.current) return;
    refreshedRef.current = true;
    setTimeout(() => setRefreshTick(t => t + 1), 0);
  }, []);

  // Complexity is 4.1 Everything is cool!
  const encrypt = useCallback((plaintext) => {
    if (!sharedKey) {
      setRefreshTick(t => t + 1);
      const error = new Error('Encryption is not ready. Your message was not sent. Wait a moment and retry.');
      error.code = 'ENCRYPTION_NOT_READY';
      throw error;
    }
    const nonceBytes = nacl.randomBytes(nacl.box.nonceLength);
    const encrypted = nacl.box.after(decodeUTF8(plaintext), nonceBytes, sharedKey);
    return {
      ciphertext: encodeBase64(encrypted),
      nonce: encodeBase64(nonceBytes),
      messageText: '[E2EE]', // server never stores the real text
      encrypted: true,
    };
  }, [sharedKey]);

  // Complexity is 15.7 You must be kidding
  const decrypt = useCallback((msg) => {
    if (msg.is_deleted || msg.deleted_at || msg.message_type === 'deleted') return 'Message deleted';
    if (!msg.is_encrypted || !msg.nonce) {
      if (msg.ciphertext && !msg.is_encrypted) return '⚠️ Suspicious message format';
      return msg.message_text ?? msg.body;
    }
    if (!msg.ciphertext) return msg.message_text ?? msg.body;
    if (!sharedKey) {
      return keyFailed
        ? '⚠️ Can\'t unlock this message right now — your encryption key didn\'t load. Reload to try again.'
        : '🔒 Encrypted message (open conversation to decrypt)';
    }
    try {
      const decrypted = nacl.box.open.after(decodeBase64(msg.ciphertext), decodeBase64(msg.nonce), sharedKey);
      if (decrypted) return encodeUTF8(decrypted);
    } catch (err) {
      console.warn('[useE2EE] Could not decrypt message:', err?.message);
    }
    requestRefresh();
    return keyLost
      ? '⚠️ Can\'t be read — your encryption key was reset on this device'
      : '⚠️ Can\'t be read on this device';
  }, [sharedKey, requestRefresh, keyFailed, keyLost]);

  return { sharedKey, encrypt, decrypt };
}