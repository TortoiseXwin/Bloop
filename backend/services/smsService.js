/**
 * SMS service - wraps Twilio for OTP delivery and transactional notifications.
 * Requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER in .env
 * If env vars are absent the service degrades gracefully (logs + no-op).
 */

const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER } = process.env;

let twilioClient = null;

function getClient() {
  if (twilioClient) return twilioClient;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN) return null;
  const twilio = require('twilio');
  twilioClient = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
  return twilioClient;
}

// Twilio error codes -> what we can honestly tell the user
const TWILIO_ERRORS = {
  21211: { status: 400, message: 'That phone number is not valid or cannot receive SMS.' },
  21214: { status: 400, message: 'That phone number cannot receive SMS.' },
  21614: { status: 400, message: 'That number is not a mobile number that can receive SMS.' },
  21408: { status: 422, message: 'SMS to this country is not enabled yet.' },
  21608: { status: 422, message: 'SMS can only be sent to pre-approved numbers right now.' },
  21610: { status: 422, message: 'This number has opted out of SMS.' },
  21612: { status: 422, message: 'SMS cannot be delivered to this number.' },
  20003: { status: 503, message: 'SMS service is misconfigured.' },
};

class SmsError extends Error {
  constructor(code, status, userMessage, cause) {
    super(cause || userMessage);
    this.name = 'SmsError';
    this.code = code;
    this.status = status;
    this.userMessage = userMessage;
  }
}

function isConfigured() {
  return !!(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_FROM_NUMBER);
}

// Throws SmsError on any failure so callers that need delivery can tell the user the truth.
async function deliverSMS(to, body) {
  if (!isConfigured()) throw new SmsError('SMS_NOT_CONFIGURED', 503, 'SMS service is not available right now.');
  try {
    const msg = await getClient().messages.create({ body, from: TWILIO_FROM_NUMBER, to });
    console.log('[sms] sent', msg.sid, 'to', `${String(to).slice(0, 3)}****${String(to).slice(-3)}`);
    return msg.sid;
  } catch (err) {
    console.error('[sms] send failed:', err.code, err.message);
    const known = TWILIO_ERRORS[err.code];
    throw new SmsError(
      String(err.code || 'SMS_FAILED'),
      known?.status || 502,
      known?.message || 'We could not send the SMS. Please try again in a moment.',
      err.message
    );
  }
}

/**
 * Send an SMS message. Best-effort: never throws, returns null on failure.
 * @param {string} to   E.164 phone number (e.g. +919876543210)
 * @param {string} body Message text (max 160 chars for single segment)
 */
async function sendSMS(to, body) {
  try {
    return await deliverSMS(to, body);
  } catch {
    return null;
  }
}

/**
 * Send a 6-digit OTP via SMS. Throws SmsError if the message could not be handed to the carrier.
 * @param {string} to  E.164 phone number
 * @param {string} otp The OTP string to send
 */
async function sendOtp(to, otp) {
  const body = `Your Bloop verification code is: ${otp}. It expires in 10 minutes. Do not share this code.`;
  return deliverSMS(to, body);
}

/**
 * Notify a user that a match was found (only if they have SMS enabled).
 * @param {string} to   E.164 phone number
 * @param {string} mode e.g. 'audio', 'video', 'chat'
 */

/**
 * Notify a user their payout was processed.
 * @param {string} to     E.164 phone number
 * @param {number} amount Amount in INR
 */
async function sendPayoutNotification(to, amount) {
  const body = `Bloop: Your payout of ₹${amount} has been processed. Check your account!`;
  return sendSMS(to, body);
}

/**
 * Notify a user their referral commission was credited.
 * @param {string} to     E.164 phone number
 * @param {number} amount Amount in INR
 */

module.exports = {
  SmsError,
  isConfigured,
  sendSMS,
  sendOtp,
  sendPayoutNotification,
};