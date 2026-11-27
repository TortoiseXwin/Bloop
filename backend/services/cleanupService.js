// Cleanup Service - Periodic deletion of old messages and data
// This runs at scheduled intervals to reduce database costs

const mm = require('./matchmakingService');
const tierService = require('./tierService');
const { recomputeVerificationAsync, EARNER_MIN_CALL_SECONDS } = require('./verificationService');
const {
    payerRate, lockPayerBalance, fundedSecondsFor,
    settlePaidCall, settleFreeCall, afterPaidSettle, afterFreeSettle,
} = require('./callBillingService');
const coinHolds = require('./coinHoldService');
const { findMinutesDebt } = require('./earnerMinutesService');
const presence = require('./presence');
const { runLocked } = require('./redisLock');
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
            coinHoldsJanitor(pgPool).catch(err => console.error('[coinHold:janitor] Error:', err.message))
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
    async function sweepStuckPaymentOrders() {
        if (!pgPool || !process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return;
        const { rows } = await pgPool.query(`
    SELECT razorpay_order_id FROM razorpay_transactions
    WHERE status = 'created'
      AND created_at < NOW() - INTERVAL '10 minutes'
      AND created_at > NOW() - INTERVAL '24 hours'
    ORDER BY created_at LIMIT 20
  `);
        if (rows.length) {
            const Razorpay = require('razorpay');
            const razorpay = new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET });
            const { creditCoinPurchase } = require('./coinPurchaseService');
            const { withTransaction } = require('./idempotencyService');
            const commission = require('./commissionService');
            for (const { razorpay_order_id: orderId } of rows) {





