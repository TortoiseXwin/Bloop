const EARNER_REQUIRED_CALLS = 5;
const EARNER_MIN_CALL_SECONDS = 600;

// Verified (blue tick, can view profiles) = phone OR email, for everyone.
// Earners are additionally gender-verified by completing calls of EARNER_MIN_CALL_SECONDS with
// EARNER_REQUIRED_CALLS DISTINCT payers (not referral-linked to the earner); that sets users.gender_verified.
// Chat sessions are excluded: their duration is client-reported. An admin revoke clears the flag.
async function getVerification(pgPool, userUuid) {
  const { rows } = await pgPool.query(
    `SELECT u.is_earner, u.email_verified, u.phone_verified, u.gender_verified,
            u.verification_status, u.verified_at,
            CASE WHEN u.is_earner AND u.gender_verified IS NOT TRUE THEN (
              SELECT COUNT(*)::int FROM (
                SELECT CASE WHEN cs.receiver_uuid = u.uuid THEN cs.caller_uuid ELSE cs.receiver_uuid END AS payer
                FROM call_sessions cs
                WHERE (cs.receiver_uuid = u.uuid OR cs.caller_uuid = u.uuid)
                  AND cs.status = 'ended'
                  AND cs.call_type IN ('audio', 'video')
                  AND cs.duration_seconds > $2
                  AND cs.caller_uuid <> COALESCE(cs.receiver_uuid, cs.caller_uuid)
                  AND NOT EXISTS (
                    SELECT 1 FROM users p
                    LEFT JOIN referral_codes prc ON prc.code = p.preferred_by_code
                    LEFT JOIN referral_codes erc ON erc.code = u.referred_by_code
                    WHERE p.uuid = CASE WHEN cs.receiver_uuid = u.uuid THEN cs.caller_uuid ELSE cs.receiver_uuid END
                      AND (prc.owner_uuid = u.uuid OR erc.owner_uuid = p.uuid))
                GROUP BY 1
                LIMIT $3
              ) a
            ) ELSE 0 END AS qualifying_calls
     FROM users u WHERE u.uuid = $1`,
    [userUuid, EARNER_MIN_CALL_SECONDS, EARNER_REQUIRED_CALLS]
  );
  const u = rows[0];
  if (!u) return null;

  const checklist = {
    email_verified: !!u.email_verified,
    phone_verified: !!u.phone_verified,
  };
  let genderVerified = !!u.gender_verified;
  if (u.is_earner) {
    const completed = genderVerified ? EARNER_REQUIRED_CALLS : u.qualifying_calls;
    checklist.qualifying_calls = {
      met: completed >= EARNER_REQUIRED_CALLS,
      completed,
      required: EARNER_REQUIRED_CALLS,
      min_minutes: EARNER_MIN_CALL_SECONDS / 60,
    };
    genderVerified = checklist.qualifying_calls.met;
  }

  return {
    role: u.is_earner ? 'earner' : 'payer',
    status: (checklist.email_verified || checklist.phone_verified) ? 'verified' : 'unverified',
    email_verified: checklist.email_verified,
    phone_verified: checklist.phone_verified,
    gender_verified: genderVerified,
    stored_status: u.verification_status,
    stored_gender_verified: !!u.gender_verified,
    verified_at: u.verified_at,
    checklist,
  };
}

async function recomputeVerification(pgPool, userUuid) {
  const v = await getVerification(pgPool, userUuid);
  if (!v) return v;
  const genderNewlyMet = v.gender_verified && !v.stored_gender_verified;
  delete v.stored_gender_verified;
  if (v.status === v.stored_status && !genderNewlyMet) return v;
  const { rows } = await pgPool.query(
    `UPDATE users
     SET verification_status = $2,
         verified_at = CASE WHEN $2 = 'verified' THEN COALESCE(verified_at, NOW()) ELSE NULL END,
         gender_verified = (gender_verified IS TRUE) OR $3
     WHERE uuid = $1
     RETURNING verified_at`,
    [userUuid, v.status, genderNewlyMet]
  );
  if (genderNewlyMet) {
    await pgPool.query(
      `INSERT INTO verification_events (user_uuid, kind, method, result, details)
       VALUES ($1, 'gender', 'distinct_payer_calls', 'verified', $2)`,
      [userUuid, JSON.stringify({ required: EARNER_REQUIRED_CALLS, min_seconds: EARNER_MIN_CALL_SECONDS })]
    ).catch(err => console.error('[verification] event log failed:', err.message));
  }
  v.stored_status = v.status;
  v.verified_at = rows[0]?.verified_at ?? null;
  return v;
}

// The same verified rule as getVerification().status, as SQL for per-row list queries.
// `alias` is a table prefix such as 'u'.
function verifiedSql(alias = '') {
  return `(${alias}email_verified IS TRUE OR ${alias}phone_verified IS TRUE)`;
}

/** Cheap verified check for list endpoints (no earner call count). */
async function isVerified(pgPool, userUuid) {
  const { rows } = await pgPool.query(`SELECT ${verifiedSql()} AS verified FROM users WHERE uuid = $1`, [userUuid]);
  return rows[0]?.verified === true;
}

function recomputeVerificationAsync(pgPool, ...userUuids) {
  for (const id of userUuids) {
    if (!id) continue;
    recomputeVerification(pgPool, id)
      .catch(err => console.error('[verification] recompute failed for', id, err.message));
  }
}

module.exports = {
  EARNER_REQUIRED_CALLS,
  EARNER_MIN_CALL_SECONDS,
  getVerification,
  recomputeVerification,
  recomputeVerificationAsync,
  verifiedSql,
  isVerified,
};