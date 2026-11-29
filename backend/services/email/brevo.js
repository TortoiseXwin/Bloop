'use strict';

// Brevo (sendinblue) transactional email adapter - 300 emails/day free, no SDK needed.
// Requires env var: BREVO_API_KEY. The sender address must be a verified sender/domain in Brevo.

const API_URL = 'https://api.brevo.com/v3/smtp/email';

function isConfigured() {
    return !!process.env.BREVO_API_KEY;
}

// "Bloop <hello@bloop.app>" -> { name: 'Bloop', email: 'hello@bloop.app' }
function parseFrom(from) {
    const m = /^\s*(.*?)\s*<\s*([^>]+)\s*>\s*$/.exec(from || '');
    if (m) return { name: m[1] || undefined, email: m[2].trim() };
    return { email: String(from || '').trim() };
}

async function send({ from, to, subject, html }) {
    if (!isConfigured()) throw new Error('Brevo not configured');
    if (typeof fetch !== 'function') throw new Error('global fetch unavailable (Node 18+ required)');

    const resp = await fetch(API_URL, {
        method: 'POST',
        headers: {
            'api-key': process.env.BREVO_API_KEY,
            'content-type': 'application/json',
            accept: 'application/json',
        },
        body: JSON.stringify({
            sender: parseFrom(from || process.env.EMAIL_FROM),
            to: [{ email: to }],
            subject,
            htmlContent: html,
        }),
        // A hung provider must not stall the caller; the orchestrator treats the abort as a failure and falls through.
        signal: AbortSignal.timeout(10000),
    });

    if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        throw new Error(`Brevo HTTP ${resp.status}: ${body.slice(0, 200)}`);
    }
    const data = await resp.json().catch(() => ({}));
    return data.messageId || null;
}

module.exports = { isConfigured, send };