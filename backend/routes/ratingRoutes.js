const express = require('express');
const router = express.Router();

let pgPool, redisClient;
router.setDependencies = (pool, redis) => { pgPool = pool; redisClient = redis; };

const { authenticate } = require('../middleware/authMiddleware');

// POST /api/ratings - submit app rating + optional feedback
router.post('/', authenticate, async (req, res) => {
  const { rating: rawRating, feedback } = req.body || {};
  const rating = Number(rawRating);
  if (rawRating == null || rawRating === '' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be 1-5' });
  }
  if (feedback != null && (typeof feedback !== 'string' || feedback.length > 2000)) {
    return res.status(400).json({ error: 'Feedback must be text of at most 2000 characters' });
  }

  try {
    // Upsert: one rating per user (update if already rated)
    await pgPool.query(
      `INSERT INTO app_ratings(user_uuid, rating, feedback)
      VALUES($1, $2, $3)
      ON CONFLICT (user_uuid)
      DO UPDATE SET rating = EXCLUDED.rating, feedback = EXCLUDED.feedback, created_at = NOW()`,
      [req.user.id, rating, feedback || null]
    );

    res.json({ success: true });
  } catch (err) {
    console.error('Rating submit error:', err);
    res.status(500).json({ error: 'Failed to save rating' });
  }
});

module.exports = router;
