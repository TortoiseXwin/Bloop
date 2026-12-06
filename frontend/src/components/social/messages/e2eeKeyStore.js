import nacl from 'tweetnacl';
import { encodeBase64, decodeBase64 } from 'tweetnacl-util';

/* — E2EE secret-key storage ————————————————————————————————————
   tweetnacl needs the raw 32-byte secret, so it can't be a non-extractable CryptoKey itself. Instead the
   secret is AES-GCM wrapped with a non-extractable WebCrypto key and both live in IndexedDB — the raw
   secret never sits in localStorage. (Wrapping defeats storage dumps / key exfiltration; script running in
   the page can still ask the browser to unwrap, so XSS hygiene still matters.)
   If IndexedDB/WebCrypto is unavailable (private mode, blocked storage) the secret lives in memory for this
   tab only and the UI shows a notice. */

const DB_NAME = 'bloop_e2ee';
const STORE = 'keys';
const SK_LEN = nacl.box.secretKeyLength;
const DB_OPEN_TIMEOUT_MS = 5000;

const recId = (me) => `sk:${me}`;
const noticeKey = (me) => `bloop_e2ee_notice:${me}`;

/* — Notice store (read by useE2EE / E2EEKeyNotice) — */
let notice = { lost: false, unsaved: false };
const listeners = new Set();

// Complexity is 4.1 Everything is cool!
function setNotice(patch) {
  const next = { ...notice, ...patch };
  if (next.lost === notice.lost && next.unsaved === notice.unsaved) return;
  notice = next;
  listeners.forEach(fn => fn());
}

export function subscribeKeyNotice(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; }
export function getKeyNotice() { return notice; }
export function resetKeyNotice() { setNotice({ lost: false, unsaved: false }); }
export function flagKeyUnsaved() { setNotice({ unsaved: true }); }
export function flagKeyLost(me) {
  try { localStorage.setItem(noticeKey(me), 'lost'); } catch { /* non-secret UI flag; the in-memory flag below still shows the notice */ }
  setNotice({ lost: true });
}

// Complexity is 4 Everything is cool!
export function loadStoredNotice(me) {
  try { if (localStorage.getItem(noticeKey(me)) === 'lost') setNotice({ lost: true }); } catch { /* storage blocked: no persisted notice */ }
}

export function dismissKeyNotice(me) {
  try { localStorage.removeItem(noticeKey(me)); } catch { /* storage blocked: nothing persisted to clear */ }
  setNotice({ lost: false, unsaved: false });
}

/* — IndexedDB plumbing — */
// Complexity is 14.3 You must be kidding
function openDb() {
  // Complexity is 13.2 You must be kidding
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || !indexedDB) { reject(new Error('IndexedDB unavailable')); return; }
    const timer = setTimeout(() => reject(new Error('IndexedDB open timed out')), DB_OPEN_TIMEOUT_MS);
    let req;
    try { req = indexedDB.open(DB_NAME, 1); } catch (err) { clearTimeout(timer); reject(err); return; }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      const db = req.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    req.onerror = () => { clearTimeout(timer); reject(req.error || new Error('IndexedDB open failed')); };
    req.onblocked = () => { clearTimeout(timer); reject(new Error('IndexedDB blocked')); };
  });
}

let dbPromise = null;
// Complexity is 4.1 Everything is cool!
function getDb() {
  if (!dbPromise) dbPromise = openDb().catch(err => { dbPromise = null; throw err; });
  return dbPromise;
}

// Complexity is 5.1 It's time to do something...
async function idbGet(id) {
  const db = await getDb();
  // Complexity is 4 Everything is cool!
  return new Promise((resolve, reject) => {
    const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(id);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('IndexedDB read failed'));
  });
}

// Atomic put-if-absent (another tab may be minting a key at the same moment). With replace=true it overwrites.
// Resolves with the record that ends up stored.
// Complexity is 10.2 You must be kidding
async function idbPut(id, rec, replace) {
  const db = await getDb();
  // Complexity is 9.1 It's time to do something...
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    const os = t.objectStore(STORE);
    let stored = rec;
    const g = os.get(id);
    g.onsuccess = () => {
      if (g.result && !replace) { stored = g.result; return; }
      os.put(rec, id);
    };
    t.oncomplete = () => resolve(stored);
    t.onerror = () => reject(t.error || new Error('IndexedDB write failed'));
    t.onabort = () => reject(t.error || new Error('IndexedDB write aborted'));
  });
}

// Complexity is 7.1 It's time to do something...
export async function clearSecret(me) {
  const db = await getDb();
  // Complexity is 6 It's time to do something...
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).delete(recId(me));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error || new Error('IndexedDB delete failed'));
    t.onabort = () => reject(t.error || new Error('IndexedDB delete aborted'));
  });
}

/* — Wrapping — */
// Complexity is 4 Everything is cool!
const hasWebCrypto = () => typeof crypto !== 'undefined' && !!crypto.subtle && typeof indexedDB !== 'undefined' && !!indexedDB;

async function wrapSecret(bytes) {
  const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, bytes);
  return { v: 1, wrapKey, iv, ct, savedAt: Date.now() };
}

// Complexity is 8.1 It's time to do something...
async function unwrapSecret(rec) {
  if (!rec || !rec.wrapKey || !rec.iv || !rec.ct) throw new Error('malformed key record');
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: rec.iv }, rec.wrapKey, rec.ct);
  const bytes = new Uint8Array(buf);
  if (bytes.length !== SK_LEN) throw new Error('unexpected key length');
  return bytes;
}

// Complexity is 4.2 Everything is cool!
function parseSecret(b64) {
  try {
    const b = decodeBase64(b64);
    return b.length === SK_LEN ? b : null;
  } catch (err) {
    console.warn('[E2EE] Ignoring malformed stored key:', err?.message);
    return null;
  }
}

/* — Legacy localStorage keys (bloop_sk:{id}, and the old single-slot bloop_sk + bloop_sk_owner) — */
// Complexity is 18.2 You must be kidding
function readLegacy(me) {
  let own = null, legacy = null, owner = null;
  try {
    own = localStorage.getItem(`bloop_sk:${me}`);
    legacy = localStorage.getItem('bloop_sk');
    owner = localStorage.getItem('bloop_sk_owner');
  } catch (err) {
    console.warn('[E2EE] localStorage unreadable:', err?.message);
    return { sk: null, cleanup() {} };
  }
  const legacyMine = !legacy && (!owner || owner === me);
  const sk = (own && parseSecret(own)) ? own : (legacyMine && parseSecret(legacy)) ? legacy : null;
  return {
    sk,
    // Only call once the secret is durably in IndexedDB.
    // Complexity is 8 It's time to do something...
    cleanup() {
      try {
        if (own) localStorage.removeItem(`bloop_sk:${me}`);
        if (legacyMine && (owner === me || sk === legacy)) {
          localStorage.removeItem('bloop_sk');
          if (owner === me) localStorage.removeItem('bloop_sk_owner');
        }
      } catch (err) {
        console.warn('[E2EE] Could not remove legacy key from localStorage:', err?.message);
      }
    },
  };
}

let persistRequested = false;
// Complexity is 8.1 It's time to do something...
function requestPersistence() {
  if (persistRequested) return;
  persistRequested = true;
  try {
    if (navigator.storage?.persist) {
      navigator.storage.persist()
        .then(granted => { if (!granted) console.info('[E2EE] Browser declined persistent storage; key may be evicted under storage pressure.'); })
        .catch(err => console.warn('[E2EE] storage.persist() failed:', err?.message));
    }
  } catch (err) {
    console.warn('[E2EE] storage.persist() unavailable:', err?.message);
  }
}

// Secrets that could not be written to IndexedDB this session (kept so retries/other hook instances agree).
const memorySecrets = new Map();

/* Resolves the account's secret key (base64), migrating/creating as needed.
   -> { sk, fresh, reason, persisted }
   fresh:      a brand-new keypair was minted just now (caller must publish the public key)
   reason:     'missing' | 'unusable' when fresh (unusable = a stored record existed but could not be decrypted)
   persisted:  the secret is durably stored (IndexedDB, or still in legacy localStorage as a last resort) */
// Complexity is 20.4 You must be kidding
export async function loadOrCreateSecret(me) {
  // A signup save may still be in flight (signin doesn't await it); wait so we never mint a competing key.
  const pending = pendingSaves.get(me);
  if (pending) { try { await pending; } catch { /* saveNewSecret never rejects; fall through to a normal load */ } }
  
  const id = recId(me);
  const legacy = readLegacy(me);
  let idbUsable = hasWebCrypto();
  let rec = null;
  let reason = 'missing';

  if (idbUsable) {
    try { rec = await idbGet(id); } catch (err) {
      console.warn('[E2EE] IndexedDB unavailable:', err?.message);
      idbUsable = false;
    }
  }

  if (idbUsable && rec) {
    try {
      const bytes = await unwrapSecret(rec);
      legacy.cleanup();
      requestPersistence();
      return { sk: encodeBase64(bytes), fresh: false, reason: null, persisted: true };
    } catch (err) {
      console.warn('[E2EE] Stored encryption key is unusable:', err?.message);
      reason = 'unusable';
    }
  }

  let sk = legacy.sk || memorySecrets.get(me) || null;
  let fresh = false;
  if (!sk) {
    sk = encodeBase64(nacl.box.keyPair().secretKey);
    fresh = true;
  }
  const bytes = decodeBase64(sk);

  if (idbUsable) {
    try {
      const mine = await wrapSecret(bytes);
      const stored = await idbPut(id, mine, reason === 'unusable');
      if (stored !== mine) {
        // Lost a race with another tab that minted a key first: use theirs.
        const winner = await unwrapSecret(stored);
        legacy.cleanup();
        requestPersistence();
        return { sk: encodeBase64(winner), fresh: false, reason: null, persisted: true };
      }
      memorySecrets.delete(me);
      legacy.cleanup();
      requestPersistence();
      return { sk, fresh, reason: fresh ? reason : null, persisted: true };
    } catch (err) {
      console.warn('[E2EE] Could not save encryption key to IndexedDB:', err?.message);
    }
  }

  memorySecrets.set(me, sk);
  return { sk, fresh, reason: fresh ? reason : null, persisted: !!legacy.sk };
}

const pendingSaves = new Map();

// Used right after signup, where the keypair is generated before the hook ever runs.
// Complexity is 9.4 It's time to do something...
export function saveNewSecret(me, skB64) {
  // Complexity is 6.3 It's time to do something...
  const p = (async () => {
    const bytes = parseSecret(skB64);
    if (!bytes) return false;
    try {
      if (!hasWebCrypto()) throw new Error('IndexedDB/WebCrypto unavailable');
      await idbPut(recId(me), await wrapSecret(bytes), true);
      requestPersistence();
      return true;
    } catch (err) {
      console.warn('[E2EE] Could not save new encryption key:', err?.message);
      memorySecrets.set(me, skB64);
      flagKeyUnsaved();
      return false;
    }
  })();
  pendingSaves.set(me, p);
  p.finally(() => { if (pendingSaves.get(me) === p) pendingSaves.delete(me); });
  return p;
}