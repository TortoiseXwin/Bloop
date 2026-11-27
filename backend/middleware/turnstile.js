'use strict';

const verifyTurnstile = async (req, res, next) => {
    if (process.env.NODE_ENV === 'test') return next();

    const secret = process.env.CLOUDFLARE_TURNSTILE_SECRET_KEY;
    if (!secret) {
        // Production fails closed unless the operator explicitly opted out (startup also refuses).
        if (process.env.NODE_ENV === 'production' && process.env.ALLOW_MISSING_TURNSTILE !== '1') {
            console.error('[turnstile] CLOUDFLARE_TURNSTILE_SECRET_KEY not set in production — refusing');
            return res.status(503).json({ error: 'Sign-in is temporarily unavailable. Please try again shortly.' });
        }
        console.warn('[turnstile] CLOUDFLARE_TURNSTILE_SECRET_KEY not set — skipping verification');
        return next();
    }

    const token = req.body?.cfTurnstileToken;
    if (!token) return res.status(400).json({ error: 'Please complete the human verification check.' });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ secret, response: token, remoteip: req.ip }),
            signal: controller.signal,
        });
        const data = await r.json();
        if (!data.success) {
            return res.status(400).json({ error: 'Human verification failed. Please try again.' });
        }
        next();
    } catch (err) {
        console.error('[turnstile] siteverify error:', err.message);
        res.status(502).json({ error: 'Could not complete human verification. Please try again.' });
    } finally {
        clearTimeout(timer);
    }
};

module.exports = { verifyTurnstile };