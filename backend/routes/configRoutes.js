'use strict';

// Public config endpoint - exposes the subset of admin-configurable values that
// the frontend needs to display correctly (coin amounts, gate thresholds, feature flags).
// No authentication required; nothing sensitive is returned.

const express = require('express');
const router = express.Router();

router.get('/', (_req, res) => {
  try {
    const rc = require('../services/runtimeConfig');
    res.json({
      vip_messaging:    { ...rc.VIP_MESSAGING },
      chat_bundle:      { BUNDLE_COST_COINS: rc.CHAT_BUNDLE.BUNDLE_COST_COINS, BUNDLE_SIZE: rc.CHAT_BUNDLE.BUNDLE_SIZE },
      referee_reward:   { ...rc.REFEREE_REWARD },
      connect_min_coins: { ...rc.CONNECT_MIN_COINS },
      call_thresholds:  { ...rc.CALL_THRESHOLDS },
      coin_expiry_days: rc.COIN_EXPIRY.DAYS,
      live_photo:       { ...rc.LIVE_PHOTO },
    });
  } catch (err) {
    console.error('[configRoutes /]', err.message);
    res.status(500).json({ error: 'Config unavailable' });
  }
});

module.exports = router;
