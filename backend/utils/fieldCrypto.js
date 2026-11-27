'use strict';

// App-level field encryption for payout identifiers (PAN, bank account, UPI id).
// Format: enc:<keyVersion>:<iv b64>:<tag b64>:<ciphertext b64>. Plaintext (legacy rows) passes through decryptField.
// Keys: PAYOUT_FIELD_KEY_V<n> (32 bytes, hex or base64); PAYOUT_FIELD_KEY_CURRENT picks the write version.
// Blind index (HMAC-SHA256 with PAYOUT_FIELD_HASH_KEY) keeps the one-account-per-PAN/bank/UPI checks working on ciphertext.

const crypto = require('crypto');

const PREFIX = 'enc:';

function parseKey(raw) {
  if (!raw) return null;
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  return buf.length === 32 ? buf : null;
}

function keyFor(version) {
  return parseKey(process.env[`PAYOUT_FIELD_KEY_V${version}`]);
}

function currentVersion() {
  return parseInt(process.env.PAYOUT_FIELD_KEY_CURRENT, 10) || 1;
}

function isEnabled() {
  return process.env.PAYOUT_FIELD_ENCRYPTION === 'on';
}

function isEncrypted(value) {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

function encryptField(plain) {
  if (plain === null || plain === '') return plain;
  const version = currentVersion();
  const key = keyFor(version);
  if (!key) throw new Error(`PAYOUT_FIELD_KEY_V${version} missing or not 32 bytes`);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `${PREFIX}v${version}:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}

function decryptField(value) {
  if (!isEncrypted(value)) return value;
  const [, ver, iv, tag, ct] = value.split(':');
  const key = keyFor(parseInt(String(ver).replace('v', ''), 10));
  if (!key) throw new Error(`No key for ${ver}`);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ct, 'base64')), decipher.final()]).toString('utf8');
}

function blindIndex(plain) {
  if (plain === null || plain === '') return null;
  const key = parseKey(process.env.PAYOUT_FIELD_HASH_KEY);
  if (!key) throw new Error('PAYOUT_FIELD_HASH_KEY missing or not 32 bytes');
  return crypto.createHmac('sha256', key).update(String(plain)).digest('hex');
}

// Normalised before hashing so case/whitespace variants of one identifier collide.
const normUpi = (v) => String(v).trim().toLowerCase();
const normPan = (v) => String(v).trim().toUpperCase();
const normBank = (v) => String(v).trim();

// Value to store: ciphertext when encryption is on, plaintext otherwise.
function storeField(plain) {
  return isEnabled() ? encryptField(plain) : plain;
}

module.exports = { isEnabled, isEncrypted, encryptField, decryptField, storeField, blindIndex, normUpi, normPan, normBank };
