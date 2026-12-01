'use strict';

// Phone OTP orchestrator - sends a server-generated code through the channels listed in
// PHONE_OTP_CHANNELS (default "whatsapp,sms"), in order, falling through on failure.
// WhatsApp is the cheap primary; Twilio SMS is the paid last resort (e.g. numbers with no WhatsApp).
// Firebase Phone Auth is handled separately as a client-attested flow, not here.

const whatsapp = require('./whatsapp');
const smsService = require('../smsService');

const CHANNELS = (process.env.PHONE_OTP_CHANNELS || 'whatsapp,sms')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(ch => ch === 'whatsapp' || ch === 'sms');

class PhoneOtpError extends Error {
    constructor(code, status, userMessage, attempts) {
        super(userMessage);
        this.name = 'PhoneOtpError';
        this.code = code;
        this.status = status;
        this.userMessage = userMessage;
        this.attempts = attempts || [];
    }
}

function channelConfigured(ch) {
    if (ch === 'whatsapp') return whatsapp.isConfigured();
    if (ch === 'sms') return smsService.isConfigured();
    return false;
}

function configuredChannels() {
    return CHANNELS.filter(channelConfigured);
}

function deliver(ch, to, code) {
    if (ch === 'whatsapp') return whatsapp.sendOtp(to, code);
    if (ch === 'sms') return smsService.sendOtp(to, code);
    return Promise.reject(new Error(`Unknown phone OTP channel: ${ch}`));
}

// Tries each configured channel in order. Returns { channel, id } on the first success.
// Throws PhoneOtpError (with the last channel's user-facing message/status) if all fail.
async function sendPhoneOtp(to, code) {
    const channels = configuredChannels();
    if (channels.length === 0) {
        throw new PhoneOtpError('PHONE_OTP_NOT_CONFIGURED', 503, 'Phone verification is not available right now.');
    }

    const attempts = [];
    for (const ch of channels) {
        try {
            const id = await deliver(ch, to, code);
            return { channel: ch, id };
        } catch (err) {
            attempts.push({ channel: ch, error: err });
            console.warn(`[phone-otp] ${ch} failed:`, err.code, err.message);
        }
    }

    const last = attempts[attempts.length - 1]?.error;
    throw new PhoneOtpError(
        last?.code || 'PHONE_OTP_FAILED',
        last?.status || 502,
        last?.userMessage || 'We could not send your code. Please try again in a moment.',
        attempts
    );
}

module.exports = { sendPhoneOtp, PhoneOtpError, channels: CHANNELS, configuredChannels };