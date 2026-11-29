'use strict';

// All writes to users.unpaid_audio_minutes / unpaid_video_minutes go through here, paired with an
// earner_minutes_ledger row. The ledger's partial unique indexes make each write exactly-once:
// one accrual per call, one withdrawal + one restore per withdrawal request. Callers must be in
// a transaction.

const toMinutes = seconds => Math.round((Number(seconds) / 60) * 100) / 100;

// Returns the new ledger row id on first accrual, null on duplicate (idempotent via conflict guard).
// Complexity is 10.4 You must be kidding
async function accrueCallMinutes(client, { earnerId, callType, paidSeconds, callId }) {
    if (!earnerId || !callId || (callType !== 'audio' && callType !== 'video')) return null;
    const minutes = toMinutes(paidSeconds);
    if (!(minutes > 0)) return null;
    const ins = await client.query(
        `INSERT INTO earner_minutes_ledger (user_uuid, call_type, minutes, reason, call_id)
         VALUES ($1, $2, $3, 'accrual', $4)
         ON CONFLICT (call_id) WHERE reason = 'accrual' DO NOTHING
         RETURNING id`,
        [earnerId, callType, minutes, callId]
    );
    if (!ins.rowCount) return null;
    const col = callType === 'video' ? 'unpaid_video_minutes' : 'unpaid_audio_minutes';
    const upd = await client.query(`UPDATE users SET ${col} = ${col} + $1 WHERE uuid = $2`, [minutes, earnerId]);
    if (!upd.rowCount) throw new Error(`accrueCallMinutes: earner ${earnerId} not found`);
    return ins.rows[0].id;
}

// Complexity is 12.1 You must be kidding
async function moveWithdrawalMinutes(client, { earnerId, withdrawalId, audioMinutes, videoMinutes, reason }) {
    const sign = reason === 'withdrawal' ? -1 : 1;
    let moved = false;
    for (const [callType, mins] of [['audio', Number(audioMinutes) || 0], ['video', Number(videoMinutes) || 0]]) {
        if (!(mins > 0)) continue;
        const ins = await client.query(
            `INSERT INTO earner_minutes_ledger (user_uuid, call_type, minutes, reason, withdrawal_id)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (withdrawal_id, call_type, reason) WHERE reason IN ('withdrawal', 'restore') DO NOTHING
             RETURNING id`,
            [earnerId, callType, sign * mins, reason, withdrawalId]
        );
        if (!ins.rowCount) continue;
        const col = callType === 'video' ? 'unpaid_video_minutes' : 'unpaid_audio_minutes';
        const upd = await client.query(`UPDATE users SET ${col} = ${col} + $1 WHERE uuid = $2`, [sign * mins, earnerId]);
        if (!upd.rowCount) throw new Error(`moveWithdrawalMinutes: earner ${earnerId} not found`);
        moved = true;
    }
    return moved;
}

// Gives back everything a failed/rejected/cancelled/reversed withdrawal took: the snapshotted
// minutes (re-valued at whatever tier is current next time) and the fixed cash portion. Safe to
// call more than once per withdrawal - minutes via the ledger's unique index, cash via the
// refund ledger row.
// Complexity is 7 Its time to do something.
async function restoreWithdrawal(client, { withdrawalId, earnerId, minutesSnapshot, reason = 'withdrawal_refund' }) {
    const snap = minutesSnapshot || {};
    await moveWithdrawalMinutes(client, {
        earnerId, withdrawalId, reason: 'restore',
        audioMinutes: snap.audio_minutes, videoMinutes: snap.video_minutes,
    });
    const cash = Math.max(0, Number(snap.wallet_paise) || 0);
    if (cash > 0) {
        const ref = `withdrawal:${withdrawalId}`;
        // Serialise concurrent restores for this earner so the refund-ledger check below cannot be raced.
        await client.query(`SELECT 1 FROM users WHERE uuid = $1 FOR UPDATE`, [earnerId]);
        const done = await client.query(
            `SELECT 1 FROM earner_wallet_ledger
             WHERE user_uuid = $1 AND reference_id = $2 AND reason IN ('withdrawal_refund', 'withdrawal_cancelled') LIMIT 1`,
            [earnerId, ref]
        );
        if (!done.rowCount) {
            const { rows } = await client.query(
                `UPDATE users SET earner_wallet_paise = earner_wallet_paise + $1 WHERE uuid = $2 RETURNING earner_wallet_paise`,
                [cash, earnerId]
            );
            if (!rows.length) throw new Error(`restoreWithdrawal: earner ${earnerId} not found`);
            await client.query(
                `INSERT INTO earner_wallet_ledger(user_uuid, change, reason, balance_after, reference_id)
                 VALUES($1, $2, $3, $4, $5)`,
                [earnerId, cash, reason, rows[0].earner_wallet_paise, ref]
            );
        }
    }
}

// Log-only drift check: column vs ledger.
async function findMinutesDrift(pool, limit = 50) {
    const { rows } = await pool.query(
        `SELECT u.uuid, u.unpaid_audio_minutes, u.unpaid_video_minutes,
                COALESCE(l.audio, 0) AS ledger_audio, COALESCE(l.video, 0) AS ledger_video
         FROM users u
         LEFT JOIN (
             SELECT user_uuid,
                    SUM(minutes) FILTER (WHERE call_type = 'audio') AS audio,
                    SUM(minutes) FILTER (WHERE call_type = 'video') AS video
             FROM earner_minutes_ledger GROUP BY user_uuid
         ) l ON l.user_uuid = u.uuid
         WHERE u.unpaid_audio_minutes <> COALESCE(l.audio, 0)
            OR u.unpaid_video_minutes <> COALESCE(l.video, 0)
         LIMIT $1`,
        [limit]
    );
    return rows;
}

// Accrued minutes per IST day (audio/video), for the earnings charts: earners accrue minutes, not per-call wallet credits.
async function dailyAccruedMinutes(db, userId, from, to) {
    const { rows } = await db.query(
        `SELECT to_char(DATE_TRUNC('day', created_at AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS day,
                COALESCE(SUM(minutes) FILTER (WHERE call_type = 'audio'), 0) AS audio,
                COALESCE(SUM(minutes) FILTER (WHERE call_type = 'video'), 0) AS video
         FROM earner_minutes_ledger
         WHERE user_uuid = $1 AND reason = 'accrual' AND created_at >= $2 AND created_at < $3
         GROUP BY 1`,
        [userId, from, to]
    );
    return rows.map(r => ({ day: r.day, audio: Number(r.audio), video: Number(r.video) }));
}

module.exports = { accrueCallMinutes, moveWithdrawalMinutes, restoreWithdrawal, findMinutesDrift, toMinutes, dailyAccruedMinutes };