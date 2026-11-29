'use strict';

const Razorpay = require('razorpay');
const emailService = require('./emailService');
const pushService = require('./pushService');
const notificationService = require('./notificationService');
const fieldCrypto = require('../utils/fieldCrypto');
const { restoreWithdrawal } = require('./earnerMinutesService');
const { PMLA_CONFIG, WITHDRAWAL_POLICY } = require('./runtimeConfig');

let pgPool;
let razorpay;

// Payout settings that must be complete in production when Razorpay is configured; the rzp_test_ key check
// itself lives in server.js. ALLOW_TEST_PAYMENT_KEYS=1 (staging) skips this guard.
function payoutConfigProblems(env = process.env) {
    if (env.NODE_ENV !== 'production' || env.ALLOW_TEST_PAYMENT_KEYS === '1' || !env.RAZORPAY_KEY_ID) return [];
    const problems = [];
    if (!env.RAZORPAY_KEY_SECRET) problems.push('RAZORPAY_KEY_SECRET missing');
    if (!env.RAZORPAY_ACCOUNT_NUMBER) problems.push('RAZORPAY_ACCOUNT_NUMBER missing');
    if (!env.RAZORPAY_PAYOUT_WEBHOOK_SECRET) problems.push('RAZORPAY_PAYOUT_WEBHOOK_SECRET missing');
    if (env.PAYOUT_FIELD_ENCRYPTION === 'on') {
        if (!env.PAYOUT_FIELD_HASH_KEY) problems.push('PAYOUT_FIELD_HASH_KEY missing');
        if (!env[`PAYOUT_FIELD_KEY_V${parseInt(env.PAYOUT_FIELD_KEY_CURRENT, 10) || 1}`]) problems.push('PAYOUT_FIELD_KEY_V<current> missing');
    }
    return problems;
}

function setDependencies(pool) {
    const problems = payoutConfigProblems();
    if (problems.length) {
        console.error(`[startup] Payout configuration invalid for production: ${problems.join('; ')} - exiting`);
        process.exit(1);
    }
    pgPool = pool;
    razorpay = new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID,
        key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
    startBackgroundJobs();
}

// ---------- TDS (Section 194H) ----------
// Cumulative paid total is read inside the caller's transaction; /withdraw holds the user's row
// FOR UPDATE and idx_one_active_withdrawal allows one pending/processing row per user, so the
// cumulative cannot move between this read and the INSERT.
async function computeTds(userId, requestedPaise, client) {
    if (!Number.isSafeInteger(requestedPaise) || requestedPaise < 0) {
        throw new Error('computeTds: requestedPaise must be a non-negative safe integer');
    }
    const rate = parseFloat(process.env.TDS_RATE_PCT) || 5;
    const threshold = parseInt(process.env.TDS_THRESHOLD_PAISE) || 1_500_000;

    const now = new Date();
    const fyYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    const fyStart = new Date(Date.UTC(fyYear, 3, 1));

    const { rows } = await client.query(
        `SELECT COALESCE(SUM(amount_paise), 0)::BIGINT AS fy_paid
     FROM withdrawal_requests
     WHERE user_uuid = $1 AND status = 'paid' AND paid_at >= $2`,
        [userId, fyStart]
    );

    const fyPaid = parseInt(rows[0].fy_paid);
    if (fyPaid + requestedPaise <= threshold) {
        return { tds_paise: 0, tds_applies: false };
    }

    const taxablePaise = fyPaid > threshold
        ? requestedPaise
        : requestedPaise - (threshold - fyPaid);

    return {
        tds_paise: Math.round(taxablePaise * (rate / 100)),
        tds_applies: true,
    };
}

// ---------- Payer concentration (PMLA single-payer dominance) ----------
async function computePayerConcentration(userId, client) {
    const { rows } = await client.query(
        `SELECT
       caller_uuid AS payer_uuid,
       SUM(earning_paise_awarded) AS payer_total,
       (SUM(earning_paise_awarded) * 100.0
         / NULLIF(SUM(SUM(earning_paise_awarded)) OVER (), 0)) AS pct
     FROM call_sessions
     WHERE receiver_uuid = $1
       AND status = 'ended'
       AND earning_paise_awarded > 0
       AND ended_at >= NOW() - ($2 || ' days')::INTERVAL
     GROUP BY caller_uuid
     ORDER BY payer_total DESC
     LIMIT 1`,
        [userId, PMLA_CONFIG.LOOKBACK_DAYS]
    );

    if (rows.length === 0) return { flagged: false };
    const pct = parseFloat(rows[0].pct);
    return pct > PMLA_CONFIG.SINGLE_PAYER_PCT
        ? { flagged: true, reason: 'single_payer_dominance' }
        : { flagged: false };
}

// ---------- Razorpay Contact (create once per earner) ----------
async function ensureContact(userId) {
    const { rows } = await pgPool.query(
        'SELECT name, email, phone_number, razorpay_contact_id FROM users WHERE uuid = $1',
        [userId]
    );
    const user = rows[0];
    if (user.razorpay_contact_id) return user.razorpay_contact_id;

    const { data: contact } = await razorpay.api.rq.post('/v1/contacts', {
        name: user.name,
        email: user.email,
        contact: user.phone_number,
        type: 'vendor',
    });

    await pgPool.query(
        'UPDATE users SET razorpay_contact_id = $1 WHERE uuid = $2',
        [contact.id, userId]
    );
    return contact.id;
}

// ---------- Razorpay Fund Account (fresh per withdrawal) ----------
async function createFundAccount(contactId, method) {
    if (method.upi_id) {
        const { data } = await razorpay.api.rq.post('/v1/fund_accounts', {
            contact_id: contactId,
            account_type: 'vpa',
            vpa: { address: method.upi_id },
        });
        return data;
    }

    const { data } = await razorpay.api.rq.post('/v1/fund_accounts', {
        contact_id: contactId,
        account_type: 'bank_account',
        bank_account: {
            name: method.account_holder_name,
            ifsc: method.ifsc_code,
            account_number: method.bank_account,
        },
    });
    return data;
}

// ---------- Razorpay error classification ----------
// rq is a raw axios instance, so errors carry err.response.{status, data.error}.
// A 4xx means RazorpayX refused the request and created nothing (bad VPA/IFSC, low balance
// with queue_if_low_balance:false, validation). Excluded: 409 (may be an idempotency clash with
// a payout that does exist) and 401/403/429 (our keys/rate limit - not processed, safe to retry).
// No response (network/timeout) or 5xx - outcome unknown.
function isDefiniteRejection(err) {
    const s = err?.response?.status;
    return Number.isInteger(s) && s >= 400 && s < 500 && ![401, 403, 409, 429].includes(s);
}

// Log-safe summary: status + error code only (descriptions can echo the VPA/account number).
function rzpErrorSummary(err) {
    const s = err?.response?.status;
    return s ? `HTTP ${s} ${err.response.data?.error?.code || ''}`.trim() : String(err?.code || err?.message || 'Unknown error');
}

function rzpErrorDescription(err) {
    return String(err?.response?.data?.error?.description || rzpErrorSummary(err)).slice(0, 200);
}

// ---------- initiatePayout ----------
// Calls Razorpay X Payouts API and returns { payout_id, fund_account_id }.
// Errors propagate with one of two flags set:
//   err.payoutRejected       - RazorpayX definitely created no payout -> caller fails & refunds
//   err.payoutOutcomeUnknown - payout POST may have gone through -> row stays 'processing'
//   Neither flag             - nothing was submitted -> caller reverts the row to 'pending'.
async function initiatePayout(withdrawal) {
    const upiPlain = fieldCrypto.decryptField(withdrawal.upi_id);
    const bankPlain = fieldCrypto.decryptField(withdrawal.bank_account);
    const method = upiPlain
        ? { upi_id: upiPlain }
        : {
            bank_account: bankPlain,
            ifsc_code: withdrawal.ifsc_code,
            account_holder_name: withdrawal.account_holder_name || withdrawal.saved_account_holder_name,
        };

    let fundAccountId;
    try {
        const contactId = await ensureContact(withdrawal.user_uuid);
        const saved = await pgPool.query('SELECT razorpay_fund_account_id FROM withdrawal_requests WHERE id = $1', [withdrawal.id]);
        fundAccountId = saved.rows[0]?.razorpay_fund_account_id;
        if (!fundAccountId) {
            const fa = await createFundAccount(contactId, method);
            fundAccountId = fa.id;
            await pgPool.query('UPDATE withdrawal_requests SET razorpay_fund_account_id = $1 WHERE id = $2', [fundAccountId, withdrawal.id]);
        }
    } catch (err) {
        if (isDefiniteRejection(err)) err.payoutRejected = true;
        throw err;
    }

    const transferPaise = withdrawal.amount_paise - (withdrawal.fee_paise || 0) - (withdrawal.tds_deducted_paise || 0);

    try {
        const { data: payout } = await razorpay.api.rq.post('/v1/payouts', {
            account_number: process.env.RAZORPAY_ACCOUNT_NUMBER,
            fund_account_id: fundAccountId,
            amount: transferPaise,
            currency: 'INR',
            mode: method.upi_id ? 'UPI' : (withdrawal.payout_type === 'daily' ? 'IMPS' : 'NEFT'),
            purpose: 'payout',
            queue_if_low_balance: false,
            reference_id: `bloop_wr_${withdrawal.id}`,
        }, { headers: { 'X-Payout-Idempotency': `bloop_wr_${withdrawal.id}` } });

        return { payout_id: payout.id, fund_account_id: fundAccountId };
    } catch (err) {
        const s = err?.response?.status;
        if (isDefiniteRejection(err)) err.payoutRejected = true;
        else if (![401, 403, 429].includes(s)) err.payoutOutcomeUnknown = true;
        throw err;
    }
}

// ---------- failAndRefund ----------
// Marks a withdrawal 'failed' and returns its full amount to earner_wallet_paise with a
// ledger row. client must be inside BEGIN. Only rows currently in fromStatuses move.
// Returns a notification thunk (fire after COMMIT) or null when the row wasn't eligible.
async function failAndRefund(client, withdrawalId, { reason, note = null, fromStatuses = ['processing'] }) {
    // Lock order users -> withdrawal_requests, same as POST /withdraw, so a refund and a new request
    // from the same earner cannot deadlock.
    const { rows: ownerRows } = await client.query('SELECT user_uuid FROM withdrawal_requests WHERE id = $1', [withdrawalId]);
    if (ownerRows.length === 0) return null;
    await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [ownerRows[0].user_uuid]);

    const { rows } = await client.query(
        `SELECT wr.id, wr.user_uuid, wr.amount_paise, wr.status, wr.minutes_snapshot, u.name, u.email
     FROM withdrawal_requests wr
     JOIN users u ON u.uuid = wr.user_uuid
     WHERE wr.id = $1
     FOR UPDATE OF wr`,
        [withdrawalId]
    );

    const wr = rows[0];
    if (!wr || !fromStatuses.includes(wr.status)) return null;

    const upd = await client.query(
        `UPDATE withdrawal_requests SET status = 'failed', failed_at = NOW(), admin_note = COALESCE($2, admin_note)
     WHERE id = $1 AND status = ANY($3::text[])`,
        [wr.id, note, fromStatuses]
    );
    if (upd.rowCount !== 1) return null;

    // Restore the snapshotted unpaid minutes (not paise) - under the unpaid-minutes payout
    // model, a failed/rejected withdrawal gives the minutes back, to be re-valued at whatever
    // tier is current the next time this earner requests a withdrawal.
    await restoreWithdrawal(client, { withdrawalId: wr.id, earnerId: wr.user_uuid, minutesSnapshot: wr.minutes_snapshot });

    const amountINR = wr.amount_paise / 100;
    return () => {
        pushService.sendPush(
            wr.user_uuid, 'withdrawal_failed',
            'Payment failed',
            'Your payout could not be processed. The amount has been returned to your wallet.'
        ).catch(() => { });
        emailService.sendWithdrawalFailedEmail(wr.email, wr.name, amountINR, reason || 'Payment gateway error').catch(() => { });
    };
}

// Earner-facing reason for a gateway rejection. A low-balance refusal is our float, not the
// earner's details, so don't word it as their problem.
function rejectionReasonForEarner(err) {
    const desc = rzpErrorDescription(err);
    return /balance/i.test(desc) ? 'Temporary payout issue on our side - please request the payout again.' : desc;
}

// Own-transaction wrapper used when RazorpayX definitively rejected a payout we just claimed.
async function failRejectedPayout(withdrawalId, err) {
    const client = await pgPool.connect();
    let notify = null;
    try {
        await client.query('BEGIN');
        notify = await failAndRefund(client, withdrawalId, {
            reason: rejectionReasonForEarner(err),
            note: `Payout rejected by RazorpayX (${rzpErrorSummary(err)}): ${rzpErrorDescription(err)}`.slice(0, 300),
        });
        await client.query('COMMIT');
    } catch (e) {
        await client.query('ROLLBACK').catch(() => { });
        throw e;
    } finally {
        client.release();
    }
    if (notify) setImmediate(notify);
    return !!notify;
}

// Shared catch handler for batch/admin payout attempts on a row already claimed as 'processing'.
// Returns 'failed' | 'processing' | 'pending' - the status the row ends in.
async function settlePayoutError(withdrawalId, err, payoutSubmitted) {
    if (!payoutSubmitted && err.payoutRejected && /balance/i.test(rzpErrorDescription(err))) {
        // Our RazorpayX float is short, not the earner's fault: keep the request pending for the next run and alert.
        console.error(`[payout] ALERT RazorpayX balance too low for wr-${withdrawalId} - top up the payout account`);
        await pgPool.query(
            `UPDATE withdrawal_requests SET status = 'pending', admin_note = 'RazorpayX balance low - will retry' WHERE id = $1 AND status = 'processing'`,
            [withdrawalId]
        );
        return 'pending';
    }
    if (!payoutSubmitted && err.payoutRejected) {
        await failRejectedPayout(withdrawalId, err);
        return 'failed';
    }
    const status = payoutSubmitted || err.payoutOutcomeUnknown ? 'processing' : 'pending';
    await pgPool.query(
        `UPDATE withdrawal_requests SET status = $1, admin_note = $2 WHERE id = $3 AND status = 'processing'`,
        [status, `Razorpay outcome requires review: ${rzpErrorSummary(err)}`.slice(0, 200), withdrawalId]
    );
    return status;
}

// Opens a reconciliation case (one open case per withdrawal + reason). Runs in the caller's transaction.
async function queueReconciliation(db, withdrawalId, reason, details = null) {
    await db.query(
        `INSERT INTO payout_reconciliation (withdrawal_id, reason, details)
     VALUES ($1, $2, $3)
     ON CONFLICT (withdrawal_id, reason) WHERE state = 'open' DO NOTHING`,
        [withdrawalId, reason, details ? JSON.stringify(details) : null]
    );
}

// Atomic pending -> processing claim that re-checks, in the same statement, everything the batch
// SELECT checked: a KYC revocation, ban/suspension or new review flag landing between the SELECT
// and the claim leaves the row 'pending' for admin review (nothing is paid, nothing auto-refunded).
async function claimForPayout(withdrawalId) {
    const claim = await pgPool.query(
        `UPDATE withdrawal_requests wr SET status = 'processing'
     FROM users u
     WHERE wr.id = $1 AND wr.status = 'pending' AND u.uuid = wr.user_uuid
       AND (wr.hold_until IS NULL OR wr.hold_until <= NOW())
       AND wr.flagged_for_review = FALSE
       AND u.kyc_status = 'verified'
       AND COALESCE(u.account_status, 'active') = 'active'
       AND (u.banned_until IS NULL OR u.banned_until <= NOW())
       AND COALESCE(u.gender_suspended, FALSE) = FALSE
     RETURNING wr.id`,
        [withdrawalId]
    );
    return claim.rowCount === 1;
}

// settlePayoutError for batch loops: a DB failure while settling must not abort the rest of the
// batch. The row stays 'processing' (never auto-refunded) and the stuck-payout sweep reconciles it.
async function settleSafely(tag, withdrawalId, err, payoutSubmitted) {
    try {
        return await settlePayoutError(withdrawalId, err, payoutSubmitted);
    } catch (settleErr) {
        console.error(`[${tag}] could not settle wr=${withdrawalId} (left as-is for the sweep):`, settleErr.message);
        return 'processing';
    }
}

// ---------- processWeeklyBatch ----------
// Called by cleanupService on Mondays (UTC). Redis lock guards double-run.
// Skips held and flagged rows - they need manual admin approval.
// Skips non-active (banned/deleted) accounts and revoked KYC - those rows stay 'pending'
// for admin review (approve or reject+refund); nothing is auto-refunded.
async function processWeeklyBatch() {
    // Fetch all pending rows, then release connection before external Razorpay calls.
    // This prevents holding a pool connection across network I/O that can take 1-5s per payout.
    const { rows } = await pgPool.query(
        `SELECT wr.id, wr.user_uuid, wr.amount_paise, wr.fee_paise, wr.tds_deducted_paise,
            wr.payout_type, wr.upi_id, wr.bank_account, wr.ifsc_code, wr.account_holder_name,
            u.name, u.email, u.phone_number, u.sms_notifications_enabled
     FROM withdrawal_requests wr
     JOIN users u ON u.uuid = wr.user_uuid
     WHERE wr.status = 'pending'
       AND wr.payout_type = 'weekly'
       AND (wr.hold_until IS NULL OR wr.hold_until <= NOW())
       AND wr.flagged_for_review = FALSE
       AND COALESCE(u.account_status, 'active') = 'active'
       AND (u.banned_until IS NULL OR u.banned_until <= NOW())
       AND COALESCE(u.gender_suspended, FALSE) = FALSE
       AND u.kyc_status = 'verified'
     ORDER BY wr.created_at ASC`
    );

    let processed = 0, skipped_held = 0, skipped_flagged = 0, errors = 0, failed = 0;

    for (const row of rows) {
        if (!(await claimForPayout(row.id))) continue;
        let payoutSubmitted = false;
        try {
            const { payout_id, fund_account_id } = await initiatePayout(row);
            payoutSubmitted = true;

            await pgPool.query(
                `UPDATE withdrawal_requests
         SET razorpay_payout_id = $1, razorpay_fund_account_id = $2
         WHERE id = $3`,
                [payout_id, fund_account_id, row.id]
            );

            processed++;
            setImmediate(() => {
                pushService.sendPush(
                    row.user_uuid, 'withdrawal_processing',
                    'Payment in progress', 'Your weekly payout is being processed.'
                ).catch(() => { });
            });
        } catch (err) {
            console.error(`[weekly-batch] payout failed wr=${row.id}:`, rzpErrorSummary(err));
            const outcome = await settleSafely('weekly-batch', row.id, err, payoutSubmitted);
            if (outcome === 'failed') failed++; else errors++;
        }
    }

    return { processed, skipped_held, skipped_flagged, errors, failed };
}

// ---------- processDailyBatch ----------
// Called by cleanupService every hour. Auto-approves low-risk daily payouts
// under AUTO_APPROVE_DAILY_MAX_PAISE without admin intervention.
async function processDailyBatch() {
    const ceiling = WITHDRAWAL_POLICY.AUTO_APPROVE_DAILY_MAX_PAISE;
    // Fetch all pending rows first, then release connection before external Razorpay calls.
    const { rows } = await pgPool.query(
        `SELECT wr.id, wr.user_uuid, wr.amount_paise, wr.fee_paise, wr.tds_deducted_paise,
            wr.payout_type, wr.upi_id, wr.bank_account, wr.ifsc_code, wr.account_holder_name,
            u.name, u.email, u.phone_number, u.sms_notifications_enabled, u.kyc_status
     FROM withdrawal_requests wr
     JOIN users u ON u.uuid = wr.user_uuid
     WHERE wr.status = 'pending'
       AND wr.payout_type = 'daily'
       AND (wr.hold_until IS NULL OR wr.hold_until <= NOW())
       AND wr.flagged_for_review = FALSE
       AND wr.amount_paise <= $1
       AND u.kyc_status = 'verified'
       AND COALESCE(u.account_status, 'active') = 'active'
       AND (u.banned_until IS NULL OR u.banned_until <= NOW())
       AND COALESCE(u.gender_suspended, FALSE) = FALSE
     ORDER BY wr.created_at ASC`,
        [ceiling]
    );

    let auto_processed = 0, skipped_amount_too_high = 0, skipped_held = 0,
        skipped_flagged = 0, skipped_kyc = 0, errors = 0, failed = 0;

    for (const row of rows) {
        if (!(await claimForPayout(row.id))) continue;
        let payoutSubmitted = false;
        try {
            const { payout_id, fund_account_id } = await initiatePayout(row);
            payoutSubmitted = true;

            await pgPool.query(
                `UPDATE withdrawal_requests
         SET razorpay_payout_id = $1, razorpay_fund_account_id = $2
         WHERE id = $3`,
                [payout_id, fund_account_id, row.id]
            );

            auto_processed++;
            setImmediate(() => {
                pushService.sendPush(
                    row.user_uuid, 'withdrawal_processing',
                    'Payment in progress', 'Your daily payout is being processed.'
                ).catch(() => { });
            });
        } catch (err) {
            console.error(`[daily-batch] payout failed wr=${row.id}:`, rzpErrorSummary(err));
            const outcome = await settleSafely('daily-batch', row.id, err, payoutSubmitted);
            if (outcome === 'failed') failed++; else errors++;
        }
    }

    return {
        auto_processed,
        skipped_amount_too_high,
        skipped_held,
        skipped_flagged,
        skipped_kyc,
        errors,
        failed,
    };
}

// ---------- handlePayoutWebhook ----------
// Called from paymentRoutes inside a withWebhookGuard transaction.
// client is a PoolClient already inside BEGIN.
// Returns a notification thunk (fire via setImmediate) or null (unknown payout).
async function handlePayoutWebhook(eventType, payoutEntity, client) {
    const reference = /^bloop_wr_(\d+)$/.exec(payoutEntity.reference_id || '');

    if (eventType === 'payout.failed' || eventType === 'payout.rejected' || eventType === 'payout.reversed') {
        // Refund path locks users then withdrawal_requests (as /withdraw, DELETE /payout, admin mark-failed do);
        // take the users lock first so the webhook's row lock below cannot deadlock against them.
        const { rows: pre } = await client.query(
            `SELECT user_uuid FROM withdrawal_requests
       WHERE razorpay_payout_id = $1
          OR (razorpay_payout_id IS NULL AND status = 'processing' AND id = $2)
       LIMIT 1`,
            [payoutEntity.id, reference ? reference[1] : null]
        );
        if (pre.length) await client.query('SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE', [pre[0].user_uuid]);
    }

    const { rows } = await client.query(
        `SELECT wr.id, wr.user_uuid, wr.amount_paise, wr.fee_paise, wr.tds_deducted_paise,
            wr.payout_type, wr.status, wr.razorpay_payout_id,
            u.name, u.email, u.phone_number, u.sms_notifications_enabled
     FROM withdrawal_requests wr
     JOIN users u ON u.uuid = wr.user_uuid
     WHERE wr.razorpay_payout_id = $1
        OR (wr.razorpay_payout_id IS NULL AND wr.status = 'processing' AND wr.id = $2)
     ORDER BY (wr.razorpay_payout_id = $1) DESC NULLS LAST
     FOR UPDATE OF wr`,
        [payoutEntity.id, reference ? reference[1] : null]
    );

    if (rows.length === 0) return null;

    const wr = rows[0];
    // A payout we matched by id must carry our own reference; never settle a row from a mismatched entity.
    if (reference && wr.razorpay_payout_id === payoutEntity.id && Number(reference[1]) !== Number(wr.id)) {
        console.error(`[payout-webhook] ALERT payout ${payoutEntity.id} reference ${payoutEntity.reference_id} does not match wr-${wr.id} - ignored`);
        return null;
    }
    await client.query('UPDATE withdrawal_requests SET razorpay_payout_id = $1 WHERE id = $2 AND razorpay_payout_id IS NULL', [payoutEntity.id, wr.id]);

    let notify = null;

    if (eventType === 'payout.processed') {
        if (wr.status !== 'processing') {
            if (wr.status === 'failed' || wr.status === 'rejected' || wr.status === 'cancelled') {
                // Money moved for a request we already closed (and whose minutes were restored): needs a human.
                console.error(`[payout-webhook] ALERT payout.processed for wr-${wr.id} already '${wr.status}' - possible double payment, reconcile manually`);
                await client.query(
                    `UPDATE withdrawal_requests
           SET flagged_for_review = TRUE,
               flagged_reason = COALESCE(flagged_reason, 'paid_after_failed'),
               admin_note = LEFT(COALESCE(admin_note || ' | ', '') || 'payout.processed received after ' || $2::text || ' - reconcile', 500)
           WHERE id = $1`,
                    [wr.id, wr.status]
                );
                await queueReconciliation(client, wr.id, 'paid_after_failed', {
                    payout_id: payoutEntity.id, gateway_amount: payoutEntity.amount, status_before: wr.status,
                });
            }
            return null;
        }

        const expectedNet = wr.amount_paise - (wr.fee_paise || 0) - (wr.tds_deducted_paise || 0);
        if (Number.isFinite(Number(payoutEntity.amount)) && Number(payoutEntity.amount) !== expectedNet) {
            console.error(`[payout-webhook] ALERT wr=${wr.id} gateway amount ${payoutEntity.amount} != expected ${expectedNet}`);
            await queueReconciliation(client, wr.id, 'amount_mismatch', {
                payout_id: payoutEntity.id, gateway_amount: Number(payoutEntity.amount), expected_net: expectedNet,
            });
        }

        const paidUpd = await client.query(
            `UPDATE withdrawal_requests SET status = 'paid', paid_at = NOW() WHERE id = $1 AND status = 'processing'`,
            [wr.id]
        );
        if (paidUpd.rowCount !== 1) return null;

        const grossINR = wr.amount_paise / 100;
        const tdsINR = (wr.tds_deducted_paise || 0) / 100;
        const netINR = (wr.amount_paise - (wr.fee_paise || 0) - (wr.tds_deducted_paise || 0)) / 100;

        notify = () => {
            const user = {
                phone_number: wr.phone_number,
                sms_notifications_enabled: wr.sms_notifications_enabled,
                email: wr.email,
            };
            pushService.sendPush(
                wr.user_uuid, 'withdrawal_paid',
                'Payment sent!',
                `₹${netINR.toFixed(2)} has been sent to your account.`
            ).catch(() => { });
            notificationService.notifyPayoutProcessed(user, netINR).catch(() => { });
            emailService.sendWithdrawalPaidEmail(wr.email, wr.name, grossINR, payoutEntity.id, tdsINR).catch(() => { });
        };
    } else if (eventType === 'payout.failed' || eventType === 'payout.rejected' || eventType === 'payout.reversed') {
        // payout.rejected = refused by RazorpayX/bank before any money moved; same outcome as failed.
        const reason = payoutEntity.failure_reason
            || (eventType === 'payout.reversed' ? 'Payment reversed by bank' : 'Payment gateway error');
        notify = await failAndRefund(client, wr.id, {
            reason,
            note: `RazorpayX ${eventType}: ${String(reason).slice(0, 200)}`,
            fromStatuses: eventType === 'payout.reversed' ? ['processing', 'paid'] : ['processing'],
        });
    }

    return notify;
}

// ---------- syncPayoutStatus ----------
// Admin-triggered poll for a 'processing' row: fetches the payout from RazorpayX (by stored
// payout id, else by our reference_id) and applies the result exactly like the webhook would.
// Never refunds on "not found" - the admin decides that via mark-failed.
const POLL_EVENT = {
    processed: 'payout.processed',
    failed: 'payout.failed',
    rejected: 'payout.rejected',
    reversed: 'payout.reversed',
    cancelled: 'payout.failed',
};

async function fetchGatewayPayout(withdrawal) {
    const reference = `bloop_wr_${withdrawal.id}`;
    if (withdrawal.razorpay_payout_id) {
        const { data } = await razorpay.api.rq.get(`/v1/payouts/${encodeURIComponent(withdrawal.razorpay_payout_id)}`);
        if (data.reference_id && data.reference_id !== reference) {
            throw Object.assign(new Error('Gateway payout reference does not match this withdrawal'), { referenceMismatch: true });
        }
        return data;
    }
    const { data } = await razorpay.api.rq.get('/v1/payouts', {
        params: { account_number: process.env.RAZORPAY_ACCOUNT_NUMBER, reference_id: reference },
    });
    return (data.items || []).find(p => p.reference_id === reference) || null;
}

async function syncPayoutStatus(withdrawalId) {
    const { rows } = await pgPool.query(
        'SELECT id, status, razorpay_payout_id FROM withdrawal_requests WHERE id = $1',
        [withdrawalId]
    );
    if (rows.length === 0) return { found: false, notFound: true };
    const wr = rows[0];

    const payout = await fetchGatewayPayout(wr);
    if (!payout) return { found: false, status: wr.status, gateway_status: null };

    const eventType = POLL_EVENT[payout.status];
    const client = await pgPool.connect();
    let notify = null;
    try {
        await client.query('BEGIN');
        if (eventType) {
            notify = await handlePayoutWebhook(eventType, payout, client);
        } else {
            // queued / pending / processing / scheduled - still in flight; just pin the payout id.
            await client.query(
                'UPDATE withdrawal_requests SET razorpay_payout_id = $1 WHERE id = $2 AND razorpay_payout_id IS NULL',
                [payout.id, wr.id]
            );
        }
        const { rows: after } = await client.query('SELECT status FROM withdrawal_requests WHERE id = $1', [wr.id]);
        await client.query('COMMIT');
        if (notify) setImmediate(() => Promise.resolve().then(notify).catch(() => { }));
        return { found: true, gateway_status: payout.status, payout_id: payout.id, status: after[0].status };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => { });
        throw err;
    } finally {
        client.release();
    }
}
// — Background jobs: stuck-payout sweep + nightly ledger reconciliation ———————————

const STUCK_POLL_HOURS = parseInt(process.env.STUCK_PAYOUT_POLL_HOURS, 10) || 2;

async function withAdvisoryLock(lockId, fn) {
    const client = await pgPool.connect();
    let destroy = false;
    try {
        const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [lockId]);
        if (!rows[0].ok) return null;
        try { return await fn(); }
        finally {
            // A session lock left on a pooled connection would block this job forever; drop the connection instead.
            await client.query('SELECT pg_advisory_unlock($1)', [lockId]).catch(err => {

            });
        }
    } finally {
        client.release(destroy);
    }
}
// Polls RazorpayX for 'processing' rows older than STUCK_POLL_HOURS and applies the result; logs an
// alert for any still unresolved past STUCK_ALERT_HOURS.
async function sweepStuckPayouts() {
    return withAdvisoryLock(727001, async () => {
        const { rows } = await pgPool.query(
            `SELECT id, created_at FROM withdrawal_requests
       WHERE status = 'processing' AND created_at < NOW() - make_interval(hours => $1)
       ORDER BY created_at ASC LIMIT 25`,
            [WITHDRAWAL_POLICY.STUCK_POLL_HOURS]
        );
        let resolved = 0, stillStuck = 0;
        for (const r of rows) {
            try {
                const out = await syncPayoutStatus(r.id);
                if (out.status && out.status !== 'processing') { resolved++; continue; }
            } catch (err) {
                console.error(`[payout-sweep] sync failed wr=${r.id}:`, rzpErrorSummary(err));
            }
            stillStuck++;
            if (Date.now() - new Date(r.created_at).getTime() > WITHDRAWAL_POLICY.STUCK_ALERT_HOURS * 3600 * 1000) {
                console.error(`[payout-sweep] ALERT wr-${r.id} still 'processing' after ${WITHDRAWAL_POLICY.STUCK_ALERT_HOURS}h - manual review needed`);
            }
        }
        return { checked: rows.length, resolved, stillStuck };
    });
}

// Read-only report: wallet balance vs ledger sum, withdrawals without a matching ledger debit,
// and withdrawal debits without a request. Never edits money; logs an ALERT on any drift.
async function reconcileLedgers() {
    return withAdvisoryLock(727002, async () => {
        // earner_wallet_paise is legacy/unused under the unpaid-minutes payout model (money is no
        // longer credited there at call-settlement time), so it will never sum to the ledger by
        // design - the balance-vs-ledger drift check is retired. Kept as an empty array, not
        // removed, so callers/alerting code depending on this shape don't need to change.
        const drift = [];
        const { rows: orphanRequests } = await pgPool.query(
            `SELECT wr.id FROM withdrawal_requests wr
       WHERE wr.status IN ('pending', 'processing', 'paid')
         AND NOT EXISTS (
           SELECT 1 FROM earner_wallet_ledger l
           WHERE l.user_uuid = wr.user_uuid AND l.reason = 'withdrawal'
             AND (l.reference_id = 'withdrawal:' || wr.id
                  OR (l.reference_id IS NULL AND l.change = -wr.amount_paise
                      AND l.created_at BETWEEN wr.created_at - INTERVAL '1 minute' AND wr.created_at + INTERVAL '1 minute')))
       LIMIT 200`
        );
        const { rows: orphanDebits } = await pgPool.query(
            `SELECT l.id FROM earner_wallet_ledger l
       WHERE l.reason = 'withdrawal' AND l.reference_id LIKE 'withdrawal:%'
         AND NOT EXISTS (SELECT 1 FROM withdrawal_requests wr WHERE 'withdrawal:' || wr.id = l.reference_id)
       LIMIT 200`
        );
        const report = { balanceDrift: drift.length, orphanRequests: orphanRequests.length, orphanDebits: orphanDebits.length };
        if (report.balanceDrift || report.orphanRequests || report.orphanDebits) {
            console.error('[reconcile] ALERT ledger drift', JSON.stringify(report), 'sample users:', drift.slice(0, 5).map(d => d.uuid).join(','));
        }
        return { ...report, drift: drift.slice(0, 50), orphanRequests, orphanDebits };
    });
}

// Chargeback/refund on a payer's coin purchase: hold (flag for admin review) every unpaid payout of
// earners who earned from that payer in the last 90 days. Hold only - money is never auto-clawed back.
async function holdPayoutsForReversedPayer(payerUuid, client = pgPool) {
    const { rowCount } = await client.query(
        `UPDATE withdrawal_requests
     SET flagged_for_review = TRUE,
         flagged_reason = COALESCE(flagged_reason, 'payer_chargeback_or_refund')
     WHERE status = 'pending' AND flagged_for_review = FALSE
       AND user_uuid IN (
         SELECT DISTINCT receiver_uuid FROM call_sessions
         WHERE caller_uuid = $1 AND earning_paise_awarded > 0 AND ended_at >= NOW() - INTERVAL '90 days')`,
        [payerUuid]
    );
    return rowCount;
}

let jobsStarted = false;
function startBackgroundJobs() {
    if (jobsStarted || process.env.NODE_ENV === 'test') return;
    jobsStarted = true;
    let lastReconcileDay = null;
    const tick = async () => {
        try {
            await sweepStuckPayouts();
            const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
            const day = ist.toISOString().slice(0, 10);
            if (ist.getUTCHours() === 3 && lastReconcileDay !== day) {
                lastReconcileDay = day;
                await reconcileLedgers();
            }
        } catch (err) {
            console.error('[payout-jobs] Error:', err.message);
        }
    };
    setTimeout(tick, 60_000).unref();
    setInterval(tick, 60 * 60 * 1000).unref();
}

module.exports = {
    payoutConfigProblems,
    sweepStuckPayouts,
    reconcileLedgers,
    holdPayoutsForReversedPayer,
    setDependencies,
    computeTds,
    computePayerConcentration,
    initiatePayout,
    settlePayoutError,
    failAndRefund,
    fetchGatewayPayout,
    syncPayoutStatus,
    rzpErrorSummary,
    processWeeklyBatch,
    processDailyBatch,
    handlePayoutWebhook,
    claimForPayout,
    queueReconciliation,
};
