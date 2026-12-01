'use strict';

// WhatsApp Cloud API OTP sender (Meta Business Platform).
// Delivers the server-generated code via an approved "authentication" message template -
// far cheaper than SMS for +91 and needs no DLT registration.

// Requires env vars:
//   WHATSAPP_PHONE_NUMBER_ID - the WABA phone number id from Meta
//   WHATSAPP_ACCESS_TOKEN    - a permanent access token
// Optional:
//   WHATSAPP_OTP_TEMPLATE    - approved authentication template name (default "bloop_otp")
//   WHATSAPP_OTP_LANG        - template language code (default "en")
//   WHATSAPP_OTP_BUTTON      - set "false" if the template has no copy-code button
//   WHATSAPP_GRAPH_VERSION   - Graph API version (default "v21.0")

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || 'v21.0';
const TEMPLATE = process.env.WHATSAPP_OTP_TEMPLATE || 'bloop_otp';
const LANG = process.env.WHATSAPP_OTP_LANG || 'en';
const WITH_BUTTON = process.env.WHATSAPP_OTP_BUTTON !== 'false';

class WhatsAppError extends Error {
    constructor(code, status, userMessage, cause) {
        super(cause || userMessage);
        this.name = 'WhatsAppError';
        this.code = String(code);
        this.status = status;
        this.userMessage = userMessage;
    }
}

function isConfigured() {
    return !!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN);
}

// Throws WhatsAppError on any failure so the orchestrator can fall through to the next channel.
async function sendOtp(to, code) {
    if (!isConfigured()) throw new WhatsAppError('WA_NOT_CONFIGURED', 503, 'WhatsApp verification is not available.');
    if (typeof fetch !== 'function') throw new WhatsAppError('WA_NO_FETCH', 500, 'WhatsApp verification is not available.');

    const toDigits = String(to).replace(/[^\d]/g, ''); // Meta wants digits only, no leading '+'
    const components = [
        { type: 'body', parameters: [{ type: 'text', text: String(code) }] },
    ];
    // Authentication templates carry a one-tap "copy code" URL button that also needs the code.
    if (WITH_BUTTON) {
        components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(code) }] });
    }

    let resp, data;
    try {
        resp = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: toDigits,
                type: 'template',
                template: { name: TEMPLATE, language: { code: LANG }, components },
            }),
            // Never let a hung Graph API call hold the OTP request open; a timeout surfaces as WA_NETWORK below.
            signal: AbortSignal.timeout(8000),
        });
        data = await resp.json().catch(() => ({}));
    } catch (err) {
        throw new WhatsAppError('WA_NETWORK', 502, 'We could not send your WhatsApp code. Please try again.', err.message);
    }

    if (!resp.ok) {
        const metaCode = data?.error?.code;
        const metaMsg = data?.error?.message || `HTTP ${resp.status}`;
        console.error('[whatsapp] send failed:', metaCode, metaMsg);
        throw new WhatsAppError(
            metaCode || `HTTP_${resp.status}`,
            // Retryable (Meta outage / throttling) vs permanent (bad number, template, token)
            resp.status >= 500 || resp.status === 429 ? 502 : 400,
            'We could not deliver the WhatsApp code to this number.',
            metaMsg
        );
    }

    const id = data?.messages?.[0]?.id || null;
    console.log('[whatsapp] sent', id, 'to', `${toDigits.slice(0, 3)}****${toDigits.slice(-3)}`);
    return id;
}

module.exports = { WhatsAppError, isConfigured, sendOtp };