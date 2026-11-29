/**
 * Unified notification service — sends via Resend (email) and/or Twilio SMS.
 * Respects the user's sms_notifications_enabled flag.
 * Phone numbers must be in E.164 format stored in users.phone_number.
 */

const smsService = require('./smsService');

// SMS is best-effort: failures are logged (never the phone number) and never thrown to the caller.
const logSmsFailure = (what) => (err) => console.error(`[notificationService] ${what} SMS failed:`, err?.message || err);

/**
 * Notify user when their payout is processed.
 * @param {{ phone_number, sms_notifications_enabled, email }} user
 * @param {number} amountINR
 */
async function notifyPayoutProcessed(user, amountINR) {
  if (user.phone_number && user.sms_notifications_enabled) {
    await smsService.sendPayoutNotification(user.phone_number, amountINR).catch(logSmsFailure('payout'));
  }
}

/**
 * Notify user when referral commission is credited.
 * @param {{ phone_number, sms_notifications_enabled }} user
 * @param {number} amountINR
 */

module.exports = {
  notifyPayoutProcessed,
};