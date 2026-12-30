// Cleanup Service - Periodic deletion of old messages and data
// This runs at scheduled intervals to reduce database costs

const mm = require('./matchmakingService');
const tierService = require('./tierService');
const { recomputeVerificationAsync, EARNER_MIN_CALL_SECONDS } = require('./verificationService');
const {
    payerRate, switchSplit, lockPayerBalance, fundedSecondsFor,
    settlePaidCall, settleFreeCall, afterPaidSettle, afterFreeSettle,
} = require('./callBillingService');
const coinHolds = require('./coinHoldService');
const { findMinutesDebt } = require('./earnerMinutesService');
const presence = require('./presence');
const { runLocked } = require('./redisLock');
const callPause = require('./callPause');
const chatRules = require('./chatRules');

const { CALL_BILLING, WALLET_POLICY } = require('./runtimeConfig');

let pgPool;
let redisDb; // module-level Redis client for new sweepers
let ioInstance; // Socket.IO server - injected so billing sweeper can emit force-end
let cleanupInterval;
let sweepInterval;
let mmSweepInterval;
let billingInterval;

// Per-call setTimeout handles - keyed by callId. Lives on one worker; if the worker
// that registered a timer crashes, the 10s sweeper acts as the fallback safety net.
const billingTimers = new Map();

// Non-blocking SCAN based alternative to the O(N)-blocking KEYS command.
// Uses cursor iteration so it never blocks Redis on large keyspaces.
async function scanRedisKeys(pattern) {
    const keys = [];
    let cursor = 0;
    do {
        const reply = await redisDb.scan(cursor, { MATCH: pattern, COUNT: 100 });
        cursor = reply.cursor;
        if (reply.keys) keys.push(...reply.keys);
    } while (cursor !== 0);
    return keys;
}

// Compare-and-delete: by the time a sweeper settles a call, its users may already be in a newer one.
const DEL_IF_EQUALS_LUA = "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0";

const FREE_CALL_MODES = new Set(['earner_free', 'timepass']);
// Free-call settlement moved to callBillingService.settleFreeCall (shared with POST /calls/end).

function clearActiveCallMarkers(callId, ...userIds) {
    for (const uid of userIds) {
        if (!uid) continue;
        redisDb.eval(DEL_IF_EQUALS_LUA, { keys: [`call:user:${uid}:active`], arguments: [String(callId)] }).catch(() => { });
    }
}

// Initialize the cleanup service
function initCleanupService(pool, redisClient, io) {
    pgPool = pool;
    redisDb = redisClient;
    ioInstance = io;

    // Skip all sweeper intervals in test environment - they race with test transactions
    // and cause lock contention (FOR UPDATE waits) that makes tests time out.
    if (process.env.NODE_ENV === 'test') return;

    // Message cleanup runs every hour so the 24h ephemeral window is honored tightly.
    // Full cleanup (guests, expiry, etc.) runs every 24 hours.
    const hourMs = 60 * 60 * 1000;
    const dayMs = 24 * 60 * 60 * 1000;

    console.log('Cleanup service initialized - messages hourly, full cleanup every 24 hours');

    // Full cleanup: once per day across all workers. A restart within 23 h skips the startup run.
    const fullCleanup = () => withRedisLock('lock:cleanup:full', 23 * 60 * 60, runCleanup);
    fullCleanup();
    cleanupInterval = setInterval(fullCleanup, dayMs);

    // Hourly: delete all messages older than 24h (ephemeral for everyone)
    setInterval(() => withRedisLock('lock:cleanup:ephemeral', 55 * 60, deleteEphemeralMessages), hourMs);

    // Every sweep below is shared state, so each tick runs on one worker (lock TTL just under the interval).
    // The stale-earner sweep runs every 30 s from server.js; it isn't repeated here.
    if (redisClient) {
        // Premium chat thread sweep - runs every 5 minutes.
        // sweepExpiredChatThreads disabled: threads now have 1-year expiry (effectively permanent).
        setInterval(() => withRedisLock('lock:sweep:chat_threads', 270, async () => {
            await sweepBothDeletedThreads().catch(err =>
                console.error('[chat-delete-sweep] Error:', err.message)
            );
        }), 5 * 60 * 1000);

        // Premium chat message retention sweep - runs every hour.
        // Only active when PREMIUM_CHAT_RETENTION_ENABLED=true.
        const premiumRetention = () => withRedisLock('lock:sweep:chat_retention', 55 * 60, () =>
            sweepExpiredPremiumMessages().catch(err =>
                console.error('[chat-retention-sweep] Error:', err.message)
            )
        );
        setInterval(premiumRetention, hourMs);
        premiumRetention();

        // Matchmaking maintenance sweepers - runs every 5 minutes.
        mmSweepInterval = setInterval(() => withRedisLock('lock:sweep:mm_maintenance', 270, async () => {
            await Promise.all([
                sweepOrphanCallSessions().catch(err =>
                    console.error('[mm-sweep:orphan-calls] Error:', err.message)
                ),
                sweepOrphanActiveCalls().catch(err =>
                    console.error('[mm-sweep:orphan-active-calls] Error:', err.message)
                ),
                // Stale-payer sweep + bucket-depth reconcile share one payer-queue SCAN pass.
                sweepPayerQueue().catch(err =>
                    console.error('[mm-sweep:payer-queue] Error:', err.message)
                ),
            ]);
        }), 5 * 60 * 1000);
        console.log('Matchmaking maintenance sweepers initialized - running every 5 minutes');

        // Chat rules sweepers: ignore tracking (Away status) and offline wipe queue.
        // Runs every 15 s on one worker. Moved here from the socket layer so they fire
        // even when the socket layer hasn't initialized (e.g. worker-only processes).
        setInterval(() => withRedisLock('lock:chat_rules_tick', 12, async () => {
            await Promise.all([
                chatRules.sweepIgnores(redisDb).catch(err => console.error('[chat-rules] sweep:', err.message)),
                chatRules.runDueWipes(pgPool, redisDb, ioInstance, presence)
                    .catch(err => console.error('[chat-rules] wipe:', err.message)),
            ]);
        }), 15_000);

        // Startup sweep: catch calls that went orphan while the server was down.
        // Uses a 5-minute threshold so recently-crashed calls are caught on the first boot,
        // without waiting for the next 5-minute msSweepInterval tick. One worker per boot.
        setTimeout(() => withRedisLock('lock:sweep:startup:orphan', 60, () =>
            sweepOrphanActiveCalls().catch(err =>
                console.error('[mm-sweep:startup-orphan] Error:', err.message)
            )
        ), 8_000);

        // Billing watchdog sweep - runs every 10 s. Finds active calls whose payer
        // has run out of coins (registered in the Redis sorted set call:billing:watchlist
        // by PUT /calls/:callId/start), bills both parties, and emits call:force_end.
        billingInterval = setInterval(() => withRedisLock('lock:sweep:billing', 8, () =>
            sweepOverdueCallBilling().catch(err =>
                console.error('[billing-sweep] Error:', err.message)
            )
        ), 10_000);
        console.log('🔔 Billing watchdog sweeper initialized - running every 10 seconds (per-call timers fire at exact exhaustion)');

        // Coin-hold janitor - every minute: releases holds stranded by a dead process or a call that
        // never started, and repairs a coin_hold column stuck above its ledger.
        setInterval(() => withRedisLock('lock:sweep:coin_holds', 55, () =>
            coinHolds.janitor(pgPool).catch(err => console.error('[coinHold:janitor] Error:', err.message))
        ), 60_000);

        // Payment safety nets + money reconciliation, each guarded by a short Redis lock so only one instance runs.
        setInterval(() => {
            withRedisLock('lock:sweep:payments', 9 * 60, sweepStuckPaymentOrders).catch(err => console.error('[payments-sweep] Error:', err.message));
        }, 10 * 60 * 1000);
        setInterval(() => {
            withRedisLock('lock:reconcile:balances', 23 * 60 * 60, reconcileBalances).catch(err => console.error('[reconcile] Error:', err.message));
        }, hourMs);

        // Weekly withdrawal batch - fires every Monday UTC.
        // Complexity is 5.2 it's time to do something...
        setInterval(async () => {
            try {
                if (new Date().getUTCDay() !== 1) return;
                const dateKey = new Date().toISOString().slice(0, 10);
                const lockKey = 'withdrawal:weekly_batch:date';
                // Atomic SET ... GET: only the instance that swaps in today's value runs the batch
                // (a separate GET then SET 2et two instances both pass the check).
                if (await redisDb.set(lockKey, dateKey, { EX: 25 * 60 * 60, GET: true }) === dateKey) return;
                const ws = require('./withdrawalService');
                const result = await ws.processWeeklyBatch();
                console.log(`[weekly-batch] processed: ${result.processed}, failed: ${result.failed ?? 0}, errors: ${result.errors}`);
            } catch (err) {
                console.error('[weekly-batch] Error:', err.message);
            }
        }, dayMs);
        console.log('📅 Weekly withdrawal batch: initialized - runs every Monday UTC');

        // Weekly performance bonus for the previous ISO week (WEEKLY_BONUS_ENABLED). Idempotent per
        // (earner, week), so running every 6 h retries any earner that failed earlier in the week.
        setInterval(() => withRedisLock('lock:sweep:weekly_bonus', 5 * 60 * 60, () =>
            tierService.runWeeklyBonuses(pgPool).catch(err => console.error('[weekly-bonus] Error:', err.message))
        ), 6 * 60 * 60 * 1000);

        // Daily auto-approval batch - runs every hour.
        // Complexity is 7.1 it's time to do something...
        setInterval(async () => {
            try {
                const hourKey = new Date().toISOString().slice(0, 13);
                const lockKey = 'withdrawal:daily_batch:hour';
                // Atomic SET ... GET (see weekly batch above).
                if (await redisDb.set(lockKey, hourKey, { EX: 2 * 60 * 60, GET: true }) === hourKey) return;
                const ws = require('./withdrawalService');
                const result = await ws.processDailyBatch();
                if (result.auto_processed > 0 || result.errors > 0 || result.failed > 0) {
                    console.log(`[daily-batch] auto_processed: ${result.auto_processed}, failed: ${result.failed ?? 0}, errors: ${result.errors}`);
                }
            } catch (err) {
                console.error('[daily-batch] Error:', err.message);
            }
        }, hourMs);
        console.log('📅 Daily auto-approval batch: initialized - runs every hour');
    }
}

    // Delete all social-DM messages older than 24h (ephemeral for guests + signed-in alike).
    // Premium-chat messages are excluded - they are paid financial records.
    // Complexity is 4.2 Everything is cool
    async function deleteEphemeralMessages() {
        try {
            const result = await pgPool.query(
                `DELETE FROM messages WHERE created_at < NOW() - INTERVAL '24 hours'`
            );
            if (result.rowCount > 0) {
                console.log(`🧹 Ephemeral: deleted ${result.rowCount} message(s) older than 24h`);
                // Clean up empty conversations left behind
                await pgPool.query(
                    `DELETE FROM conversations WHERE id NOT IN (SELECT DISTINCT conversation_id FROM messages)`
                );
            }
            return result.rowCount;
        } catch (error) {
            console.error('Error in deleteEphemeralMessages:', error);
            return 0;
        }
    }

    // Main cleanup function
    // Complexity is 6.1 it's time to do something...
    async function runCleanup() {
        console.log('🧹 Starting cleanup job...');
        const startTime = Date.now();

        try {
            // 1. Delete all messages older than 24h (ephemeral for everyone)
            const messagesDeleted = await deleteEphemeralMessages();

            // 2. Delete conversations with no messages
            const conversationsDeleted = await deleteEmptyConversations();

            // 4. Delete old guest users (older than 24 hours)
            const guestsDeleted = await deleteOldGuests();

            // 5. Delete old site visits (optional - keep for analytics or delete old ones)
            const visitsDays = process.env.VISITS_RETENTION_DAYS || 30;
            const visitsDeleted = await deleteOldSiteVisits(visitsDays);

            // 6. Wallet balance expiration: expire overdue, warn earners expiring in <30 days
            await processWalletExpiry();

            // 7. Coin expiration: zero out balances whose 90-day window has passed
            await processCoinExpiry();

            // 8. Season rollover - auto-converts earner minutes, recalculates tiers, opens next season.
            if (pgPool) {
                await tierService.runSeasonRollover(pgPool).catch(err =>
                    console.error('[cleanup] season rollover failed:', err.message)
                );
            }

            // 9. Notification expiry: read after 7 days, unread after 14 days.
            const notificationsDeleted = await deleteOldNotifications();

            const duration = Date.now() - startTime;

            console.log(`✅ Cleanup completed in ${duration}ms:`);
            console.log(`  - Messages deleted (logged out users): ${messagesDeleted}`);
            console.log(`  - Conversations deleted: ${conversationsDeleted}`);
            console.log(`  - Guest users deleted: ${guestsDeleted}`);
            console.log(`  - Site visits deleted: ${visitsDeleted}`);
            console.log(`  - Notifications deleted: ${notificationsDeleted}`);

        } catch (error) {
            console.error('❌ Cleanup job failed:', error);
        }
    }

    // Wallet expiry: zero out overdue balances and send daily warnings for balances expiring soon.
    // OFF unless EARNER_WALLET_EXPIRY_ENABLED=true - whether earner wallets expire is undecided.
    // When on, a wallet expires only after EARNER_WALLET_EXPIRY_DAYS (default 90) with no
    // earner_wallet_ledger activity; a wallet with no ledger rows has no provable date and never expires.
    // Complexity is 17.1 You must be kidding
    async function processWalletExpiry() {
        if (!WALLET_POLICY.EXPIRY_ENABLED) return;
        const expiryDays = Math.max(31, WALLET_POLICY.EXPIRY_DAYS);
        try {
            // --- Step 1: Expire overdue wallet balances ---
            // The CTE locks the rows and captures the pre-update balance (a bare RETURNING
            // yields the post-update 0, which made the ledger record a zero change).
            const client = await pgPool.connect();
            let expired;
            try {
                await client.query('BEGIN');
                expired = await client.query(
                    `WITH due AS (
                    SELECT u.uuid, u.earner_wallet_paise AS old_balance
                    FROM users u
                    WHERE u.earner_wallet_paise > 0
                      AND (SELECT MAX(l.created_at) FROM earner_wallet_ledger l WHERE l.user_uuid = u.uuid)
                          < NOW() - make_interval(days => $1::int)
                    FOR UPDATE OF u
                )
                UPDATE users u
                   SET earner_wallet_paise = 0
                  FROM due
                 WHERE u.uuid = due.uuid
                 RETURNING u.uuid, due.old_balance`,
                    [expiryDays]
                );
                if (expired.rowCount > 0) {
                    const uuids = expired.rows.map(r => r.uuid);
                    const changes = expired.rows.map(r => -Number(r.old_balance));
                    await client.query(
                        `INSERT INTO earner_wallet_ledger(user_uuid, change, reason, balance_after)
           SELECT unnest($1::uuid[]), unnest($2::bigint[]), 'wallet_expired', 0`,
                        [uuids, changes]
                    );
                }
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK').catch(() => { });
                throw err;
            } finally {
                client.release();
            }

            if (expired.rowCount > 0) {
                await pgPool.query(
                    `INSERT INTO notifications(user_uuid, type, message, created_at)
         SELECT unnest($1::uuid[]), 'wallet_expired',
                'Your wallet balance has expired because it had no activity for ' || $2::int || ' days.', NOW()`,
                    [expired.rows.map(r => r.uuid), expiryDays]
                ).catch(err => console.error('[wallet-expiry] notification insert failed:', err.message));
                console.log(`⏰ Wallet balance expired for ${expired.rowCount} earner(s).`);
            }

            // -- Step 2: Daily warning for balances expiring within 30 days --
            // Only notify each user once per day (skip if notified in last 20 hours)
            const warned = await pgPool.query(
                `SELECT u.uuid,
              u.earner_wallet_paise AS wallet_balance,
              GREATEST(1, CEIL(($1::int - EXTRACT(EPOCH FROM (NOW() - a.last_at)) / 86400)))::int AS days_left
       FROM users u
       JOIN LATERAL (
         SELECT MAX(l.created_at) AS last_at FROM earner_wallet_ledger l WHERE l.user_uuid = u.uuid
       ) a ON TRUE
       WHERE u.earner_wallet_paise > 0
         AND a.last_at < NOW() - make_interval(days => $1::int - 30)
         AND NOT EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.user_uuid = u.uuid
             AND n.type = 'wallet_expiry_warning'
             AND n.created_at > NOW() - INTERVAL '20 hours'
         )`,
                [expiryDays]
            );

            for (const row of warned.rows) {
                const daysLeft = row.days_left;
                const balanceINR = (row.wallet_balance / 100).toFixed(2);
                const msg = daysLeft <= 1
                    ? `Your wallet balance of ₹${balanceINR} expires tomorrow! Withdraw now to avoid losing it.`
                    : `Your wallet balance of ₹${balanceINR} will expire in ${daysLeft} days. Withdraw before it's gone.`;

                await pgPool.query(
                    `INSERT INTO notifications(user_uuid, type, message, created_at)
         VALUES ($1, 'wallet_expiry_warning', $2, NOW())`,
                    [row.uuid, msg]
                );
            }

            if (warned.rowCount > 0) {
                console.log(`⏰ Wallet expiry warnings sent to ${warned.rowCount} earner(s).`);
            }
        } catch (error) {
            console.error('Error processing wallet expiry:', error);
        }
    }

    // Expire coin balances whose 90-day rolling window has elapsed.
    async function processCoinExpiry() {
        try {
            // CTE captures the pre-update balance so the ledger records the real delta
            // (a bare RETURNING yields the post-update 0). The expiry UPDATE and its ledger
            // rows commit together; coin_hold is cleared with the balance so
            // CHECK (coin_hold <= coin_balance) can't abort the whole batch.
            const client = await pgPool.connect();
            let expired;
            try {
                await client.query('BEGIN');
                expired = await client.query(`
        WITH due AS (
          SELECT uuid, coin_balance AS old_balance
          FROM users
          WHERE coin_balance > 0
            AND coins_expire_at IS NOT NULL
            AND coins_expire_at < NOW()
          FOR UPDATE
        )
        UPDATE users u
        SET coin_balance = 0,
            coin_hold = 0,
            coins_expire_at = NULL
        FROM due
        WHERE u.uuid = due.uuid
        RETURNING u.uuid, due.old_balance
      `);
                if (expired.rowCount > 0) {
                    await client.query(
                        `INSERT INTO coin_ledger(user_uuid, change, reason, balance_after)
           SELECT unnest($1::uuid[]), unnest($2::bigint[]), 'expired', 0`,
                        [expired.rows.map(r => r.uuid), expired.rows.map(r => -Number(r.old_balance))]
                    );
                }
                await client.query('COMMIT');
            } catch (err) {
                await client.query('ROLLBACK').catch(() => { });
                throw err;
            } finally {
                client.release();
            }

            if (expired.rowCount > 0) {
                const uuids = expired.rows.map(r => r.uuid);
                await pgPool.query(
                    `INSERT INTO notifications(user_uuid, type, message, created_at)
         SELECT unnest($1::uuid[]), 'coins_expired',
                'Your coins have expired (90-day limit). Purchase more to keep chatting.', NOW()`,
                    [uuids]
                ).catch(() => { });
                console.log(`⏰ Coins expired for ${expired.rowCount} user(s).`);
            }
        } catch (error) {
            console.error('Error processing coin expiry:', error);
        }
    }

    // Delete conversations that have no messages
    async function deleteEmptyConversations() {
        try {
            const result = await pgPool.query(`
      DELETE FROM conversations c
      WHERE NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id)
    `);
            return result.rowCount;
        } catch (error) {
            console.error('Error deleting empty conversations:', error);
            return 0;
        }
    }

    // Delete guest users older than 24 hours, but only if they are currently offline.
    // Online guests stay alive so an active session is never killed mid-use.
    async function deleteOldGuests() {
        try {
            const client = await pgPool.connect();
            try {
                await client.query('BEGIN');
                // Collect guest IDs older than 24h
                const { rows } = await client.query(`
        SELECT uuid FROM users
        WHERE account_type = 'guest'
          AND created_at < NOW() - INTERVAL '24 hours'
      `);
                if (rows.length === 0) { await client.query('COMMIT'); return 0; }

                // Exclude guests who are currently connected — per-candidate global online
                // zscore check instead of loading the whole online set.
                let onlineMap = new Map();
                if (redisDb) {
                    onlineMap = await presence.batchIsOnline(redisDb, rows.map(r => r.uuid));
                }

                const ids = rows.map(r => r.uuid).filter(id => !onlineMap.get(String(id)));
                if (ids.length === 0) { await client.query('COMMIT'); return 0; }

                const placeholder = ids.map((_, i) => `$${i + 1}`).join(',');

                // Delete referencing rows that lack ON DELETE CASCADE
                await client.query(`DELETE FROM coin_purchases WHERE user_uuid IN (${placeholder})`, ids);
                await client.query(`DELETE FROM users WHERE uuid IN (${placeholder})`, ids);

                await client.query('COMMIT');
                return ids.length;
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            } finally {
                client.release();
            }
        } catch (error) {
            console.error('Error deleting old guests:', error);
            return 0;
        }
    }

    // Delete read notifications older than 7 days and unread notifications older than 14 days.
    async function deleteOldNotifications() {
        try {
            const result = await pgPool.query(`
      DELETE FROM notifications
      WHERE (is_read = true AND created_at < NOW() - INTERVAL '7 days')
         OR (is_read = false AND created_at < NOW() - INTERVAL '14 days')
    `);
            if (result.rowCount > 0) {
                console.log(`🧹 Notifications: deleted ${result.rowCount} expired notification(s).`);
            }
            return result.rowCount;
        } catch (error) {
            console.error('Error deleting old notifications:', error);
            return 0;
        }
    }

    // Delete old site visits for analytics cleanup
    async function deleteOldSiteVisits(days) {
        try {
            const safeDays = Math.max(1, parseInt(days, 10) || 30);
            const result = await pgPool.query(
                `DELETE FROM site_visits WHERE created_at < NOW() - ($1 || ' days')::INTERVAL`,
                [safeDays]
            );
            return result.rowCount;
        } catch (error) {
            console.error('Error deleting old site visits:', error);
            return 0;
        }
    }

    // Delete premium_chat_messages older than PREMIUM_CHAT_RETENTION_DAYS whose retain_until is NULL.
    // Only runs when PREMIUM_CHAT_RETENTION_ENABLED=true.
    async function sweepExpiredPremiumMessages() {
        if (!pgPool) return;
        if (process.env.PREMIUM_CHAT_RETENTION_ENABLED !== 'true') return;
        const days = Math.max(1, parseInt(process.env.PREMIUM_CHAT_RETENTION_DAYS, 10) || 30);
        try {
            const { rowCount } = await pgPool.query(
                `DELETE FROM premium_chat_messages
       WHERE retain_until IS NULL
         AND created_at < NOW() - ($1 || ' days')::INTERVAL`,
                [days]
            );
            if (rowCount > 0) console.log(`[chat-retention-sweep] Deleted ${rowCount} expired premium message(s) (>${days}d, no retention).`);
        } catch (err) {
            console.error('[chat-retention-sweep]', err.message);
        }
    }

    // Hard-delete threads where both payer and earner have soft-deleted their copy.
    async function sweepBothDeletedThreads() {
        if (!pgPool) return;
        try {
            const { rowCount } = await pgPool.query(`
      DELETE FROM premium_chat_threads
      WHERE payer_deleted_at IS NOT NULL AND earner_deleted_at IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM premium_message_earnings e
          WHERE e.thread_id = premium_chat_threads.id
        )
    `);
            if (rowCount > 0) console.log(`[chat-delete-sweep] Hard-deleted ${rowCount} mutually-deleted thread(s).`);
        } catch (err) {
            console.error('[chat-delete-sweep]', err.message);
        }
    }

    // Hard-delete premium_chat_threads whose sliding 24h expiry has passed.
    // CASCADE on premium_chat_messages deletes messages automatically.
    // payer_earner_chat_quota rows are intentionally preserved to prevent free-quota farming.
    async function sweepExpiredPremiumThreads() {
        if (!pgPool) return;
        try {
            const { rows } = await pgPool.query(`
      DELETE FROM premium_chat_threads
      WHERE expires_at IS NOT NULL AND expires_at < NOW()
      RETURNING id, payer_uuid, earner_uuid
    `);
            if (!rows.length) return;
            console.log(`[chat-thread-sweep] Expired ${rows.length} thread(s).`);
            if (ioInstance) {
                for (const row of rows) {
                    ioInstance.to(`user:${row.payer_uuid}`).emit('premium_chat:thread_expired', { threadId: row.id });
                    ioInstance.to(`user:${row.earner_uuid}`).emit('premium_chat:thread_expired', { threadId: row.id });
                }
            }
        } catch (err) {
            console.error('[chat-thread-sweep]', err.message);
        }
    }

    // Sweep call_sessions rows stuck in 'ringing' for > 5 minutes.
    // This catches cases where both payer and earner disconnected during ring window.
    // For simultaneous ring groups receiver_uuid is NULL until a winner accepts, so we
    // use ring_earner_ids[] as the fallback source of earner IDs to clean up.
    async function sweepOrphanCallSessions() {
        if (!pgPool) return;
        try {
            const { rows } = await pgPool.query(`
      UPDATE call_sessions
      SET status = 'missed', ended_at = NOW()
      WHERE status = 'ringing'
        AND created_at < NOW() - INTERVAL '5 minutes'
      RETURNING id, receiver_uuid, ring_earner_ids
    `);
            if (rows.length > 0) {
                console.log(`[rm-sweep:orphan-calls] Closed ${rows.length} orphaned ringing call(s).`);
                if (redisDb) {
                    await Promise.all(
                        rows.flatMap(row => {
                            // Collect all earner IDs: winner (if set) + full ring group array
                            const earnerIds = new Set();
                            if (row.receiver_uuid) earnerIds.add(String(row.receiver_uuid));
                            for (const id of (row.ring_earner_ids || [])) earnerIds.add(String(id));
                            return [...earnerIds].flatMap(id => [
                                redisDb.del(`matchmaking:earner:active:${id}`).catch(() => { }),
                                redisDb.del(`matchmaking:earner:ringing:${id}`).catch(() => { }),
                            ]);
                        })
                    );
                }
            }
        } catch (err) {
            console.error('[rm-sweep:orphan-calls]', err.message);
        }
    }

    // Runs fn on one instance only: SET NX with a TTL. The lock is left to expire (not released) so a
    // fast second instance cannot re-run the same interval tick.
    function withRedisLock(key, ttlSecs, fn) {
        return runLocked(redisDb, key, ttlSecs, fn);
    }

    // Orders still 'created' 10 min - 24 h after checkout: the buyer may have paid but the verify call and
    // the webhook both missed. Ask Razorpay for captured payments and credit them through the normal path.
    // The webhook both missed. Ask Razorpay for captured payments and credit them through the normal path.
    async function sweepStuckPaymentOrders() {
        if (!pgPool || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return;
        const { rows } = await pgPool.query(
            `SELECT razorpay_order_id FROM razorpay_transactions
          WHERE status = 'created'
            AND created_at < NOW() - INTERVAL '10 minutes'
            AND created_at > NOW() - INTERVAL '24 hours'
          ORDER BY created_at LIMIT 20`
        );
        if (rows.length) {
            const Razorpay = require('razorpay');
            const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
            const { creditCoinPurchase } = require('./coinPurchaseService');
            const { withTransaction } = require('./idempotencyService');
            const commission = require('./commissionService');
            for (const { razorpay_order_id: orderId } of rows) {
                try {
                    const list = await razorpay.orders.fetchPayments(orderId);
                    const captured = (list.items || []).find(p => p.status === 'captured');
                    if (!captured) continue;
                    const result = await withTransaction(pgPool, client => creditCoinPurchase(client, captured, { source: 'sweeper' }));
                    if (!result.duplicate) {
                        console.error(`[payment-sweep] recovered uncredited payment ${captured.id} for order ${orderId}`);
                        commission.creditCoinPurchaseNow(result.commission).catch(err => console.error('[payment-sweep] commission:', err.message));
                        rescorcCallBillingTimer(result.userId, result.newBalance).catch(() => { });
                    }
                } catch (err) {
                    console.error(`[payment-sweep] ${orderId}:`, err.message);
                }
            }
        }
        await pgPool.query(
            `UPDATE razorpay_transactions SET status = 'abandoned'
          WHERE status = 'created' AND created_at <= NOW() - INTERVAL '24 hours'`
        );
    }

    // Daily drift detector (log-only): earner wallet vs its ledger, and impossible coin states.
    async function reconcileBalances() {
        if (!pgPool) return;
        const drift = await pgPool.query(
            `SELECT u.uuid, u.earner_wallet_paise AS wallet, COALESCE(l.total, 0) AS ledger
           FROM users u
           LEFT JOIN (SELECT user_uuid, SUM(change) AS total FROM earner_wallet_ledger GROUP BY user_uuid) l ON l.user_uuid = u.uuid
          WHERE COALESCE(u.earner_wallet_paise, 0) <> COALESCE(l.total, 0)
            AND (u.earner_wallet_paise IS NOT NULL OR l.total IS NOT NULL)
          LIMIT 50`
        );
        const bad = await pgPool.query(
            `SELECT uuid, coin_balance, coin_hold FROM users
          WHERE coin_balance < 0 OR COALESCE(coin_hold, 0) > coin_balance LIMIT 50`
        );
        const minutesDrift = await findMinutesDrift(pgPool);
        if (minutesDrift.length) console.error(`[reconcile] ${minutesDrift.length}+ earners' unpaid minutes differ from earner_minutes_ledger`, minutesDrift.slice(0, 5));
        const holdDrift = await coinHolds.reconcile(pgPool);
        if (holdDrift.length) console.error(`[reconcile] ${holdDrift.length}+ users' coin_hold differs from open coin_holds rows: `, holdDrift.slice(0, 5));
        if (drift.rows.length) console.error(`[reconcile] ${drift.rows.length}+ earner wallets differ from earner_wallet_ledger: `, drift.rows.slice(0, 5));
        if (bad.rows.length) console.error(`[reconcile] ${bad.rows.length}+ users with negative balance or hold > balance: `, bad.rows.slice(0, 5));
        if (redisDb) await redisDb.set('reconcile:last', JSON.stringify({ at: new Date().toISOString(), walletDrift: drift.rows.length, minutesDrift: minutesDrift.length, badCoinState: bad.rows.length }), { EX: 3 * 24 * 3600 }).catch(() => { });
    }

    // Referrer commission for sweeper-settled calls now runs in callBillingService.afterPaidSettle.

    // An orphaned call has no liveness signal, so bill at most this much of it. Matches the
    // 30-minute candidate threshold below: a call that old is closed by this sweep anyway.
    const ORPHAN_MAX_BILLABLE_SECS = 30 * 60;

    // Sweep call_sessions stuck in 'active' for > 30 minutes (network-dead calls that never
    // posted /calls/end). Bills caller and credits earner using the same formula as
    // callRoutes.js to prevent revenue leakage from dropped calls.
    // Processes up to 10 sessions per sweep; subsequent runs pick up the rest.
    async function sweepOrphanActiveCalls() {
        if (!pgPool || !redisDb) return;

        // Identify candidates without a global lock
        const { rows: candidates } = await pgPool.query(
            `SELECT id FROM call_sessions
          WHERE status = 'active'
            AND started_at < NOW() - INTERVAL '30 minutes'
          LIMIT 10`
        );
        if (!candidates.length) return;

        let closed = 0;
        for (const { id: callId } of candidates) {
            const txClient = await pgPool.connect();
            try {
                await txClient.query('BEGIN');

                // Re-acquire with row lock; SKIP LOCKED prevents concurrent sweepers from
                // double-billing the same session.
                // Guard: receiver_uuid IS NOT NULL - ring-group rows where no earner ever won
                // must not be billed (the call never actually connected).
                const lockResult = await txClient.query(
                    `SELECT cs.id, cs.caller_uuid,cs.video_switch_secs,cs.switch_audio_rate_coins, cs.receiver_uuid, cs.call_type, cs.mode,
                        cs.locked_rate_coins, cs.started_at, cs.billing_ended_at,
                        cs.earner_tier_at_start,
                        cs.earner_audio_rate_paise_per_min,
                        cs.earner_video_rate_paise_per_min,
                        EXTRACT(EPOCH FROM (NOW() - cs.started_at))::int AS server_secs
                   FROM call_sessions cs
                  WHERE cs.id = $1 AND cs.status = 'active'
                    AND cs.receiver_uuid IS NOT NULL
                  FOR UPDATE SKIP LOCKED`,
                    [callId]
                );
                if (!lockResult.rows[0]) {
                    await txClient.query('ROLLBACK');
                    continue; // already processed or locked by another sweeper
                }

                const session = lockResult.rows[0];

                // Liveness: a call past 30 min with BOTH parties still online is a real long call
                // (billing timer covers it) - leave it alone until the server max duration.
                let bothLive = false;
                if (session.server_secs < CALL_BILLING.CALL_MAX_SECS) {
                    const [callerUp, earnerUp] = await Promise.all([
                        presence.isOnline(redisDb, session.caller_uuid).catch(() => true),
                        presence.isOnline(redisDb, session.receiver_uuid).catch(() => true),
                    ]);
                    if (callerUp && earnerUp) {
                        await txClient.query('ROLLBACK');
                        continue;
                    }
                } else {
                    bothLive = true;
                }

                // Billing-registration marker. Both billing-start paths (PUT /calls/:id/start and
                // the socket call:offer handler) add the call to call:billing_watchlist; billing_ended_at
                // (re-arm/rescore) and earner_tier_at_start (PUT /start) are only written once the
                // call actually connected. With none of them the call never registered billing -
                // e.g. a matchmaking row set active at accept but stuck in a consent hold - so close
                // it without charging. A Redis read failure skips the call this round (fail closed).
                let watchScore;
                try {
                    watchScore = await redisDb.zScore('call:billing_watchlist', callId);
                } catch (err) {
                    await txClient.query('ROLLBACK');
                    console.error('[mm-sweep:orphan-active-calls] watchlist read failed for ${callId}:', err.message);
                    continue;
                }

                if (watchScore == null && !session.billing_ended_at && !session.earner_tier_at_start) {
                    await coinHolds.settle(txClient, callId, 'released');
                    await txClient.query(
                        `UPDATE call_sessions
                        SET status = 'ended', ended_at = NOW(),
                            duration_seconds = 0, coins_charged = 0, earning_paise_awarded = 0,
                            free_seconds_used = 0, chargeable_duration_seconds = 0,
                            base_earning_paise = 0, settled_at = NOW()
                      WHERE id = $1`,
                        [callId]
                    );
                    await txClient.query('COMMIT');
                    redisDb.del(`matchmaking:earner:active:${session.receiver_uuid}`).catch(() => { });
                    clearActiveCallMarkers(callId, session.caller_uuid, session.receiver_uuid);
                    console.warn('[mm-sweep:orphan-active-calls] Closed call ${callId} with no charge - billing never registered');
                    closed++;
                    continue;
                }

                const duration = Math.min(session.server_secs, bothLive ? CALL_BILLING.CALL_MAX_SECS : ORPHAN_MAX_BILLABLE_SECS);

                if (FREE_CALL_MODES.has(session.mode)) {
                    const { duration: freeDur } = await settleFreeCall(txClient, session, duration);
                    await txClient.query('COMMIT');
                    afterFreeSettle(pgPool, session, freeDur, 'mm-sweep:orphan');
                    redisDb.del(`matchmaking:earner:active:${session.receiver_uuid}`).catch(() => { });
                    redisDb.zRem('call:billing_watchlist', callId).catch(() => { });
                    clearActiveCallMarkers(callId, session.caller_uuid, session.receiver_uuid);
                    clearBillingTimer(callId);
                    closed++;
                    continue;
                }

                const maxSeconds = session.started_at && session.billing_ended_at
                    ? Math.max(0, (new Date(session.billing_ended_at) - new Date(session.started_at)) / 1000) : Infinity;
                const settled = await settlePaidCall(txClient, session, { duration, maxSeconds, reasonSuffix: ':auto_closed' });
                await txClient.query('COMMIT');
                if (duration >= EARNER_MIN_CALL_SECONDS) recomputeVerificationAsync(pgPool, session.caller_uuid, session.receiver_uuid);

                // Release earner from matchmaking active guard (idempotent) and disarm billing
                if (redisDb) {
                    redisDb.del(`matchmaking:earner:active:${session.receiver_uuid}`).catch(() => { });
                    redisDb.zRem('call:billing_watchlist', callId).catch(() => { });
                    clearActiveCallMarkers(callId, session.caller_uuid, session.receiver_uuid);
                }
                clearBillingTimer(callId);

                afterPaidSettle(pgPool, session, settled, 'mm-sweep:orphan');
                if (ioInstance) {
                    const endReason = bothLive ? 'max_duration' : 'call_abandoned';
                    ioInstance.to(`user:${session.caller_uuid}`).emit('call:force_end', { callId, reason: endReason });
                    ioInstance.to(`user:${session.receiver_uuid}`).emit('call:force_end', { callId, reason: endReason });
                }
                closed++;
            } catch (err) {
                await txClient.query('ROLLBACK').catch(() => { });
                console.error('[mm-sweep:orphan-active-calls] failed for call ${callId}:', err.message);
            } finally {
                txClient.release();
            }
        }

        if (closed > 0) {
            console.log(`[mm-sweep:orphan-active-calls] Billed and closed ${closed} orphaned active call(s)`);
        }
    }

    // One SCAN + MGET of the payer queue feeds both the stale-payer sweep and the
    // bucket-depth reconcile (they used to each SCAN the whole queue on the same tick).
    async function sweepPayerQueue() {
        if (!redisDb) return;
        try {
            // Depth snapshot is taken BEFORE the queue scan: any join/leave that lands after
            // it changes the counter, so the reconcile CAS skips that bucket this round.
            const depthKeys = await scanRedisKeys('matchmaking:bucket:depth:*');
            const depthVals = depthKeys.length ? await redisDb.mGet(depthKeys) : [];
            const keys = await scanRedisKeys('matchmaking:payer:queue:*');
            // No .catch: a failed read must abort reconciliation, not look like zero live payers.
            const vals = keys.length ? await redisDb.mGet(keys) : [];
            await sweepStalePayers(keys, vals);
            await reconcileBucketDepths(keys, vals, depthKeys, depthVals);
        } catch (err) {
            console.error('[mm-sweep:payer-queue]', err.message);
        }
    }

    // Sweep payer queue state keys whose deadline has passed without a successful match.
    async function sweepStalePayers(keys, vals) {
        try {
            if (!keys.length) return;

            let swept = 0;
            for (let i = 0; i < keys.length; i++) {
                const raw = vals[i];
                if (!raw) continue;
                let qs;
                try { qs = JSON.parse(raw); } catch { continue; }
                if (qs.deadline < Date.now()) {
                    await redisDb.del(keys[i]).catch(() => { });
                    // Queue state stores the field as `language` (see savePayerQueueState).
                    if (qs.surface && qs.language) {
                        mm.decrementBucketDepth(qs.surface, qs.language).catch(() => { });
                    }
                    swept++;
                }
            }
            if (swept > 0) console.log(`[mm-sweep:stale-payers] Swept ${swept} expired queue state(s)`);
        } catch (err) {
            console.error('[mm-sweep:stale-payers]', err.message);
        }
    }

    // Compare-and-set for a depth counter: only write if the value is still what reconcile
    // read, so a live INCR/DECR in between is never clobbered. SET KEEPTTL preserves the
    // counter's TTL; 0 deletes the key. ARGV[1] = value read ('' if missing), ARGV[2] = new.
    const DEPTH_CAS_LUA = `
local cur = redis.call('GET', KEYS[1])
if (cur or '') ~= ARGV[1] then return 0 end
if ARGV[2] == '0' then redis.call('DEL', KEYS[1])
else redis.call('SET', KEYS[1], ARGV[2], 'KEEPTTL') end
return 1
`;

    // Reconcile matchmaking:bucket:depth counters against live payer queue keys.
    // Counter drift happens when a server crash skips a DECR.
    async function reconcileBucketDepths(keys, vals, depthKeys, depthVals) {
        try {
            // Count live payer queue keys by surface+lang
            const counts = {};
            const now = Date.now();
            for (let i = 0; i < keys.length; i++) {
                const raw = vals[i];
                if (!raw) continue;
                let qs;
                try { qs = JSON.parse(raw); } catch { continue; }
                // Queue state stores `language` (not `lang`); depth keys use the normalized form.
                if (!qs.surface || !qs.language || qs.deadline < now) continue;
                const bucket = `${qs.surface}:${mm.normalizeLanguage(qs.language)}`;
                counts[bucket] = (counts[bucket] || 0) + 1;
            }

            // For each depth key that exists, correct it if it diverges from live count
            for (let i = 0; i < depthKeys.length; i++) {
                const dk = depthKeys[i];
                // dk format: matchmaking:bucket:depth:{surface}:{lang}
                const parts = dk.split(':');
                const bucket = `${parts[3]}:${parts[4]}`;
                const live = counts[bucket] || 0;
                const stored = parseInt(depthVals[i] || '0', 10);
                if (stored !== live) {
                    const applied = await redisDb.eval(DEPTH_CAS_LUA, {
                        keys: [dk],
                        arguments: [depthVals[i] || '', String(live)],
                    }).catch(() => 0);
                    if (Number(applied) === 1) {
                        console.log(`[mm-sweep:bucket-depths] Corrected ${dk}: ${stored} -> ${live}`);
                    }
                }
            }
        } catch (err) {
            console.error('[mm-sweep:bucket-depths]', err.message);
        }
    }

    // Force-end a single active call whose coin budget is exhausted.
    // Runs the full billing transaction (same logic as sweepOrphanActiveCalls) then returns
    // { callerId, earnerId } so the caller can emit call:force_end to both parties.
    async function forceEndCallWithBilling(callId, { isLocalTimer = false, force = false, reason = null } = {}) {
        if (!pgPool || !redisDb) return null;

        const txClient = await pgPool.connect();
        try {
            await txClient.query('BEGIN');

            const lockResult = await txClient.query(
                `SELECT cs.id, cs.caller_uuid, cs.receiver_uuid, cs.call_type, cs.mode,
                    cs.locked_rate_coins,cs.video_switch_secs,
                    cs.switch_audio_rate_coins, cs.started_at, cs.billing_ended_at,
                    cs.earner_audio_rate_paise_per_min,
                    cs.earner_video_rate_paise_per_min,
                    cs.earner_tier_at_start,
                    EXTRACT(EPOCH FROM (NOW() - cs.started_at))::int AS server_secs
               FROM call_sessions cs
              WHERE cs.id = $1 AND cs.status = 'active'
                AND cs.receiver_uuid IS NOT NULL
              FOR UPDATE SKIP LOCKED`,
                [callId]
            );
            if (!lockResult.rows[0] || lockResult.rows[0].call_type === 'chat') {
                await txClient.query('ROLLBACK');
                return null; // already ended, locked by another worker, or chat session (no time billing)
            }

            const session = lockResult.rows[0];
            const duration = session.server_secs;

            if (FREE_CALL_MODES.has(session.mode)) {
                const { duration: freeDur } = await settleFreeCall(txClient, session, duration);
                await txClient.query('COMMIT');
                afterFreeSettle(pgPool, session, freeDur, 'cleanup/forceEnd');
                redisDb.del(`matchmaking:earner:active:${session.receiver_uuid}`).catch(() => { });
                clearActiveCallMarkers(callId, session.caller_uuid, session.receiver_uuid);
                return { callerId: session.caller_uuid, earnerId: session.receiver_uuid, reason: force ? (reason || 'forced') : 'max_duration' };
            }

            // -- Fire-time balance re-check -------------------------------------------
            // Re-read payer's committed balance inside the row lock. A top-up on a different
            // worker updates the sorted-set score but cannot cancel this worker's setTimeout,
            // so the timer may fire while the user still has coins. Roll back and re-arm instead.
            const payerRateCoinsPerMin = payerRate(session.call_type, session.locked_rate_coins);

            // Settle the hold before locking the payer row (lock order call_sessions -> coin_holds -> users);
            // the re-arm branch below rolls this back with everything else.
            await coinHolds.settle(txClient, callId, 'converted');
            const payer = await lockPayerBalance(txClient, session.caller_uuid);
            // Same per-second funding as settlement (promo uncapped).
            const fundedSeconds = fundedSecondsFor({
                rate: payerRateCoinsPerMin,
                regularBalance: Number(payer.coin_balance),
                promoBalance: Number(payer.promotional_coin_balance),
            });

            // force (peer gone) and the max-duration cap settle now instead of re-arming.
            const paused = await callPause.pausedSecs(callId);
            const billable = Math.max(0, duration - paused);
            const split = switchSplit(session, payerRateCoinsPerMin);
            const used = split ? split.toEquiv(billable) : billable; // in seconds at the current rate
            const atMaxDuration = billable >= CALL_BILLING.CALL_MAX_SECS;
            const endTag = force ? (reason || 'forced') : (atMaxDuration ? 'max_duration' : 'coins_exhausted');
            if (!force && !atMaxDuration && used < fundedSeconds) {
            await txClient.query('ROLLBACK');
            const remainingMins = Math.max(0, fundedSeconds - used) / 60;
            const newEndAt = Date.now() + (fundedSeconds - used) * 1000;
            await pgPool.query("UPDATE call_sessions SET billing_ended_at = $1 WHERE id = $2 AND status = 'active'", [new Date(newEndAt), callId]);
            await redisDb.zAdd('call:billing_watchlist', { score: newEndAt, value: callId }).catch(() => {});
                // Re-arm only if this worker's timer fired (isLocalTimer=true). For cross-worker
                // // re-checks (sweeper path) the updated sorted-set score covers the next sweep.
                if (isLocalTimer) {
                    registerBillingTimer(callId, newEndAt - Date.now());
                }
                emitBillingUpdate(callId, session.caller_uuid, session.receiver_uuid, remainingMins, payerRateCoinsPerMin, newEndAt);
                console.log(`[billing-recheck] callId=${callId} re-armed newEndAt=${new Date(newEndAt).toISOString()}`);
                return null;
            }
            // -- End re-check ---------------------------------------------------------

            const settled = await settlePaidCall(txClient, session, {
                duration, maxSeconds: split ? Infinity : fundedSeconds, reasonSuffix: `:${endTag}`,
            });

            await txClient.query('COMMIT');
            if (duration >= EARNER_MIN_CALL_SECONDS) recomputeVerificationAsync(pgPool, session.caller_uuid, session.receiver_uuid);

            redisDb.del(`matchmaking:earner:active:${session.receiver_uuid}`).catch(() => { });
            clearActiveCallMarkers(callId, session.caller_uuid, session.receiver_uuid);
            afterPaidSettle(pgPool, session, settled, 'cleanup/forceEnd');

            console.log(`[billing-sweep] Force-ended callId=${callId} callerId=${session.caller_uuid} coins=${settled.coins} earnerPaise=${settled.baseEarningPaise}`);
            return { callerId: session.caller_uuid, earnerId: session.receiver_uuid, reason: endTag };
        } catch (err) {
            await txClient.query('ROLLBACK').catch(() => { });
            console.error('[billing-sweep] forceEndCallWithBilling failed for ${callId}:', err.message);
            // Callers ZREM the watchlist entry before calling us; put it back (30 s backoff) so the
            // 10 s sweeper retries instead of leaving the call active and un-billed until the orphan sweep.
            await redisDb.zAdd('call:billing_watchlist', { score: Date.now() + 30_000, value: callId }).catch(() => { });
            return null;
        } finally {
            txClient.release();
        }
    }

    // Register a precise per-call setTimeout that fires at the exact exhaustion moment.
    // clearBillingTimer must be called when the call ends normally (REST /end or socket call:end).
    // If this worker dies before the timer fires, the 10s sweeper picks up the sorted-set entry.
    function registerBillingTimer(callId, msFromNow) {
        clearBillingTimer(callId); // cancel any stale timer for this call
        const delay = Math.max(msFromNow, 1000); // minimum is to avoid immediate re-fire
        const handle = setTimeout(async () => {
            billingTimers.delete(callId);
            // Remove from sorted set before billing so the sweeper doesn't also process it
            await redisDb.zRem('call:billing_watchlist', callId).catch(() => { });
            try {
                const result = await forceEndCallWithBilling(callId, { isLocalTimer: true });
                if (result && ioInstance) {
                    const { callerId, earnerId, reason } = result;
                    ioInstance.to(`user:${callerId}`).emit('call:force_end', { callId, reason });
                    ioInstance.to(`user:${earnerId}`).emit('call:force_end', { callId, reason });
                }
            } catch (err) {
                console.error('[billing-timer] Error for ${callId}:', err.message);
            }
        }, delay);
        billingTimers.set(callId, handle);
    }
    function emitBillingUpdate(callId, callerId, receiverId, affordableMinutes, rateCoinsPerMin, endsAt) {
        if (!ioInstance) return;
        const payload = { callId, affordableMinutes, rateCoinsPerMin, endsAt, exhaustAt: endsAt - 30_000, rescored: true };
        ioInstance.to(`user:${callerId}`).emit('call:billing_info', payload);
        if (receiverId) ioInstance.to(`user:${receiverId}`).emit('call:billing_info', payload);
    }

    function clearBillingTimer(callId) {
        const handle = billingTimers.get(callId);
        if (handle) {
            clearTimeout(handle);
            billingTimers.delete(callId);
        }
    }

    // Called after any coin credit (purchase / daily earn / generic earn) to update the
    // exhaustion score for any active call the user is currently in as the payer.
    async function rescorcCallBillingTimer(userId, newCoinBalance) {
        if (!pgPool || !redisDb) return;
        try {
            const { rows } = await pgPool.query(
                `SELECT id, call_type, mode, receiver_uuid, started_at, locked_rate_coins,video_switch_secs, switch_audio_rate_coins,
                    COALESCE(EXTRACT(EPOCH FROM (NOW() - started_at))::int, 0) AS elapsed_secs
               FROM call_sessions
              WHERE caller_uuid = $1 AND status = 'active' LIMIT 1`,
                [userId]
            );
            if (!rows[0]) return;
            const { id: callId, call_type, mode, receiver_uuid, started_at, locked_rate_coins, elapsed_secs } = rows[0];
            if (call_type === 'chat' || FREE_CALL_MODES.has(mode) || !started_at) return;
            if (await redisDb.get(`call:hangup:${callId}`).catch(() => null)) return;
            const rateCoinsPerMin = payerRate(call_type, locked_rate_coins);
            const promoRow = await pgPool.query('SELECT promotional_coin_balance FROM users WHERE uuid = $1', [userId]);
            const promoBalance = Number(promoRow.rows[0]?.promotional_coin_balance) || 0;
            // Coins are charged at call end, so the stored balance still includes what this call has used.
           // Same per-second funding as settlement (promo uncapped).
            const fundedSeconds = fundedSecondsFor({ rate: rateCoinsPerMin, regularBalance: newCoinBalance, promoBalance });
            const cappedSeconds = Math.min(fundedSeconds, CALL_BILLING.CALL_MAX_SECS + 30);
            const paused = await callPause.pausedSecs(callId);
            const billable = Math.max(0, elapsed_secs - paused);
            const split = switchSplit(rows[0], rateCoinsPerMin);
            const used = split ? split.toEquiv(billable) : billable; // in seconds at the current rate
            const maxMins = Math.max(0, cappedSeconds - used) / 60;
            const newEndAt = Date.now() + Math.max(0, cappedSeconds - used) * 1000;

            // Serialize with forceEndCallWithBilling via the same call_sessions row lock.
            // The UPDATE acquires an exclusive lock on the row -- the same row force-end
            // targets with FOR UPDATE SKIP LOCKED. Two orderings, both correct:
            //   (a) We win the lock first -> force-end's SKIP LOCKED returns 0 rows -> defers
            //       to the 10s sweeper, which will see the updated balance by then.
            //   (b) Force-end wins the lock first -> we block until force-end commits.
            //       After commit status='ended' -> rowCount=0 -> we exit early with no
            //       Redis update. The call was already correctly ended.
            // No lock on the users table is introduced here.
            const lockClient = await pgPool.connect();
            let callStillActive = false;
            try {
                await lockClient.query('BEGIN');
                const { rowCount } = await lockClient.query(
                    `UPDATE call_sessions SET billing_ended_at = $1
                  WHERE id = $2 AND status = 'active'`,
                    [new Date(newEndAt), callId]
                );
                await lockClient.query('COMMIT');
                callStillActive = rowCount > 0;
            } catch (err) {
                await lockClient.query('ROLLBACK').catch(() => { });
                throw err;
            } finally {
                lockClient.release();
            }

            if (!callStillActive) return; // force-end committed while we waited - nothing to do.

            await redisDb.zAdd('call:billing_watchlist', { score: newEndAt, value: callId });
            // Update the local timer only if this call is registered on THIS worker.
            // For cross-worker top-ups the fire-time re-check in forceEndCallWithBilling
            // is the real safety net; updating the sorted-set score is sufficient here.
            if (billingTimers.has(callId)) {
                registerBillingTimer(callId, newEndAt - Date.now());
            }
            emitBillingUpdate(callId, userId, receiver_uuid, maxMins, rateCoinsPerMin, newEndAt);
            console.log(`[billing-rescore] callId=${callId} userId=${userId} newBalance=${newCoinBalance} newEndAt=${new Date(newEndAt).toISOString()}`);
        } catch (err) {
            console.error('[billing-rescore]', err.message);
        }
    }

    // Scan the billing watchlist sorted set for calls whose coin budget has expired.
    // Runs every 10 s. Uses SKIP LOCKED so multiple workers don't double-bill.
    async function sweepOverdueCallBilling() {
        if (!redisDb || !ioInstance) return;

        const now = Date.now();
        // Get all calls whose score (exhaustion timestamp) is <= now
        let overdueCalls;
        try {
            // node-redis v4: zRangeByScore(key, min, max)
            overdueCalls = await redisDb.zRangeByScore('call:billing_watchlist', 0, now);
        } catch (err) {
            console.error('[billing-sweep] watchlist read failed (calls stay un-billed until the next tick):', err.message);
            overdueCalls = [];
        }

        if (!overdueCalls || !overdueCalls.length) return;

        console.log(`[billing-sweep] ${overdueCalls.length} call(s) with exhausted coin budget`);

        for (const callId of overdueCalls) {
            // Remove from watchlist first - idempotent; prevents a second sweep iteration
            // from picking up the same call while this transaction is in flight.
            // ZREM doubles as a claim: 0 means another worker's sweep or this call's local timer
            // already removed it and is handling it - skip the redundant billing transaction.
            const removed = await redisDb.zRem('call:billing_watchlist', callId).catch(() => null);
            if (removed === 0) continue;

            try {
                const result = await forceEndCallWithBilling(callId);
                if (result) {
                    const { callerId, earnerId, reason } = result;
                    ioInstance.to(`user:${callerId}`).emit('call:force_end', { callId, reason });
                    ioInstance.to(`user:${earnerId}`).emit('call:force_end', { callId, reason });
                }
            } catch (err) {
                console.error(`[billing-sweep] Error processing ${callId}:`, err.message);
            }
        }
    }

    // Manual cleanup trigger (for admin endpoint)
    async function triggerManualCleanup() {
        console.log('🧹 Manual cleanup triggered');
        await runCleanup();
        return { success: true, message: 'Cleanup completed' };
    }


    module.exports = {
        initCleanupService,
        triggerManualCleanup,
        registerBillingTimer,
        clearBillingTimer,
        rescorcCallBillingTimer,
        forceEndCallWithBilling,
        clearActiveCallMarkers,
    };