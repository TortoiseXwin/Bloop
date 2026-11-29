const express = require('express');
const router = express.Router();
const filterContent = require('../middleware/contentFilter');
const leoProfanity = require('leo-profanity');
const blockService = require('../services/blockService');
const { optionalAuthenticate } = require('../middleware/authMiddleware');

let pgPool, redisClient;

// Initialize dependencies (call this from server.js)
router.setDependencies = (pool, redis) => {
  pgPool = pool;
  redisClient = redis;
};

// Blocked uuids (either direction) for the logged-in viewer; [] for guests.
// Posts/comments by blocked authors are hidden (author_uuid is never exposed, so nothing leaks).
async function blockedFor(req) {
  if (!req.user?.id) return [];
  return [...(await blockService.getBlockedIds(pgPool, redisClient, req.user.id))];
}

const notBlockedAuthor = (col, n) =>
  `(${col} IS NULL OR NOT (${col}::text = ANY($${n}::text[])))`;

// CONFESSION CATEGORIES
const CATEGORIES = [
  'love', 'heartbreak', 'wedding', 'first-date', 'crush', 'friendship',
  'family', 'workplace', 'school', 'college', 'travel', 'embarrassing',
  'secret', 'regret', 'gratitude', 'funny', 'dark', 'unpopular-opinion',
  'advice', 'general'
];

const REACTION_TYPES = new Set(['love', 'haha', 'wow', 'sad', 'angry', 'support']);

// :id is a SERIAL integer; anything else is "not found", never a Postgres cast error (500).
router.param('id', (req, res, next, id) => {
  if (/^\d{1,9}$/.test(id) && Number(id) > 0) return next();
  return res.status(404).json({ error: 'Confession not found' });
});

// Page/limit come straight from the query string: clamp so a bad value can't error or pull the whole table.
function pageParams(query, defaultLimit) {
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || defaultLimit, 1), 50);
  const page = Math.min(Math.max(Number.parseInt(query.page, 10) || 1, 1), 10000);
  return { limit, page, offset: (page - 1) * limit };
}

const aggCache = new Map();

// Public, unauthenticated aggregate endpoints: a 60 s per-process cache keeps them from scanning the table per hit.
async function cached60s(key, loader) {
  const hit = aggCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const value = await loader();
  aggCache.set(key, { at: Date.now(), value });
  return value;
}

// CONTENT MODERATION (basic keyword filter)
const BLOCKED_WORDS = ['spam', 'scam']; // Expand as needed

function moderateContent(text) {
  const lower = text.toLowerCase();
  for (const word of BLOCKED_WORDS) {
    if (lower.includes(word)) return false;
  }
  return true;
}

// POST /api/confessions - Create a new confession
router.post('/', optionalAuthenticate, filterContent(['content', 'title']), async (req, res) => {
  try {
    const { content, category, tags, title, source_tag } = req.body || {};

    if (typeof content !== 'string' || (title != null && typeof title !== 'string')) {
      return res.status(400).json({ error: 'Invalid confession' });
    }
    if (!content || content.trim().length < 10) {
      return res.status(400).json({ error: 'Confession must be at least 10 characters long' });
    }
    if (content.length > 5000) {
      return res.status(400).json({ error: 'Confession must be under 5000 characters' });
    }
    if (title && title.length > 200) {
      return res.status(400).json({ error: 'Title must be under 200 characters' });
    }
    if (!moderateContent(content)) {
      return res.status(400).json({ error: 'Your confession contains inappropriate content. Please revise.' });
    }

    const confessionCategory = CATEGORIES.includes(category) ? category : 'general';
    const confessionTags = Array.isArray(tags)
      ? tags
          .slice(0, 5)
          .filter((t) => typeof t === 'string')
          .map((t) => t.toLowerCase().trim().slice(0, 50))
          .filter(Boolean)
      : [];

    if (confessionTags.some((t) => leoProfanity.check(t) || !moderateContent(t))) {
      return res.status(400).json({ error: 'Your confession contains inappropriate content. Please revise.' });
    }

    const safeTag = source_tag
      ? String(source_tag).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || null
      : null;

    const result = await pgPool.query(
      `INSERT INTO confessions (content, category, tags, title, author_uuid, is_anonymous, is_guest, guest_session_id, source_tag)
       VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, $8)
       RETURNING id, title, content, category, tags, is_anonymous, upvotes, downvotes, share_count, view_count, comment_count, created_at`,
      [
        content.trim(),
        confessionCategory,
        confessionTags,
        title ? title.trim() : null,
        req.user?.id || null,
        !req.user,
        req.user ? null : req.guestSessionId,
        safeTag
      ]
    );

    res.status(201).json({
      message: 'Confession posted anonymously!',
      confession: result.rows[0]
    });
  } catch (error) {
    console.error('Create confession error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/confessions - Get confessions feed (with search, filter, trending)
router.get('/', optionalAuthenticate, async (req, res) => {
  try {
    const { category, sort = 'recent', source_tag } = req.query;

    // Repeated query params arrive as arrays; only plain strings are accepted for text filters
    const tag = typeof req.query.tag === 'string' ? req.query.tag : '';
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 100) : '';

    const { limit, page, offset } = pageParams(req.query, 20);
    const blocked = await blockedFor(req);
    const params = [blocked];
    let whereClause = `WHERE c.is_approved = TRUE AND c.is_flagged = FALSE AND ${notBlockedAuthor('c.author_uuid', 1)}`;
    let orderClause = '';

    // Category filter
    if (category && CATEGORIES.includes(category)) {
      params.push(category);
      whereClause += ` AND c.category = $${params.length}`;
    }

    // Tag filter
    if (tag) {
      params.push(tag.toLowerCase());
      whereClause += ` AND $${params.length} = ANY(c.tags)`;
    }

    // Source tag filter (creator referral feed)
    if (source_tag) {
      const safeSourceTag = String(source_tag).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      params.push(safeSourceTag);
      whereClause += ` AND c.source_tag = $${params.length}`;
    }

    // Full-text search (title + content)
    if (search?.trim()) {
      params.push(search.trim());
      whereClause += ` AND (to_tsvector('english', COALESCE(c.title, '') || ' ' || c.content) @@ plainto_tsquery('english', $${params.length}) OR c.title ILIKE '%' || $${params.length} || '%')`;
    }

    // Sort order
    switch (sort) {
      case 'trending':
        orderClause = 'ORDER BY c.trending_score DESC, c.created_at DESC';
        break;
      case 'top':
        orderClause = 'ORDER BY (c.upvotes - c.downvotes) DESC, c.created_at DESC';
        break;
      case 'most-commented':
        orderClause = 'ORDER BY c.comment_count DESC, c.created_at DESC';
        break;
      default:
        orderClause = 'ORDER BY c.created_at DESC';
    }

    const countQuery = `SELECT COUNT(*) as total FROM confessions c ${whereClause}`;
    const countParams = [...params];

    params.push(limit, offset);

    // Reactions are aggregated per returned row (index on confession_id) instead of grouping the whole
    // confession_reactions table on every feed request.
    const query = `
      SELECT c.id, c.title, c.content, c.category, c.tags, c.is_anonymous,
             c.upvotes, c.downvotes, c.share_count, c.view_count, c.comment_count,
             c.is_trending, c.trending_score, c.created_at,
             COALESCE((
               SELECT json_agg(json_build_object('type', r.reaction_type, 'count', r.cnt))
               FROM (
                 SELECT reaction_type, COUNT(*) AS cnt
                 FROM confession_reactions
                 WHERE confession_id = c.id
                 GROUP BY reaction_type
               ) r
             ), '[]'::json) AS reactions
      FROM confessions c
      ${whereClause}
      ${orderClause}
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;

    const [confessions, countResult] = await Promise.all([
      pgPool.query(query, params),
      pgPool.query(countQuery, countParams)
    ]);

    const total = Number.parseInt(countResult.rows[0].total, 10);

    res.json({
      confessions: confessions.rows,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      },
      categories: CATEGORIES
    });
  } catch (error) {
    console.error('Get confessions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/confessions/trending - Get trending confessions
router.get('/trending', optionalAuthenticate, async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);

    // Recompute scores at most once a minute (SET NX gate). Previously every request rewrote every
    // confession row of the last 7 days, so a public GET was a bulk write that also contended with votes.
    // If Redis is unavailable we still refresh (correctness over write volume).
    let shouldRefresh = true;
    if (redisClient) {
      try {
        shouldRefresh =
          (await redisClient.set('confessions:trending:refresh', '1', { NX: true, EX: 60 })) === 'OK';
      } catch (gateErr) {
        console.error('[confessions] trending gate unavailable:', gateErr.message);
      }
    }

    if (shouldRefresh) {
      await pgPool.query(`
        UPDATE confessions SET
          trending_score = (
            (upvotes - downvotes) * 3 + comment_count * 2 + share_count * 5 + view_count * 0.1
          ) / POWER(EXTRACT(EPOCH FROM (NOW() - created_at)) / 3600 + 2, 1.8),
          is_trending = CASE
            WHEN (upvotes - downvotes) * 3 + comment_count * 2 + share_count * 5 > 50 THEN TRUE
            ELSE FALSE
          END
        WHERE created_at > NOW() - INTERVAL '7 days'
          AND is_approved = TRUE AND is_flagged = FALSE
      `);
    }

    const blocked = await blockedFor(req);
    const result = await pgPool.query(
      `SELECT id, content, category, tags, is_anonymous,
              upvotes, downvotes, share_count, view_count, comment_count,
              is_trending, trending_score, created_at
       FROM confessions
       WHERE is_approved = TRUE AND is_flagged = FALSE
         AND created_at > NOW() - INTERVAL '7 days'
         AND ${notBlockedAuthor('author_uuid', 2)}
       ORDER BY trending_score DESC
       LIMIT $1`,
      [limit, blocked]
    );

    res.json({ trending: result.rows });
  } catch (error) {
    console.error('Get trending error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/confessions/categories - Get all categories with counts
router.get('/categories', async (req, res) => {
  try {
    const result = await cached60s('categories', () =>
      pgPool.query(`
        SELECT category, COUNT(*) as count
        FROM confessions
        WHERE is_approved = TRUE AND is_flagged = FALSE
        GROUP BY category
        ORDER BY count DESC
      `)
    );

    const categoriesWithCounts = CATEGORIES.map((cat) => {
      const found = result.rows.find((r) => r.category === cat);
      return { name: cat, count: found ? Number.parseInt(found.count, 10) : 0 };
    });

    res.json({ categories: categoriesWithCounts });
  } catch (error) {
    console.error('Get categories error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/confessions/:id - Get single confession (increments view count)
router.get('/:id', optionalAuthenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const blocked = await blockedFor(req);

    const result = await pgPool.query(
      `SELECT c.id, c.content, c.category, c.tags, c.is_anonymous,
              c.upvotes, c.downvotes, c.share_count, c.view_count, c.comment_count,
              c.is_trending, c.created_at
       FROM confessions c
       WHERE c.id = $1 AND c.is_approved = TRUE AND c.is_flagged = FALSE
         AND ${notBlockedAuthor('c.author_uuid', 2)}`,
      [id, blocked]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Confession not found' });
    }

    // Increment view count (only for confessions the viewer can actually see)
    await pgPool.query('UPDATE confessions SET view_count = view_count + 1 WHERE id = $1', [id]);

    // Get reactions
    const reactions = await pgPool.query(
      `SELECT reaction_type, COUNT(*) as count
       FROM confession_reactions
       WHERE confession_id = $1
       GROUP BY reaction_type`,
      [id]
    );

    // Get comments
    const comments = await pgPool.query(
      `SELECT id, content, is_anonymous, upvotes, created_at
       FROM confession_comments
       WHERE confession_id = $1 AND is_flagged = FALSE
         AND ${notBlockedAuthor('author_uuid', 2)}
       ORDER BY created_at ASC`,
      [id, blocked]
    );

    res.json({
      confession: {
        ...result.rows[0],
        reactions: reactions.rows,
        comments: comments.rows
      }
    });
  } catch (error) {
    console.error('Get confession error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/confessions/:id/vote - Upvote or downvote
router.post('/:id/vote', optionalAuthenticate, async (req, res) => {
  const { id } = req.params;
  let { voteType } = req.body || {}; // 'up'/'down' or 'real'/'fake'

  // 'real'/'fake' are frontend aliases for 'up'/'down'
  if (voteType === 'real') voteType = 'up';
  if (voteType === 'fake') voteType = 'down';

  if (!['up', 'down'].includes(voteType)) {
    return res.status(400).json({ error: 'Invalid vote type' });
  }

  const userId = req.user?.id;
  const guestSessionId = req.guestSessionId;

  const client = await pgPool.connect();
  let action;
  try {
    await client.query('BEGIN');

    // Lock the confession row to prevent concurrent counter updates
    const confessionLock = await client.query(
      'SELECT id FROM confessions WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (confessionLock.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Confession not found' });
    }

    // Check existing vote
    const existingVote = userId
      ? await client.query(
          'SELECT id, vote_type FROM confession_votes WHERE confession_id = $1 AND user_uuid = $2',
          [id, userId]
        )
      : await client.query(
          'SELECT id, vote_type FROM confession_votes WHERE confession_id = $1 AND guest_session_id = $2',
          [id, guestSessionId]
        );

    if (existingVote.rows.length > 0) {
      const existing = existingVote.rows[0];
      if (existing.vote_type === voteType) {
        // Remove vote (toggle off)
        await client.query('DELETE FROM confession_votes WHERE id = $1', [existing.id]);
        const column = voteType === 'up' ? 'upvotes' : 'downvotes';
        await client.query(
          `UPDATE confessions SET ${column} = GREATEST(0, ${column} - 1) WHERE id = $1`,
          [id]
        );
        action = 'removed';
      } else {
        // Switch vote
        await client.query(
          'UPDATE confession_votes SET vote_type = $1 WHERE id = $2',
          [voteType, existing.id]
        );
        const addCol = voteType === 'up' ? 'upvotes' : 'downvotes';
        const removeCol = voteType === 'up' ? 'downvotes' : 'upvotes';
        await client.query(
          `UPDATE confessions SET ${addCol} = ${addCol} + 1, ${removeCol} = GREATEST(0, ${removeCol} - 1) WHERE id = $1`,
          [id]
        );
        action = 'switched';
      }
    } else {
      // New vote
      if (userId) {
        await client.query(
          'INSERT INTO confession_votes (confession_id, user_uuid, vote_type) VALUES ($1, $2, $3)',
          [id, userId, voteType]
        );
      } else {
        await client.query(
          'INSERT INTO confession_votes (confession_id, guest_session_id, vote_type) VALUES ($1, $2, $3)',
          [id, guestSessionId, voteType]
        );
      }
      const column = voteType === 'up' ? 'upvotes' : 'downvotes';
      await client.query(
        `UPDATE confessions SET ${column} = ${column} + 1 WHERE id = $1`,
        [id]
      );
      action = 'voted';
    }

    await client.query('COMMIT');
    const message =
      action === 'removed' ? 'Vote removed' : action === 'switched' ? 'Vote switched' : 'Vote recorded';
    res.json({ message, action });
  } catch (error) {
    await client.query('ROLLBACK').catch((rbErr) => {
      console.error('Vote rollback failed:', rbErr.message);
    });
    console.error('Vote error:', error);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// POST /api/confessions/:id/react - Add emoji reaction
router.post('/:id/react', optionalAuthenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { reactionType } = req.body || {};

    if (!REACTION_TYPES.has(reactionType)) {
      return res.status(400).json({ error: 'Invalid reaction type' });
    }

    const userId = req.user?.id;
    const guestSessionId = req.guestSessionId;

    try {
      if (userId) {
        await pgPool.query(
          'INSERT INTO confession_reactions (confession_id, user_uuid, reaction_type) VALUES ($1, $2, $3)',
          [id, userId, reactionType]
        );
      } else {
        await pgPool.query(
          'INSERT INTO confession_reactions (confession_id, guest_session_id, reaction_type) VALUES ($1, $2, $3)',
          [id, guestSessionId, reactionType]
        );
      }
      res.json({ message: 'Reaction added', action: 'added' });
    } catch (err) {
      if (err.code === '23505') {
        // unique violation -> toggle off
        if (userId) {
          await pgPool.query(
            'DELETE FROM confession_reactions WHERE confession_id = $1 AND user_uuid = $2 AND reaction_type = $3',
            [id, userId, reactionType]
          );
        } else {
          await pgPool.query(
            'DELETE FROM confession_reactions WHERE confession_id = $1 AND guest_session_id = $2 AND reaction_type = $3',
            [id, guestSessionId, reactionType]
          );
        }
        return res.json({ message: 'Reaction removed', action: 'removed' });
      }
      if (err.code === '23503') {
        return res.status(404).json({ error: 'Confession not found' }); // FK: no such confession
      }
      throw err;
    }
  } catch (error) {
    console.error('React error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/confessions/:id/comment - Add comment
router.post('/:id/comment', optionalAuthenticate, filterContent(['content']), async (req, res) => {
  try {
    const { id } = req.params;
    const { content } = req.body || {};

    if (typeof content !== 'string' || content.trim().length < 2) {
      return res.status(400).json({ error: 'Comment must be at least 2 characters' });
    }
    if (content.length > 1000) {
      return res.status(400).json({ error: 'Comment must be under 1000 characters' });
    }
    if (!moderateContent(content)) {
      return res.status(400).json({ error: 'Comment contains inappropriate content' });
    }

    const blocked = await blockedFor(req);

    // Can't reply to a confession whose author is blocked; either way looks like it doesn't exist
    if (req.user?.id) {
      const visible = await pgPool.query(
        `SELECT 1 FROM confessions WHERE id = $1 AND ${notBlockedAuthor('author_uuid', 2)}`,
        [id, blocked]
      );
      if (!visible.rowCount) {
        return res.status(404).json({ error: 'Confession not found' });
      }
    }

    // One statement: the counter bump and the comment commit together (or not at all), and a missing /
    // hidden confession yields zero rows instead of an FK error.
    const result = await pgPool.query(
      `WITH bumped AS (
         UPDATE confessions SET comment_count = comment_count + 1
         WHERE id = $1 AND is_approved = TRUE AND is_flagged = FALSE
           AND ${notBlockedAuthor('author_uuid', 6)}
         RETURNING id
       )
       INSERT INTO confession_comments (confession_id, author_uuid, is_anonymous, is_guest, guest_session_id, content)
       SELECT bumped.id, $2::uuid, TRUE, $3::boolean, $4::varchar, $5::text FROM bumped
       RETURNING id, content, is_anonymous, upvotes, created_at`,
      [
        id,
        req.user?.id || null,
        !req.user,
        req.user ? null : req.guestSessionId,
        content.trim(),
        blocked
      ]
    );

    if (!result.rowCount) {
      return res.status(404).json({ error: 'Confession not found' });
    }

    res.status(201).json({ comment: result.rows[0] });
  } catch (error) {
    console.error('Comment error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/confessions/:id/comments - Get comments for a confession
router.get('/:id/comments', optionalAuthenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { limit, offset } = pageParams(req.query, 20);
    const blocked = await blockedFor(req);

    // Comments of a hidden (flagged / unapproved / blocked-author) confession are hidden with it
    const visibleConfession = `EXISTS (
      SELECT 1 FROM confessions c
      WHERE c.id = confession_comments.confession_id
        AND c.is_approved = TRUE AND c.is_flagged = FALSE
        AND ${notBlockedAuthor('c.author_uuid', 4)}
    )`;

    const result = await pgPool.query(
      `SELECT id, content, is_anonymous, upvotes, created_at
       FROM confession_comments
       WHERE confession_id = $1 AND is_flagged = FALSE
         AND ${notBlockedAuthor('author_uuid', 4)}
         AND ${visibleConfession}
       ORDER BY created_at ASC
       LIMIT $2 OFFSET $3`,
      [id, limit, offset, blocked]
    );

    const countResult = await pgPool.query(
      `SELECT COUNT(*) as total FROM confession_comments
       WHERE confession_id = $1 AND is_flagged = FALSE
         AND ${notBlockedAuthor('author_uuid', 2)}
         AND EXISTS (
           SELECT 1 FROM confessions c
           WHERE c.id = confession_comments.confession_id
             AND c.is_approved = TRUE AND c.is_flagged = FALSE
             AND ${notBlockedAuthor('c.author_uuid', 2)}
         )`,
      [id, blocked]
    );

    res.json({
      comments: result.rows,
      total: Number.parseInt(countResult.rows[0].total, 10)
    });
  } catch (error) {
    console.error('Get comments error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/confessions/:id/share - Track a share
router.post('/:id/share', optionalAuthenticate, async (req, res) => {
  try {
    const { id } = req.params;
    await pgPool.query('UPDATE confessions SET share_count = share_count + 1 WHERE id = $1', [id]);
    res.json({ message: 'Share tracked' });
  } catch (error) {
    console.error('Share error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/confessions/:id/report - Report a confession or comment
router.post('/:id/report', optionalAuthenticate, async (req, res) => {
  try {
    const { id } = req.params;
    const { reason, description, commentId } = req.body || {};

    if (!reason) {
      return res.status(400).json({ error: 'Report reason is required' });
    }

    if (
      typeof reason !== 'string' ||
      reason.length > 255 ||
      (description != null && (typeof description !== 'string' || description.length > 2000))
    ) {
      return res.status(400).json({ error: 'Invalid report' });
    }

    if (commentId != null && commentId !== '' && !/^\d{1,9}$/.test(String(commentId))) {
      return res.status(400).json({ error: 'Invalid comment id' });
    }

    try {
      const ins = await pgPool.query(
        `INSERT INTO confession_reports (confession_id, comment_id, reporter_uuid, guest_session_id, reason, description)
         SELECT c.id, cm.id, $3::uuid, $4::varchar, $5::varchar, $6::text
         FROM confessions c
         LEFT JOIN confession_comments cm ON cm.id = $2::int AND cm.confession_id = c.id
         WHERE c.id = $1
           AND ($2::int IS NULL OR cm.id IS NOT NULL)`,
        [
          id,
          commentId ? Number.parseInt(commentId, 10) : null,
          req.user?.id || null,
          req.user ? null : req.guestSessionId,
          reason,
          description || null
        ]
      );

      if (!ins.rowCount) {
        return res.status(404).json({ error: 'Confession not found' });
      }
    } catch (insErr) {
      // uq_confession_report (reporter, confession): the same account reporting twice is a no-op, not a 500
      if (insErr.code === '23505') {
        return res.json({ message: 'Report submitted. Thank you for keeping BLoop safe!' });
      }
      throw insErr;
    }

    // Auto-flag at 5+ reports. Only distinct signed-in, non-guest reporters count: guest reports carry a
    // client-chosen session id, so counting them would let anyone hide any confession by spamming reports.
    const reportCount = await pgPool.query(
      `SELECT COUNT(DISTINCT r.reporter_uuid) AS cnt
       FROM confession_reports r
       JOIN users u ON u.uuid = r.reporter_uuid
       WHERE r.confession_id = $1 AND r.status = $2 AND COALESCE(u.account_type, 'user') <> 'guest'`,
      [id, 'pending']
    );

    if (Number.parseInt(reportCount.rows[0].cnt, 10) >= 5) {
      await pgPool.query('UPDATE confessions SET is_flagged = TRUE WHERE id = $1', [id]);
    }

    res.json({ message: 'Report submitted. Thank you for keeping BLoop safe!' });
  } catch (error) {
    console.error('Report error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/confessions/stats/overview - Get confession stats
router.get('/stats/overview', async (req, res) => {
  try {
    const stats = await cached60s('stats', async () => {
      const [totalResult, todayResult, topCategory] = await Promise.all([
        pgPool.query('SELECT COUNT(*) as total FROM confessions WHERE is_approved = TRUE'),
        pgPool.query("SELECT COUNT(*) as today FROM confessions WHERE created_at > NOW() - INTERVAL '24 hours'"),
        pgPool.query(
          `SELECT category, COUNT(*) as count
           FROM confessions WHERE is_approved = TRUE
           GROUP BY category ORDER BY count DESC LIMIT 1`
        )
      ]);

      return {
        totalConfessions: Number.parseInt(totalResult.rows[0].total, 10),
        todayConfessions: Number.parseInt(todayResult.rows[0].today, 10),
        topCategory: topCategory.rows[0]?.category || 'general'
      };
    });

    res.json(stats);
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
