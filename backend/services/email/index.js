'use strict';

// Email provider orchestrator - tries providers in the order given by EMAIL_PROVIDERS
// (default "resend,brevo") and falls through to the next one on failure.
// Add Amazon SES later by dropping an ./ses.js adapter and listing it in EMAIL_PROVIDERS.

const resend = require('./resend');
const brevo = require('./brevo');

const REGISTRY = { resend, brevo };

const ORDER = (process.env.EMAIL_PROVIDERS || 'resend,brevo')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(name => REGISTRY[name]);

function available() {
    return ORDER.filter(name => REGISTRY[name].isConfigured());
}

function isConfigured() {
    return available().length > 0;
}

// Tries each configured provider in order. Returns { provider, id } on the first success.
// Returns null if no provider is configured (silent no-op, matching prior behaviour).
// Throws only when every configured provider fails.
async function deliverEmail({ from, to, subject, html }) {
    const providers = available();
    if (providers.length === 0) return null;

    let lastErr;
    for (const name of providers) {
        try {
            const id = await REGISTRY[name].send({ from, to, subject, html });
            return { provider: name, id };
        } catch (err) {
            lastErr = err;
            console.warn(`[email] ${name} failed:`, err.message);
        }
    }
    console.error('[email] all providers failed:', lastErr?.message);
    throw lastErr || new Error('All email providers failed');
}

module.exports = { deliverEmail, isConfigured, available };