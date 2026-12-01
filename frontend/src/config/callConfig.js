export const CALL_THRESHOLDS = {
  camera: 5,      // messages sent to unlock camera icon
  audio: 10,      // messages to unlock audio call
  video: 20,      // messages to unlock video call
};

export const CALL_PRICING = {
  PROMO_SECS: 60,             // max promotional seconds per call (actual value comes from billing_info.promoSecs)
  LOAN_SECS: 120,             // 2 minutes on loan
  COINS_PER_MIN: 15,          // payer coins per minute - audio (matches backend PAYER_RATES.audio)
  COINS_VIDEO_PER_MIN_PAYER: 25, // payer coins per minute - video, standard demand (matches backend PAYER_RATES.video.standard; surge is 60, server sends the real rate once known)
  DIRECT_CALL_MAX_SECS: 300,  // hard cap for direct-section calls (earner = known payer)
};

// Payer-facing display rates (bloop coins). These match the backend earnerTiers.js PAYER_RATES.
export const PAYER_RATES = {
  AUDIO_PER_MIN:   15, // bloop coins / min, standard demand (backend PAYER_RATES.audio.standard)
  VIDEO_PER_MIN:   25, // bloop coins / min, standard demand (backend PAYER_RATES.video.standard; surge is 60 - server sends the real locked rate once known)
  CHAT_PER_4_MSGS: 10, // bloop coins / 4 messages
};

// Earner payout rates in paise/min per tier - mirrors backend earnerTiers.js.
// Single source of truth; import this instead of defining local copies.
export const TIER_PAISE_PER_MIN = {
  starter: { audio: 50, video: 175 },
  elite:   { audio: 200, video: 700 },
};

// Earner payout range in INR/min (starter - elite tier). Used for display only when tiers are on.
// Actual per-call pause amounts come from the backend earnerTiers.js via the call history API.
export const EARNER_RATE_LABELS = {
  audio: '₹0.50–₹2/min',
  video: '₹1.75–₹7/min',
};

// Fallback labels until the server's per-earner rates load.
export const EARNER_RATE_LABELS_FLAT = {
  audio: '₹0.50/min',
  video: '₹1.75/min',
  chat:  '₹10/4 msgs',
};

// Human-readable rate labels (paired with the CoinIcon in the UI).
export const PAYER_RATE_LABELS = {
  audio: `${PAYER_RATES.AUDIO_PER_MIN}/min`,
  video: `${PAYER_RATES.VIDEO_PER_MIN}/min`,
  chat:  `${PAYER_RATES.CHAT_PER_4_MSGS}/4 msgs`,
};

// Fallback used only if the backend TURN-credentials endpoint fails or is not yet configured.
// Real ICE servers (with TURN) are fetched per-call via callsAPI.getTurnCredentials().
export const STUN_FALLBACK = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};