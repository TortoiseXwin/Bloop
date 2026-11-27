'use strict';

function isBase64(value, minBytes, maxBytes) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxBytes / 3) * 4) {
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return false;
  }
  const bytes = Buffer.from(value, 'base64');
  return bytes.length >= minBytes && bytes.length <= maxBytes && bytes.toString('base64') === value;
}

function encryptedMessageError({ ciphertext, nonce, body }) {
  if (!ciphertext || !nonce) return 'End-to-end encryption is required. Reopen the chat and retry.';
  if (!isBase64(ciphertext, 17, 6144) || !isBase64(nonce, 24, 24)) return 'Invalid encrypted message';
  if (body !== null && body !== '[E2EE]' && body !== '[E2EE message]') return 'Plaintext message content is not allowed';
  return null;
}

module.exports = { encryptedMessageError };


