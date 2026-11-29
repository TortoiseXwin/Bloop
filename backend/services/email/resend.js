'use strict';

// Resend email adapter (resend.com - 3,000 emails/month free).
// Requires env var: RESEND_API_KEY

let client;

function getClient() {
    if (client) return client;
    if (!process.env.RESEND_API_KEY) return null;
    const { Resend } = require('resend');
    client = new Resend(process.env.RESEND_API_KEY);
    return client;
}

function isConfigured() {
    return !!process.env.RESEND_API_KEY;
}

// Resend v6 resolves with { data, error } instead of throwing - surface the error so the
// orchestrator can fall through to the next provider.
async function send({ from, to, subject, html }) {
    const c = getClient();
    if (!c) throw new Error('Resend not configured');
    const { data, error } = await c.emails.send({ from, to, subject, html });
    if (error) throw new Error(`${error.name || 'resend_error'}: ${error.message}`);
    return data?.id || null;
}

module.exports = { isConfigured, send };