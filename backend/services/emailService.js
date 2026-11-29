/**
 * Email service - renders templates and hands them to the provider orchestrator
 * (services/email: Resend primary, Brevo fallback; order configurable via EMAIL_PROVIDERS).
 * All sends are non-blocking: callers should .catch(() => {}) and never await
 * if the email is not critical to the user flow.
 *
 * Requires env var: RESEND_API_KEY and/or BREVO_API_KEY
 * Requires env var: FRONTEND_URL (e.g. http://localhost:5173 or https://yourdomain.com)
 */

const emailProvider = require('./email');

const FROM_ADDRESS = process.env.EMAIL_FROM || 'Bloop <hello@bloop.app>';
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// User-controlled text (names, payout reasons, admin notes) goes into HTML bodies; escape it.
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// OTP emails are not best-effort: a caller that asked for one must learn it could not be sent.
function notConfiguredError() {
  return Object.assign(new Error('No email provider is configured'), { code: 'EMAIL_NOT_CONFIGURED', status: 503 });
}

// Back-compat shim: templates below call getResend().emails.send({ from, to, subject, html }).
// Route every send through the provider orchestrator so the fallback covers outages/quota.
function getResend() {
  if (!emailProvider.isConfigured()) return null;
  return { emails: { send: (opts) => emailProvider.deliverEmail(opts) } };
}

/**
 * Send welcome email after registration.
 */
async function sendWelcomeEmail(to, name) {
  const resend = getResend();
  if (!resend) return; // not configured yet - skip silently

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Welcome to Bloop, ${name} 🎉`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:24px;">Hey ${esc(name)}! 👋</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 20px;">
          Welcome to <strong style="color:#667eea">Bloop</strong> - the only dating app where
          <em>even we/em> can't read your messages. Your conversations are end-to-end encrypted
          using the same technology as Signal.
        </p>
        <a href="${FRONTEND_URL}" style="display:inline-block;padding:12px 28px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          Start meeting people →
        </a>
        <p style="color:rgba(255,255,255,0.4);font-size:12px;margin-top:32px;line-height:1.6;">
          🔒 Your messages are encrypted before they leave your device.<br>
          Bloop never stores your readable messages - not even for support requests.
        </p>
      </div>
    `,
  });
}

/**
 * Send gender verification OTP email.
 */
async function sendGenderOtpEmail(to, name, code) {
  const resend = getResend();
  if (!resend) throw notConfiguredError();

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Your Bloop verification code: ${code}`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">Verify your gender</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 24px;">
          Hi ${esc(name)}, here is your 6-digit verification code. It expires in <strong>10 minutes</strong>.
        </p>
        <div style="display:inline-block;padding:18px 32px;background:linear-gradient(135deg,#7c3aed,#6366f1);border-radius:14px;font-size:32px;font-weight:800;letter-spacing:10px;color:#fff;margin-bottom:24px;">
          ${code}
        </div>
        <p style="color:rgba(255,255,255,0.4);font-size:12px;margin:0;line-height:1.6;">
          If you didn't request this, you can safely ignore this email.<br>
          Never share this code with anyone.
        </p>
      </div>
    `,
  });
}

/**
 * Send login OTP email for 2FA verification.
 */
// Complexity is 4 Everything is cool!
async function sendLoginOtpEmail(to, name, code) {
  const resend = getResend();
  if (!resend) throw notConfiguredError();

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `${code} - your Bloop sign-in code`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">Sign-in verification</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 24px;">
          Hi ${esc(name || 'there')}, enter this code to complete your Bloop sign-in.
          It expires in <strong>10 minutes</strong>.
        </p>
        <div style="display:inline-block;padding:18px 32px;background:linear-gradient(135deg,#7c3aed,#6366f1);border-radius:14px;font-size:32px;font-weight:800;letter-spacing:10px;color:#fff;margin-bottom:24px;">
          ${code}
        </div>
        <p style="color:rgba(255,255,255,0.4);font-size:12px;margin:0;line-height:1.6;">
          If you didn't attempt to sign in, someone may have your password - change it immediately.<br>
          Never share this code with anyone.
        </p>
      </div>
    `,
  });
}

// Complexity is 4.1 Everything is cool!
async function sendWithdrawalPaidEmail(to, name, amountINR, payoutId, tdsINR = 0) {
  const resend = getResend();
  if (!resend) return;

  const netINR = (amountINR - tdsINR).toFixed(2);
  const tdsBlock = tdsINR > 0
    ? `<p style="color:rgba(255,255,255,0.5);font-size:13px;margin:4px 0 0;">TDS deducted (Sec. 194H): ₹${tdsINR.toFixed(2)} &nbsp;|&nbsp; Net transferred: <strong style="color:#a78bfa;">₹${netINR}</strong></p>`
    : '';

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Service fee payment of ₹${netINR} sent - Bloop`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">Payment sent! 💸</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 16px;">
          Hi ${esc(name)}, your service fee payment of <strong style="color:#667eea;">₹${parseFloat(amountINR).toFixed(2)}</strong>
          has been processed and sent to your account.
        </p>
        ${tdsBlock}
        <p style="color:rgba(255,255,255,0.4);font-size:12px;margin-top:24px;line-height:1.6;">
          Payout reference: ${esc(payoutId || 'N/A')}<br>
          Allow 1-2 business days for NEFT; IMPS is usually instant.
        </p>
        <a href="${FRONTEND_URL}/earnings" style="display:inline-block;margin-top:20px;padding:12px 28px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          View earnings →
        </a>
      </div>
    `,
  });
}

async function sendWithdrawalFailedEmail(to, name, amountINR, reason) {
  const resend = getResend();
  if (!resend) return;

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Payout of ₹${parseFloat(amountINR).toFixed(2)} failed - Bloop`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">Payout failed</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 16px;">
          Hi ${esc(name)}, your payout of <strong style="color:#f87171;">₹${parseFloat(amountINR).toFixed(2)}</strong> could not be processed. The amount has been returned to your wallet.
        </p>
        <p style="color:rgba(255,255,255,0.5);font-size:13px;">
          Reason: ${esc(reason || 'Payment gateway error')}
        </p>
        <a href="${FRONTEND_URL}/earnings" style="display:inline-block;margin-top:24px;padding:12px 28px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          Try again →
        </a>
      </div>
    `,
  });
}

async function sendWithdrawalRejectedEmail(to, name, amountINR, adminNote) {
  const resend = getResend();
  if (!resend) return;

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Payout request rejected - Bloop`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">Payout request not approved</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 16px;">
          Hi ${esc(name)}, your payout request of <strong style="color:#f87171;">₹${parseFloat(amountINR).toFixed(2)}</strong> was not approved. The amount has been returned to your wallet.
        </p>
        ${adminNote ? `<p style="color:rgba(255,255,255,0.5);font-size:13px;">Note: ${esc(adminNote)}</p>` : ''}
        <a href="${FRONTEND_URL}/earnings" style="display:inline-block;margin-top:24px;padding:12px 28px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          View wallet →
        </a>
      </div>
    `,
  });
}

async function sendKycApprovedEmail(to, name) {
  const resend = getResend();
  if (!resend) return;

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `KYC approved - you can now receive payouts on Bloop`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">KYC approved ✅</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 16px;">
          Hi ${esc(name)}, your identity verification is complete. You can now request payouts from your Bloop wallet.
        </p>
        <a href="${FRONTEND_URL}/earnings" style="display:inline-block;margin-top:8px;padding:12px 28px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          Request payout →
        </a>
      </div>
    `,
  });
}

async function sendKycRejectedEmail(to, name, reason) {
  const resend = getResend();
  if (!resend) return;

  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `KYC not approved - action required on Bloop`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">KYC not approved</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 16px;">
          Hi ${esc(name)}, we were unable to verify your identity. Please resubmit your PAN and Aadhaar details.
        </p>
        ${reason ? `<p style="color:rgba(255,255,255,0.5);font-size:13px;">Reason: ${esc(reason)}</p>` : ''}
        <a href="${FRONTEND_URL}/earnings" style="display:inline-block;margin-top:24px;padding:12px 28px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          Resubmit KYC →
        </a>
      </div>
    `,
  });
}

/**
 * Send email verification magic link.
 * token - a short-lived signed token stored in Redis; expires in 24 h.
 */
// Complexity is 6.1 Its time to do something.
async function sendEmailVerificationEmail(to, name, token) {
  const resend = getResend();
  if (!resend) throw new Error('RESEND_API_KEY is not configured');

  const verifyUrl = `${FRONTEND_URL}/verify-email?token=${encodeURIComponent(token)}`;

  // Resend v6 resolves with { data, error } instead of throwing - surface the error
  const { error } = await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Verify your Bloop email`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">Confirm your email</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 24px;">
          Hi ${esc(name)}, just one click to verify your Bloop email address.
          This link expires in <strong>24 hours</strong>.
        </p>
        <a href="${verifyUrl}" style="display:inline-block;padding:14px 32px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          Verify email →
        </a>
        <p style="color:rgba(255,255,255,0.4);font-size:12px;margin-top:32px;line-height:1.6;">
          If you didn't create a Bloop account, you can safely ignore this email.<br>
          Button not working? Copy this link: ${verifyUrl}
        </p>
      </div>
    `,
  });
  if (error) throw new Error(`${error.name || 'resend_error'}: ${error.message}`);
  return verifyUrl;
}

async function sendPasswordResetEmail(to, name, token) {
  const resend = getResend();
  if (!resend) throw new Error('No email provider is configured');

  const resetUrl = `${FRONTEND_URL}/reset-password?token=${encodeURIComponent(token)}`;
  await resend.emails.send({
    from: FROM_ADDRESS,
    to,
    subject: `Reset your Bloop password`,
    html: `
      <div style="font-family:-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;background:#0f0f1a;border-radius:16px;color:#fff;">
        <h2 style="margin:0 0 8px;font-size:22px;">Reset your password</h2>
        <p style="color:rgba(255,255,255,0.7);line-height:1.7;margin:0 0 24px;">
          Hi ${esc(name)}, tap below to choose a new password. This link works once and expires in <strong>30 minutes</strong>.
        </p>
        <a href="${resetUrl}" style="display:inline-block;padding:14px 32px;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;text-decoration:none;border-radius:10px;font-weight:700;font-size:15px;">
          Reset password →
        </a>
        <p style="color:rgba(255,255,255,0.4);font-size:12px;margin-top:32px;line-height:1.6;">
          If you didn't ask for this, ignore this email - your password stays the same.<br>
          Button not working? Copy this link: ${resetUrl}
        </p>
      </div>
    `,
  });
  return resetUrl;
}

module.exports = {
  isConfigured: () => emailProvider.isConfigured(),
  sendPasswordResetEmail,
  sendWelcomeEmail,
  sendGenderOtpEmail,
  sendLoginOtpEmail,
  sendWithdrawalPaidEmail,
  sendWithdrawalFailedEmail,
  sendWithdrawalRejectedEmail,
  sendKycApprovedEmail,
  sendKycRejectedEmail,
  sendEmailVerificationEmail,
};