-- Bloop database schema: the single source of truth for every database.
-- Change the schema by editing this file, then run `npm run db:plan` to see the SQL that
-- brings a database in line with it and `npm run db:apply` to run it (see scripts/db-sync.js).
-- docker-compose also loads this file into an empty data volume.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Tables

-- Audit trail for admin money / KYC / compliance actions: who (Basic-auth user), whether the
-- super-admin key was presented, what, on which row, and why.
CREATE TABLE admin_actions (
  id SERIAL PRIMARY KEY,
  admin_user VARCHAR(100) NOT NULL,
  super_admin BOOLEAN DEFAULT false NOT NULL,
  action VARCHAR(50) NOT NULL,
  target_type VARCHAR(30) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  reason TEXT,
  details JSONB,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX idx_admin_actions_target ON admin_actions (target_type, target_id, created_at DESC);

CREATE TABLE churn_events (
  id SERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  days_inactive INTEGER,
  last_action TEXT,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  user_uuid UUID
);

CREATE INDEX idx_churn_events_user ON churn_events (user_uuid, event_type, created_at DESC);

CREATE TABLE cities (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL
);

CREATE TABLE conversations (
  id SERIAL PRIMARY KEY,
  last_message_at TIMESTAMP DEFAULT now(),
  created_at TIMESTAMP DEFAULT now(),
  user1_uuid UUID NOT NULL,
  user2_uuid UUID NOT NULL,
  CONSTRAINT conversations_user1_uuid_user2_uuid_key UNIQUE (user1_uuid, user2_uuid)
);

CREATE INDEX idx_conversations_last_message ON conversations (last_message_at DESC);
CREATE INDEX idx_conversations_user2_uuid ON conversations (user2_uuid);

CREATE TABLE referral_clicks (
  id BIGSERIAL PRIMARY KEY,
  referral_code TEXT NOT NULL,
  clicked_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  ip_hash TEXT,
  user_agent_hash TEXT,
  converted BOOLEAN DEFAULT false NOT NULL,
  converted_at TIMESTAMPTZ,
  converted_user_uuid UUID
);

CREATE INDEX idx_ref_clicks_code ON referral_clicks (referral_code, clicked_at DESC);

CREATE TABLE voice_intro_reports (
  id SERIAL PRIMARY KEY,
  reporter_uuid UUID NOT NULL,
  reported_uuid UUID NOT NULL,
  clip_key TEXT NOT NULL,
  reason VARCHAR(40) NOT NULL,
  status VARCHAR(20) DEFAULT 'open' NOT NULL,
  created_at TIMESTAMP DEFAULT now() NOT NULL,
  resolved_at TIMESTAMP
);

CREATE INDEX idx_voice_intro_reports_open ON voice_intro_reports (reported_uuid) WHERE status = 'open';
CREATE UNIQUE INDEX uq_voice_intro_reports_reporter_clip ON voice_intro_reports (reporter_uuid, clip_key);

CREATE TABLE webhook_events (
  id BIGSERIAL PRIMARY KEY,
  gateway VARCHAR(20) NOT NULL,
  event_id VARCHAR(100) NOT NULL,
  event_type VARCHAR(80) NOT NULL,
  payload JSONB,
  processed_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT webhook_events_gateway_event_id_key UNIQUE (gateway, event_id)
);

CREATE INDEX idx_webhook_events_gateway ON webhook_events (gateway, processed_at DESC);

CREATE TABLE zones (
  id SERIAL PRIMARY KEY,
  city VARCHAR(100) NOT NULL,
  name VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT zones_city_name_key UNIQUE (city, name)
);

CREATE TABLE localities (
  id SERIAL PRIMARY KEY,
  zone_id INTEGER NOT NULL REFERENCES zones(id) ON DELETE CASCADE,
  city VARCHAR(100) NOT NULL,
  name VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT localities_city_name_key UNIQUE (city, name)
);

CREATE INDEX idx_localities_zone ON localities (zone_id);

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE,
  password_hash VARCHAR(255),
  name VARCHAR(100) NOT NULL,
  age INTEGER,
  dob DATE,
  gender VARCHAR(50),
  country VARCHAR(100) DEFAULT 'Unknown' NOT NULL,
  location VARCHAR(255),
  bio TEXT,
  character_bio TEXT,
  profile_picture VARCHAR(500),
  interests JSONB,
  preferences JSONB,
  status_message TEXT,
  privacy_settings JSONB DEFAULT '{}'::jsonb,
  relationship_goal VARCHAR(100),
  respect_commitment VARCHAR(100),
  conflict_resolution VARCHAR(100),
  identity_verification_willing VARCHAR(100),
  university VARCHAR(255),
  occupation VARCHAR(255),
  company VARCHAR(255),
  is_guest BOOLEAN DEFAULT false,
  account_type VARCHAR(50) DEFAULT 'user',
  gender_verified BOOLEAN DEFAULT false,
  is_verified BOOLEAN DEFAULT false,
  subscription_plan VARCHAR(100),
  premium_tier VARCHAR(50) DEFAULT 'free',
  premium_expires_at TIMESTAMP,
  premium_started_at TIMESTAMP,
  account_status VARCHAR(50) DEFAULT 'active',
  flag_count INTEGER DEFAULT 0,
  is_flagged BOOLEAN DEFAULT false,
  banned_until TIMESTAMP,
  like_count INTEGER DEFAULT 0,
  coin_balance INTEGER DEFAULT 0 NOT NULL CHECK (coin_balance >= 0),
  wallet_balance INTEGER DEFAULT 0 NOT NULL CHECK (wallet_balance >= 0),
  total_session_time INTEGER DEFAULT 0,
  last_login TIMESTAMP,
  created_at TIMESTAMP DEFAULT now(),
  updated_at TIMESTAMP DEFAULT now(),
  language VARCHAR(50) DEFAULT 'English',
  avatar_key VARCHAR(50),
  audio_available BOOLEAN DEFAULT false,
  video_available BOOLEAN DEFAULT false,
  wallet_expires_at TIMESTAMPTZ,
  audio_calls_enabled BOOLEAN DEFAULT true,
  video_calls_enabled BOOLEAN DEFAULT true,
  chat_available BOOLEAN DEFAULT true,
  sound_enabled BOOLEAN DEFAULT true,
  show_online BOOLEAN DEFAULT true,
  read_receipts BOOLEAN DEFAULT true,
  safe_mode BOOLEAN DEFAULT false,
  language_flexible BOOLEAN DEFAULT false,
  public_key VARCHAR(200),
  earner_tier TEXT DEFAULT 'starter',
  premium_messages BOOLEAN DEFAULT false,
  payout_preference TEXT DEFAULT 'weekly',
  referred_by_code VARCHAR(32),
  referee_reward_granted BOOLEAN DEFAULT false NOT NULL,
  promotional_coin_balance INTEGER DEFAULT 0 NOT NULL CHECK (promotional_coin_balance >= 0),
  promo_expires_at TIMESTAMPTZ,
  free_trial_granted BOOLEAN DEFAULT false NOT NULL,
  languages TEXT[] DEFAULT '{}'::text[] NOT NULL,
  coin_hold INTEGER DEFAULT 0 NOT NULL,
  eqs_score NUMERIC(4,3),
  pss_score NUMERIC(4,3),
  opt_in_moderate_risk BOOLEAN DEFAULT false NOT NULL,
  uuid UUID NOT NULL,
  avg_call_duration_secs NUMERIC(7,1) DEFAULT 0 NOT NULL,
  distinct_repeat_payers INTEGER DEFAULT 0 NOT NULL,
  repeat_call_count INTEGER DEFAULT 0 NOT NULL,
  trial_calls_remaining INTEGER DEFAULT 10,
  coins_expire_at TIMESTAMPTZ,
  premium_messages_forced_off BOOLEAN DEFAULT false NOT NULL,
  premium_messages_forced_off_reason TEXT,
  premium_messages_forced_off_until TIMESTAMPTZ,
  premium_messages_updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  referral_type VARCHAR(32) DEFAULT 'traditional_earner_varying',
  payer_referral_inr_balance NUMERIC(12,2) DEFAULT 0 NOT NULL,
  total_calls INTEGER DEFAULT 0 NOT NULL,
  avg_call_rating NUMERIC(3,2) DEFAULT 3.50 NOT NULL,
  timezone VARCHAR(64) DEFAULT 'Asia/Kolkata',
  locale VARCHAR(16) DEFAULT 'en-IN',
  height_cm SMALLINT,
  build VARCHAR(20),
  appearance VARCHAR(20),
  mother_tongue VARCHAR(50),
  city_id INTEGER,
  payer_tier VARCHAR(20) DEFAULT 'standard',
  razorpay_subscription_id VARCHAR(100),
  paddle_subscription_id VARCHAR(100),
  phone_number VARCHAR(20),
  sms_notifications_enabled BOOLEAN DEFAULT false NOT NULL,
  tier_effective_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  next_tier_review_at TIMESTAMPTZ DEFAULT (now() + '30 days'::interval) NOT NULL,
  cooldown_started_at TIMESTAMPTZ,
  earner_wallet_paise BIGINT DEFAULT 0 NOT NULL CHECK (earner_wallet_paise >= 0),
  -- Lifetime running total of accepted call minutes not yet converted to cash. NOT reset by
  -- performance-period rollover (unlike earner_performance_periods.accepted_*_minutes, which is
  -- period-scoped for tier qualification only). Valued at the earner's CURRENT tier rate at
  -- withdrawal time, not the rate active when the minutes were earned.
  unpaid_audio_minutes NUMERIC(12,2) DEFAULT 0 NOT NULL CHECK (unpaid_audio_minutes >= 0),
  unpaid_video_minutes NUMERIC(12,2) DEFAULT 0 NOT NULL CHECK (unpaid_video_minutes >= 0),
  last_active_at TIMESTAMPTZ,
  coins_per_min INTEGER DEFAULT 5 NOT NULL,
  onboarding_complete BOOLEAN DEFAULT false NOT NULL,
  city VARCHAR(100),
  locality VARCHAR(100),
  is_earner BOOLEAN DEFAULT false NOT NULL,
  email_verified BOOLEAN DEFAULT false NOT NULL,
  phone_verified BOOLEAN DEFAULT false NOT NULL,
  opener_message TEXT,
  voice_intro_url TEXT,
  voice_intro_key TEXT,
  voice_intro_duration_sec SMALLINT,
  onboarding_draft JSONB,
  verification_status VARCHAR(20) DEFAULT 'unverified' NOT NULL CHECK (verification_status IN ('unverified', 'verified')),
  verified_at TIMESTAMPTZ,
  match_mood VARCHAR(20),
  match_purpose VARCHAR(20),
  naughty_mode BOOLEAN DEFAULT false,
  saved_upi_id TEXT,
  saved_bank_account TEXT,
  saved_ifsc_code VARCHAR(11),
  saved_account_holder_name VARCHAR(100),
  razorpay_contact_id VARCHAR(50),
  pan_number TEXT,
  payout_method_changed_at TIMESTAMPTZ,
  upi_hash VARCHAR(64),
  bank_hash VARCHAR(64),
  pan_hash VARCHAR(64),
  aadhaar_last4 BYTEA,
  aadhaar_verified_at TIMESTAMPTZ,
  kyc_submitted_at TIMESTAMPTZ,
  kyc_status VARCHAR(20) DEFAULT 'none' NOT NULL CHECK (kyc_status IN ('none', 'pending', 'verified', 'rejected')),
  kyc_note TEXT,
  gender_investigation_active BOOLEAN DEFAULT false NOT NULL,
  gender_suspended BOOLEAN DEFAULT false NOT NULL,
  gender_appeal_at TIMESTAMPTZ,
  gender_appeal_note TEXT,
  tos_version VARCHAR(20),
  tos_accepted_at TIMESTAMPTZ,
  age_confirmed_at TIMESTAMPTZ,
  hide_read_receipts BOOLEAN DEFAULT false NOT NULL,
  zone_id INTEGER REFERENCES zones(id) ON DELETE SET NULL,
  qualifying_calls SMALLINT DEFAULT 0 NOT NULL,
  bingle_id TEXT UNIQUE,
  name_changed_at TIMESTAMPTZ,
  last_reminded_at DATE,
  CONSTRAINT chk_coin_hold_lte_balance CHECK (coin_hold <= coin_balance),
  CONSTRAINT users_uuid_unique UNIQUE (uuid)
);

CREATE INDEX idx_users_account_type ON users (account_type);
CREATE INDEX idx_users_coins_expire ON users (coins_expire_at) WHERE coins_expire_at IS NOT NULL;
-- Hourly promo-expiry sweep (PromoExpiryService) selects only users with unexpired-balance rows.
CREATE INDEX IF NOT EXISTS idx_users_promo_expiry ON users (promo_expires_at) WHERE promotional_coin_balance > 0 AND promo_expires_at IS NOT NULL;
CREATE INDEX idx_users_country ON users (country);
CREATE INDEX idx_users_country_gender_age ON users (country, gender, age) WHERE account_status = 'active';
CREATE INDEX idx_users_earner_premium ON users (id) WHERE premium_messages = true AND premium_messages_forced_off = false;
CREATE INDEX idx_users_earner_tier ON users (earner_tier) WHERE earner_tier IS NOT NULL;
CREATE INDEX idx_users_guest_created ON users (created_at) WHERE is_guest = true;
CREATE INDEX idx_users_is_earner ON users (is_earner) WHERE is_earner = true;
CREATE INDEX IF NOT EXISTS idx_users_earner_tier_review ON users (next_tier_review_at) WHERE is_earner = true;
CREATE INDEX idx_users_is_flagged ON users (is_flagged);
CREATE INDEX idx_users_last_active ON users (last_active_at) WHERE last_active_at IS NOT NULL;
CREATE INDEX idx_users_last_login ON users (last_login DESC);
-- One PAN per in-review/verified KYC. Rejected rows don't hold the PAN so a re-enter can't block its owner.
CREATE UNIQUE INDEX idx_users_pan_kyc_unique ON users (UPPER(TRIM(pan_number))) WHERE pan_number IS NOT NULL AND kyc_status IN ('pending', 'verified');
CREATE INDEX idx_users_referred_by_code ON users (referred_by_code) WHERE referred_by_code IS NOT NULL;
CREATE UNIQUE INDEX idx_users_rtd_subscription ON users (razorpay_subscription_id) WHERE razorpay_subscription_id IS NOT NULL;
CREATE INDEX idx_users_saved_bank_account ON users (saved_bank_account) WHERE saved_bank_account IS NOT NULL;
CREATE INDEX idx_users_saved_upi_lower ON users (LOWER(saved_upi_id)) WHERE saved_upi_id IS NOT NULL;
CREATE INDEX idx_users_unique_phone ON users (phone_number) WHERE phone_number IS NOT NULL;
CREATE INDEX idx_users_bank_hash ON users (bank_hash) WHERE bank_hash IS NOT NULL;
CREATE UNIQUE INDEX idx_users_pan_hash_kyc ON users (pan_hash) WHERE pan_hash IS NOT NULL AND kyc_status IN ('pending', 'verified');
CREATE UNIQUE INDEX idx_users_verified_phone ON users (phone_number) WHERE phone_number IS NOT NULL AND phone_verified = true;
COMMENT ON COLUMN users.character_bio IS 'Auto-generated bio from character questions';
COMMENT ON COLUMN users.relationship_goal IS 'User relationship goal (character question)';
COMMENT ON COLUMN users.respect_commitment IS 'Commitment to respect: yes, no';
COMMENT ON COLUMN users.conflict_resolution IS 'How user handles conflict: calm discussion, compromise, need space, avoid';
COMMENT ON COLUMN users.identity_verification_willing IS 'Willing to verify identity: yes, maybe, no';

CREATE TABLE app_ratings (
  id SERIAL PRIMARY KEY,
  rating SMALLINT NOT NULL CHECK (rating >= 1 AND rating <= 5),
  feedback TEXT,
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID REFERENCES users(uuid) ON DELETE CASCADE UNIQUE
);

CREATE TABLE blocked_users (
  id SERIAL PRIMARY KEY,
  reason VARCHAR(255),
  created_at TIMESTAMP DEFAULT now(),
  blocker_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  blocked_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_blocked_users_blocked_uuid ON blocked_users (blocked_uuid);
CREATE UNIQUE INDEX uq_blocked_users_pair ON blocked_users (blocker_uuid, blocked_uuid);

CREATE TABLE call_sessions (
  id VARCHAR(40) PRIMARY KEY,
  call_type VARCHAR(10) NOT NULL CHECK (call_type IN ('audio', 'video', 'chat')),
  mode VARCHAR(20) DEFAULT 'normal' CHECK (mode IN ('normal', 'spark', 'matchmaking', 'random', 'earner_free', 'timepass')),
  status VARCHAR(20) DEFAULT 'ringing' CHECK (status IN ('ringing', 'active', 'ended', 'declined', 'missed')),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration_seconds INTEGER,
  coins_charged INTEGER DEFAULT 0,
  earning_paise_awarded INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  locked_rate_coins INTEGER,
  caller_uuid UUID NOT NULL REFERENCES users(uuid),
  receiver_uuid UUID REFERENCES users(uuid),
  ring_earner_ids UUID[] DEFAULT '{}'::uuid[],
  billing_ended_at TIMESTAMPTZ,
  earner_tier_at_start VARCHAR(20),
  earner_audio_rate_paise_per_min INTEGER,
  earner_video_rate_paise_per_min INTEGER,
  free_seconds_used INTEGER DEFAULT 0,
  chargeable_duration_seconds INTEGER DEFAULT 0,
  base_earning_paise BIGINT DEFAULT 0,
  settled_at TIMESTAMPTZ,
  video_switch_secs INTEGER,
  switch_audio_rate_coins INTEGER
);

CREATE INDEX idx_call_sessions_active_sweeper ON call_sessions (started_at) WHERE status = 'active' AND call_type <> 'chat';
CREATE INDEX idx_call_sessions_caller_ended ON call_sessions (caller_uuid, ended_at DESC) WHERE status = 'ended';
CREATE INDEX idx_call_sessions_caller_uuid ON call_sessions (caller_uuid, created_at DESC);
CREATE INDEX idx_call_sessions_receiver_ended ON call_sessions (receiver_uuid, ended_at DESC) WHERE status = 'ended';
CREATE INDEX idx_call_sessions_receiver_settled ON call_sessions (receiver_uuid, settled_at DESC) WHERE settled_at IS NOT NULL;
CREATE INDEX idx_call_sessions_receiver_uuid ON call_sessions (receiver_uuid, created_at DESC);
CREATE INDEX idx_call_sessions_ringing ON call_sessions (created_at) WHERE status = 'ringing';
CREATE UNIQUE INDEX uq_call_sessions_payer_ringing_mm ON call_sessions (caller_uuid) WHERE status = 'ringing' AND mode = 'matchmaking' AND receiver_uuid IS NULL;

-- Coin-hold ledger (services/coinHoldService.js) is the only writer of coin_holds.
-- users.coin_hold = SUM(amount) of the user's 'held' rows. No FK to call_sessions: matchmaking
-- hold is placed before its call row is inserted.
CREATE TABLE coin_holds (
  call_id VARCHAR(40) PRIMARY KEY,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  state VARCHAR(10) DEFAULT 'held' NOT NULL CHECK (state IN ('held', 'released', 'converted')),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  resolved_at TIMESTAMPTZ
);

CREATE INDEX idx_coin_holds_user_held ON coin_holds (user_uuid) WHERE state = 'held';
CREATE INDEX idx_coin_holds_held_created ON coin_holds (created_at) WHERE state = 'held';
CREATE INDEX idx_users_coin_hold_pos ON users (uuid) WHERE coin_hold > 0;

CREATE TABLE call_ratings (
  id SERIAL PRIMARY KEY,
  call_id VARCHAR(40) NOT NULL REFERENCES call_sessions(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating >= 1 AND rating <= 5),
  feedback TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  rater_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  rated_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT call_ratings_call_id_rater_uuid_key UNIQUE (call_id, rater_uuid)
);

CREATE INDEX idx_call_ratings_rated ON call_ratings (rated_uuid, created_at DESC);

CREATE TABLE coin_ledger (
  id SERIAL PRIMARY KEY,
  change INTEGER NOT NULL,
  reason VARCHAR(80) NOT NULL,
  balance_after INTEGER NOT NULL,
  reference_id VARCHAR(120),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  from_user_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL
);

CREATE INDEX idx_coin_ledger_fromuser ON coin_ledger (from_user_uuid) WHERE from_user_uuid IS NOT NULL;
CREATE UNIQUE INDEX idx_coin_ledger_gift_order ON coin_ledger (user_uuid, reference_id) WHERE reference_id IS NOT NULL AND reason = 'gift';
CREATE UNIQUE INDEX idx_coin_ledger_one_time_bonus ON coin_ledger (user_uuid, reason) WHERE reason IN ('bonus:streak_milestone_7', 'bonus:streak_milestone_10', 'bonus:streak_milestone_30', 'referral_signup_bonus');
CREATE INDEX idx_coin_ledger_reason ON coin_ledger (reason);
CREATE INDEX idx_coin_ledger_reason_purchase ON coin_ledger (reason text_pattern_ops) WHERE reason ~~ 'purchase:%';
CREATE UNIQUE INDEX idx_coin_ledger_reversal_once ON coin_ledger (reference_id) WHERE reason ~~ 'reversal:%' AND reference_id IS NOT NULL;
CREATE INDEX idx_coin_ledger_user_uuid ON coin_ledger (user_uuid, created_at DESC);
-- Purchase idempotency lookups by payment/transaction reference (paddle verify + webhook) - without this they scan coin_ledger.
CREATE INDEX IF NOT EXISTS idx_coin_ledger_purchase_ref ON coin_ledger (reference_id) WHERE reason ~~ 'purchase:%' AND reference_id IS NOT NULL;

CREATE TABLE coin_lots (
  id BIGSERIAL PRIMARY KEY,
  original_coins INTEGER NOT NULL CHECK (original_coins > 0),
  remaining_coins INTEGER NOT NULL CHECK (remaining_coins >= 0),
  purchased_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  source_reference VARCHAR(120),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT coin_lots_check CHECK (remaining_coins <= original_coins)
);

CREATE INDEX idx_coin_lots_user_fifo ON coin_lots (user_uuid, expires_at, purchased_at, id) WHERE remaining_coins > 0;
CREATE INDEX idx_coin_lots_user_uuid ON coin_lots (user_uuid);
-- Refund / dispute clawback finds the lot by source_reference.
CREATE INDEX IF NOT EXISTS idx_coin_lots_source_ref ON coin_lots (source_reference) WHERE source_reference IS NOT NULL;

CREATE TABLE coin_lot_allocations (
  id BIGSERIAL PRIMARY KEY,
  lot_id BIGINT NOT NULL REFERENCES coin_lots(id),
  ledger_entry_id INTEGER REFERENCES coin_ledger(id) ON DELETE SET NULL,
  coins_consumed INTEGER NOT NULL CHECK (coins_consumed > 0),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX idx_coin_lot_alloc_ledger ON coin_lot_allocations (ledger_entry_id);
CREATE INDEX idx_coin_lot_alloc_lot ON coin_lot_allocations (lot_id);

CREATE TABLE coin_purchases (
  razorpay_payment_id VARCHAR(64) PRIMARY KEY,
  user_uuid UUID NOT NULL REFERENCES users(uuid),
  pack_id VARCHAR(40) NOT NULL,
  coins_added INTEGER NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- first, a user with an open debt cannot start calls (coinPurchaseService, callBillingService).
CREATE TABLE user_coin_debt (
  id SERIAL PRIMARY KEY,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  source_ref VARCHAR(100) NOT NULL UNIQUE,
  payment_id VARCHAR(100),
  amount_coins INTEGER NOT NULL CHECK (amount_coins > 0),
  remaining_coins INTEGER NOT NULL CHECK (remaining_coins >= 0),
  state VARCHAR(12) DEFAULT 'open' NOT NULL CHECK (state IN ('open', 'settled', 'written_off')),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  settled_at TIMESTAMPTZ,
  CONSTRAINT user_coin_debt_remaining_le_amount CHECK (remaining_coins <= amount_coins)
);

CREATE INDEX idx_user_coin_debt_open ON user_coin_debt (user_uuid, created_at) WHERE state = 'open';

CREATE TABLE commission_ledger (
  id SERIAL PRIMARY KEY,
  source_type VARCHAR(30) NOT NULL,
  source_transaction_id BIGINT NOT NULL,
  gross_inr NUMERIC(10,2) NOT NULL,
  rate NUMERIC(5,4) NOT NULL,
  commission_inr NUMERIC(10,2) NOT NULL,
  tier_name VARCHAR(30) NOT NULL,
  credited_at TIMESTAMPTZ DEFAULT now(),
  hold_until TIMESTAMPTZ,
  released BOOLEAN DEFAULT true NOT NULL,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  referrer_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  referred_user_uuid UUID,
  -- Set when the source purchase was refunded / chargeback sent (commissionService.reverseCommission).
  reversed_at TIMESTAMPTZ,
  reversed_inr NUMERIC(10,2) DEFAULT 0 NOT NULL,
  CONSTRAINT commission_ledger_source_type_source_transaction_id_key UNIQUE (source_type, source_transaction_id)
);

CREATE INDEX idx_commission_ledger_pending_reverse ON commission_ledger (hold_until) WHERE released = false AND reversed_at IS NULL; -- verify exact partial predicate in source
CREATE INDEX idx_commission_ledger_referred ON commission_ledger (referred_user_uuid);
CREATE INDEX idx_commission_ledger_referrer ON commission_ledger (referrer_uuid, credited_at DESC);

CREATE TABLE commission_withdrawals (
  id SERIAL PRIMARY KEY,
  amount_inr NUMERIC(10,2) NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' NOT NULL,
  auto_approved BOOLEAN DEFAULT false NOT NULL,
  upi_id VARCHAR(100),
  bank_account VARCHAR(100),
  ifsc_code VARCHAR(20),
  admin_note TEXT,
  requested_at TIMESTAMPTZ DEFAULT now(),
  processed_at TIMESTAMPTZ,
  source VARCHAR(20) DEFAULT 'earner' NOT NULL,
  referrer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_commission_withdrawals_referrer ON commission_withdrawals (referrer_uuid, requested_at DESC);
CREATE INDEX idx_commission_withdrawals_status ON commission_withdrawals (status) WHERE status = 'pending';
CREATE UNIQUE INDEX idx_one_pending_commission_withdrawal ON commission_withdrawals (referrer_uuid) WHERE status = 'pending';

CREATE TABLE confessions (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200),
  content TEXT NOT NULL,
  category VARCHAR(100),
  tags TEXT[],
  is_anonymous BOOLEAN DEFAULT true,
  is_guest BOOLEAN DEFAULT false,
  guest_session_id VARCHAR(255),
  upvotes INTEGER DEFAULT 0,
  downvotes INTEGER DEFAULT 0,
  share_count INTEGER DEFAULT 0,
  view_count INTEGER DEFAULT 0,
  comment_count INTEGER DEFAULT 0,
  source_tag VARCHAR(64),
  is_flagged BOOLEAN DEFAULT false,
  is_approved BOOLEAN DEFAULT true,
  is_trending BOOLEAN DEFAULT false,
  trending_score NUMERIC DEFAULT 0,
  created_at TIMESTAMP DEFAULT now(),
  updated_at TIMESTAMP DEFAULT now(),
  author_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL
);

CREATE INDEX idx_confessions_author ON confessions (author_uuid) WHERE author_uuid IS NOT NULL;
CREATE INDEX idx_confessions_category ON confessions (category);
CREATE INDEX idx_confessions_created_at ON confessions (created_at DESC);
CREATE INDEX idx_confessions_feed ON confessions (created_at DESC) WHERE is_approved AND NOT is_flagged;
CREATE INDEX idx_confessions_trending_score ON confessions (trending_score DESC);

CREATE TABLE confession_comments (
  id SERIAL PRIMARY KEY,
  confession_id INTEGER NOT NULL REFERENCES confessions(id) ON DELETE CASCADE,
  is_anonymous BOOLEAN DEFAULT true,
  is_guest BOOLEAN DEFAULT false,
  guest_session_id VARCHAR(255),
  content TEXT NOT NULL,
  upvotes INTEGER DEFAULT 0,
  is_flagged BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT now(),
  author_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL
);

CREATE INDEX idx_confession_comments_author ON confession_comments (author_uuid) WHERE author_uuid IS NOT NULL;
CREATE INDEX idx_confession_comments_confession ON confession_comments (confession_id, created_at ASC);

CREATE TABLE confession_reactions (
  id SERIAL PRIMARY KEY,
  confession_id INTEGER NOT NULL REFERENCES confessions(id) ON DELETE CASCADE,
  guest_session_id VARCHAR(255),
  reaction_type VARCHAR(50) NOT NULL,
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  CONSTRAINT confession_reactions_confession_id_guest_session_id_reaction_type_key UNIQUE (confession_id, guest_session_id, reaction_type),
  CONSTRAINT confession_reactions_confession_id_user_uuid_reaction_type_key UNIQUE (confession_id, user_uuid, reaction_type)
);

CREATE INDEX idx_confession_reactions_user ON confession_reactions (user_uuid) WHERE user_uuid IS NOT NULL;

CREATE TABLE confession_reports (
  id SERIAL PRIMARY KEY,
  confession_id INTEGER REFERENCES confessions(id) ON DELETE CASCADE,
  comment_id INTEGER REFERENCES confession_comments(id) ON DELETE CASCADE,
  guest_session_id VARCHAR(255),
  reason VARCHAR(255) NOT NULL,
  description TEXT,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved', 'dismissed')),
  created_at TIMESTAMP DEFAULT now(),
  reporter_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  CONSTRAINT uq_confession_report UNIQUE (reporter_uuid, confession_id)
);

CREATE TABLE confession_votes (
  id SERIAL PRIMARY KEY,
  confession_id INTEGER NOT NULL REFERENCES confessions(id) ON DELETE CASCADE,
  guest_session_id VARCHAR(255),
  vote_type VARCHAR(10) NOT NULL,
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  CONSTRAINT confession_votes_confession_id_guest_session_id_key UNIQUE (confession_id, guest_session_id),
  CONSTRAINT confession_votes_confession_id_user_uuid_key UNIQUE (confession_id, user_uuid)
);

CREATE INDEX idx_confession_votes_user ON confession_votes (user_uuid) WHERE user_uuid IS NOT NULL;

CREATE TABLE dating_preferences (
  id SERIAL PRIMARY KEY,
  min_age INTEGER DEFAULT 18,
  max_age INTEGER DEFAULT 100,
  interested_in VARCHAR(50),
  max_distance INTEGER,
  created_at TIMESTAMP DEFAULT now(),
  updated_at TIMESTAMP DEFAULT now(),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE UNIQUE
);

CREATE TABLE device_tokens (
  id BIGSERIAL PRIMARY KEY,
  token TEXT NOT NULL,
  platform VARCHAR(16) NOT NULL CHECK (platform IN ('fcm', 'web')),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT device_tokens_user_uuid_platform_key UNIQUE (user_uuid, platform)
);

CREATE TABLE earner_free_connect_settings (
  enabled BOOLEAN DEFAULT false NOT NULL,
  daily_limit_mins SMALLINT DEFAULT 30 NOT NULL CHECK (daily_limit_mins >= 1 AND daily_limit_mins <= 60),
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  earner_uuid UUID REFERENCES users(uuid) ON DELETE CASCADE PRIMARY KEY
);

CREATE TABLE earner_mood (
  mood_tag VARCHAR(30) CHECK ((mood_tag IN ('happy', 'bored', 'low', 'fun')) OR mood_tag IS NULL),
  safe_mode_compatible BOOLEAN DEFAULT true NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  purpose VARCHAR(20) DEFAULT 'open',
  earner_uuid UUID REFERENCES users(uuid) ON DELETE CASCADE PRIMARY KEY
);

-- Runtime-configurable cycle/tier parameters (admin-editable without redeploy).
-- Keys: default_cycle_days, per_tier_cycle_days, promotion_mode,
-- early_withdrawal_penalty_pct, min_mid_season_conversion_inr,
-- max_mid_season_conversions, season_demand_multiplier.
CREATE TABLE tier_config (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

INSERT INTO tier_config (key, value) VALUES
  ('default_cycle_days', '{"value": 14}'),
  ('per_tier_cycle_days', '{}'),
  ('promotion_mode', '{"value": "instant"}'),
  ('early_withdrawal_penalty_pct', '{"value": 10}'),
  ('min_mid_season_conversion_inr', '{"value": 50}'),
  ('max_mid_season_conversions', '{"value": 3}'),
  ('season_demand_multiplier', '{"value": 1.0}')
ON CONFLICT DO NOTHING;

-- Global synchronized seasons. All earner periods belong to a season, everyone's
-- cycle starts and ends together. season_number is monotonic and gapless.
CREATE TABLE tier_seasons (
  id BIGSERIAL PRIMARY KEY,
  season_number INTEGER NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  cycle_days INTEGER NOT NULL,
  per_tier_days JSONB,
  rolled_over_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT tier_seasons_season_number_key UNIQUE (season_number)
);

CREATE INDEX idx_tier_seasons_active ON tier_seasons (start_at, end_at);

CREATE TABLE earner_performance_periods (
  id BIGSERIAL PRIMARY KEY,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  chargeable_seconds BIGINT DEFAULT 0 NOT NULL,
  qualifying_calls INTEGER DEFAULT 0 NOT NULL,
  unique_returning_payers INTEGER DEFAULT 0 NOT NULL,
  tier_at_start VARCHAR(20) NOT NULL,
  review_status VARCHAR(20) DEFAULT 'active' NOT NULL CHECK (review_status IN ('active', 'reviewed', 'promoted_early', 'season_end')),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  accepted_audio_minutes NUMERIC(10,2) DEFAULT 0,
  accepted_video_minutes NUMERIC(10,2) DEFAULT 0,
  promo_minutes_granted NUMERIC(10,2) DEFAULT 0,
  promo_minutes_eligible NUMERIC(10,2) DEFAULT 0,
  missed_period_count SMALLINT DEFAULT 0,
  season_id BIGINT REFERENCES tier_seasons(id),
  pending_promotion_tier TEXT,
  peak_tier TEXT,
  conversions_used SMALLINT DEFAULT 0 NOT NULL,
  boost_bonus_minutes NUMERIC(10,2) DEFAULT 0 NOT NULL,
  CONSTRAINT earner_performance_periods_earner_uuid_period_start_key UNIQUE (earner_uuid, period_start)
);

CREATE INDEX idx_epp_earner_status ON earner_performance_periods (earner_uuid, review_status);
CREATE INDEX idx_epp_season ON earner_performance_periods (season_id, review_status);

-- Admin-configurable earner tiers (4-tier engine: replaces the fixed starter/elite
-- EARNER_TIERS code object; config/earnerTiers.js now caches this table in memory,
-- reloaded on boot and after any admin edit).
CREATE TABLE earner_tiers (
  id SERIAL PRIMARY KEY,
  tier_key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  threshold_minutes INTEGER NOT NULL CHECK (threshold_minutes >= 0),
  audio_rate_paise INTEGER NOT NULL CHECK (audio_rate_paise > 0),
  video_rate_paise INTEGER NOT NULL CHECK (video_rate_paise > 0),
  message_rate_paise INTEGER NOT NULL CHECK (message_rate_paise >= 0),
  promo_cap_minutes INTEGER DEFAULT 0,
  promo_cap_pct NUMERIC(5,2) CHECK (promo_cap_pct >= 0 AND promo_cap_pct <= 100),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  color TEXT,
  daily_target_paise INTEGER NOT NULL DEFAULT 25000 CHECK (daily_target_paise >= 0),
  quality_prior NUMERIC(3,2) NOT NULL DEFAULT 0.500 CHECK (quality_prior >= 0 AND quality_prior <= 1),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT earner_tiers_promo_cap_exclusive CHECK (promo_cap_minutes IS NULL OR promo_cap_pct IS NULL)
);

-- Effective-dated rate history per tier. Admin rate edits insert a new row here
-- rather than mutating earners directly, so post-period withdrawal/audit can stay
-- auditable against the rate schedule that was actually in effect.
CREATE TABLE tier_rate_versions (
  id SERIAL PRIMARY KEY,
  tier_id INTEGER NOT NULL REFERENCES earner_tiers(id),
  audio_rate_paise INTEGER NOT NULL,
  video_rate_paise INTEGER NOT NULL,
  promo_cap_minutes INTEGER,
  promo_cap_pct NUMERIC(5,2) CHECK (promo_cap_pct >= 0 AND promo_cap_pct <= 100),
  effective_from TIMESTAMPTZ NOT NULL,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT tier_rate_versions_promo_cap_exclusive CHECK (promo_cap_minutes IS NULL OR promo_cap_pct IS NULL)
);

CREATE INDEX idx_tier_rate_effective ON tier_rate_versions (tier_id, effective_from DESC);

-- Seed: matches the rates the old hardcoded EARNER_TIERS object used to have:
-- promo_cap_minutes: 60 is a starting default (not specified by product); can
-- promo-minute qualification credit at roughly what as daily catch-up or the
-- 3-promo-minute-call budget (RATE_PROMO_3MIN_PER_CALL) would normally reach,
-- i.e. at most 1/5th of Elite's 300-minute threshold - admin-editable from here on.
INSERT INTO earner_tiers (tier_key, display_name, threshold_minutes, audio_rate_paise, video_rate_paise, message_rate_paise, promo_cap_minutes, sort_order, is_active, color, daily_target_paise, quality_prior) VALUES
  ('starter', 'Starter', 0, 50, 175, 5, 60, 0, true, '#9ca3af', 25000, 0.50),
  ('growth', 'Growth', 200, 100, 350, 12, 60, 1, true, '#3b82f6', 50000, 0.60),
  ('premium', 'Premium', 350, 150, 525, 20, 60, 2, true, '#a855f7', 75000, 0.70),
  ('elite', 'Elite', 500, 200, 700, 33, 60, 3, true, '#f59e0b', 100000, 0.80)
ON CONFLICT (tier_key) DO NOTHING;

INSERT INTO tier_rate_versions (tier_id, audio_rate_paise, video_rate_paise, promo_cap_minutes, effective_from, created_by)
SELECT id, audio_rate_paise, video_rate_paise, promo_cap_minutes, created_at, 'seed' FROM earner_tiers
ON CONFLICT DO NOTHING;

CREATE TABLE earner_tier_history (
  id BIGSERIAL PRIMARY KEY,
  previous_tier VARCHAR(20) NOT NULL,
  new_tier VARCHAR(20) NOT NULL,
  change_type VARCHAR(20) NOT NULL CHECK (change_type IN ('promotion', 'demotion', 'admin_override', 'initial')),
  effective_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  chargeable_minutes_at_decision INTEGER DEFAULT 0 NOT NULL,
  qualifying_calls_at_decision INTEGER DEFAULT 0 NOT NULL,
  returning_payers_at_decision INTEGER DEFAULT 0 NOT NULL,
  reason TEXT,
  source VARCHAR(30) DEFAULT 'system' NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_eth_earner_effective ON earner_tier_history (earner_uuid, effective_at DESC);

-- One weekly bonus per earner per ISO week (tierService.runWeeklyBonusSweep) written with the wallet credit.
CREATE TABLE earner_weekly_bonuses (
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  iso_week VARCHAR(10) NOT NULL,
  bonus_paise INTEGER NOT NULL CHECK (bonus_paise > 0),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  PRIMARY KEY (earner_uuid, iso_week)
);

CREATE TABLE earner_wallet_ledger (
  id SERIAL NOT NULL,
  change INTEGER NOT NULL,
  reason VARCHAR(80) NOT NULL,
  balance_after BIGINT NOT NULL,
  call_id VARCHAR(40),
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  from_user_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  reference_id VARCHAR(80),
  CONSTRAINT butterfly_ledger_pkey PRIMARY KEY (id)
);

CREATE INDEX idx_butterfly_ledger_user_uuid ON earner_wallet_ledger (user_uuid, created_at DESC);
CREATE INDEX idx_earner_wallet_ledger_from_user ON earner_wallet_ledger (from_user_uuid) WHERE from_user_uuid IS NOT NULL;
CREATE INDEX idx_earner_wallet_ledger_user_created ON earner_wallet_ledger (user_uuid, created_at DESC) WHERE change > 0;

-- Audit trail for users.unpaid_audio_minutes / unpaid_video_minutes. SUM(minutes) per user+type
-- must equal the column. The partial unique indexes make accrual exactly-once per call and
-- withdraw/restore exacty-once per withdrawal (webhook retries, double settlement).
CREATE TABLE earner_minutes_ledger (
  id BIGSERIAL PRIMARY KEY,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  call_type VARCHAR(10) NOT NULL CHECK (call_type IN ('audio', 'video')),
  minutes NUMERIC(12,2) NOT NULL,
  reason VARCHAR(20) NOT NULL CHECK (reason IN ('accrual', 'withdrawal', 'restore', 'admin_adjust')),
  call_id VARCHAR(40),
  withdrawal_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_eml_accrual_once ON earner_minutes_ledger (call_id) WHERE reason = 'accrual';
CREATE UNIQUE INDEX idx_eml_withdrawal_once ON earner_minutes_ledger (withdrawal_id, call_type, reason) WHERE reason IN ('withdrawal', 'restore');
CREATE INDEX idx_eml_user ON earner_minutes_ledger (user_uuid, created_at DESC);

CREATE TABLE emergency_contacts (
  id SERIAL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  email VARCHAR(255),
  relationship VARCHAR(100),
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_emergency_contacts_user ON emergency_contacts (user_uuid);

CREATE TABLE free_connect_usage (
  usage_date DATE DEFAULT CURRENT_DATE NOT NULL,
  minutes_used SMALLINT DEFAULT 0 NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT free_connect_usage_pkey PRIMARY KEY (earner_uuid, usage_date)
);

CREATE TABLE friend_requests (
  id SERIAL PRIMARY KEY,
  status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'blocked')),
  message TEXT,
  created_at TIMESTAMP DEFAULT now(),
  updated_at TIMESTAMP DEFAULT now(),
  sender_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  receiver_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT friend_requests_sender_uuid_receiver_uuid_key UNIQUE (sender_uuid, receiver_uuid)
);

CREATE INDEX idx_friend_requests_receiver ON friend_requests (receiver_uuid, status);
CREATE INDEX idx_friend_requests_sender ON friend_requests (sender_uuid, status);
-- GET /calls/history looks up the latest request per pair (correlated subquery per row).
CREATE INDEX idx_friend_requests_pair_latest ON friend_requests (sender_uuid, receiver_uuid, created_at DESC);

CREATE TABLE gender_investigations (
  id SERIAL PRIMARY KEY,
  votes_collected SMALLINT DEFAULT 0 NOT NULL,
  votes_male SMALLINT DEFAULT 0 NOT NULL,
  resolved BOOLEAN DEFAULT false NOT NULL,
  resolved_at TIMESTAMPTZ,
  outcome TEXT CHECK (outcome IN ('cleared', 'suspended')),
  review_required BOOLEAN DEFAULT false NOT NULL,
  call_id TEXT,
  triggered_by_uuid UUID NOT NULL REFERENCES users(uuid),
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT gender_investigations_earner_uuid_resolved_key UNIQUE (earner_uuid, resolved)
);

CREATE INDEX idx_gender_inv_earner ON gender_investigations (earner_uuid) WHERE resolved = false;

CREATE TABLE gender_investigation_votes (
  id SERIAL PRIMARY KEY,
  investigation_id INTEGER NOT NULL REFERENCES gender_investigations(id) ON DELETE CASCADE,
  call_id TEXT NOT NULL,
  vote TEXT NOT NULL CHECK (vote IN ('female', 'male')),
  call_duration_s INTEGER,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  voter_uuid UUID NOT NULL REFERENCES users(uuid),
  CONSTRAINT gender_investigation_votes_investigation_id_voter_uuid_key UNIQUE (investigation_id, voter_uuid)
);

CREATE TABLE verification_events (
  id BIGSERIAL PRIMARY KEY,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  kind VARCHAR(30) NOT NULL,
  method VARCHAR(40) NOT NULL,
  result VARCHAR(20) NOT NULL,
  actor VARCHAR(100),
  details JSONB,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE INDEX idx_verification_events_user ON verification_events (user_uuid, created_at DESC);

CREATE TABLE gift_events (
  id BIGSERIAL PRIMARY KEY,
  gift_type VARCHAR(20) NOT NULL,
  coins_spent INTEGER NOT NULL,
  earning_paise_credited INTEGER NOT NULL,
  call_session_id VARCHAR(40),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  sender_uuid UUID NOT NULL REFERENCES users(uuid),
  receiver_uuid UUID REFERENCES users(uuid)
);

CREATE INDEX idx_gift_events_receiver ON gift_events (receiver_uuid, created_at DESC);
CREATE INDEX idx_gift_events_sender ON gift_events (sender_uuid, created_at DESC);

CREATE TABLE match_events (
  id SERIAL PRIMARY KEY,
  call_id VARCHAR(24),
  surface VARCHAR(20) NOT NULL,
  language VARCHAR(50),
  outcome VARCHAR(20) NOT NULL,
  wait_seconds INTEGER,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  compatibility_score NUMERIC(5,2),
  score_breakdown JSONB,
  candidate_slate JSONB,
  earner_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  payer_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL
);

CREATE INDEX idx_match_events_created ON match_events (created_at DESC);
CREATE INDEX idx_match_events_earner ON match_events (earner_uuid, created_at DESC);
CREATE INDEX idx_match_events_payer ON match_events (payer_uuid, created_at DESC);

-- Matchmaking v2 decision log. Written BEFORE the ring is emitted so crashes/abandoned decisions still
-- have a row. One row per ring attempt (call_id) or per free-chat pairing (call_id NULL).
CREATE TABLE match_decision (
  id BIGSERIAL PRIMARY KEY,
  call_id VARCHAR(24),
  conversation_id INTEGER,
  surface VARCHAR(12) NOT NULL,
  language VARCHAR(50),
  payer_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  policy_version VARCHAR(12) NOT NULL,
  temperature NUMERIC(6,3),
  supply_count INTEGER,
  waiting_payers INTEGER,
  ring_size INTEGER,
  candidate_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX uq_match_decision_call ON match_decision (call_id) WHERE call_id IS NOT NULL;
CREATE INDEX idx_match_decision_created ON match_decision (created_at DESC);
CREATE INDEX idx_match_decision_policy ON match_decision (policy_version, surface, created_at DESC);

-- Every candidate considered for a decision, with each score term stored separately so weights can be
-- refit later without reconstructing historical state. Propensity = P(this candidate ranked first).
CREATE TABLE match_candidate (
  id BIGSERIAL PRIMARY KEY,
  decision_id BIGINT NOT NULL REFERENCES match_decision(id) ON DELETE CASCADE,
  earner_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  score NUMERIC(10,4),
  noise NUMERIC(10,4),
  rank_score NUMERIC(10,4),
  pre_noise_rank INTEGER,
  final_rank INTEGER,
  propensity NUMERIC(8,6),
  ring BOOLEAN NOT NULL DEFAULT false,
  breakdown JSONB,
  margin_paise_per_min INTEGER
);

CREATE INDEX idx_match_candidate_decision ON match_candidate (decision_id);
CREATE INDEX idx_match_candidate_earner ON match_candidate (earner_uuid);

-- What happened after a ring decision. One row per call_id, updated as events land.
CREATE TABLE match_outcome (
  call_id VARCHAR(24) PRIMARY KEY,
  final_outcome VARCHAR(34) NOT NULL,
  winner_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  decline_count INTEGER NOT NULL DEFAULT 0,
  lost_race_count INTEGER NOT NULL DEFAULT 0,
  connected BOOLEAN NOT NULL DEFAULT false,
  duration_seconds INTEGER,
  ended_by VARCHAR(10),
  matched_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- Per-earner decayed signals feeding P_accept, the Q baseline, the free-chat prior and graduation.
-- Decay is applied in SQL at write and read time (value * 0.5^(age / half-life)), so no cron is needed.
CREATE TABLE earner_match_stats (
  earner_uuid UUID PRIMARY KEY REFERENCES users(uuid) ON DELETE CASCADE,
  acc_a DOUBLE PRECISION NOT NULL DEFAULT 0,
  acc_d DOUBLE PRECISION NOT NULL DEFAULT 0,
  acc_t TIMESTAMPTZ DEFAULT now() NOT NULL,
  dur_audio_w DOUBLE PRECISION NOT NULL DEFAULT 0,
  dur_audio_sum DOUBLE PRECISION NOT NULL DEFAULT 0,
  dur_video_w DOUBLE PRECISION NOT NULL DEFAULT 0,
  dur_video_sum DOUBLE PRECISION NOT NULL DEFAULT 0,
  dur_t TIMESTAMPTZ DEFAULT now() NOT NULL,
  chat_a DOUBLE PRECISION NOT NULL DEFAULT 0,
  chat_b DOUBLE PRECISION NOT NULL DEFAULT 0,
  chat_turns DOUBLE PRECISION NOT NULL DEFAULT 0,
  chat_threads DOUBLE PRECISION NOT NULL DEFAULT 0,
  chat_t TIMESTAMPTZ DEFAULT now() NOT NULL,
  chat_good_threads INTEGER NOT NULL DEFAULT 0,
  audio_qualifying_calls INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- Free stranger chat pairings. Durable on purpose: inbox conversations are wiped when a user goes
-- offline, but reciprocity signals (the cold start prior) and anti-rematch must survive that.
-- conversation_id has no FK for the same reason.
CREATE TABLE random_chat_threads (
  id BIGSERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL,
  payer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payer_msgs INTEGER NOT NULL DEFAULT 0,
  earner_msgs INTEGER NOT NULL DEFAULT 0,
  reciprocated_turns INTEGER NOT NULL DEFAULT 0,
  last_sender VARCHAR(6),
  first_payer_msg_at TIMESTAMPTZ,
  earner_first_reply_secs INTEGER,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  last_message_at TIMESTAMPTZ
);

CREATE INDEX idx_random_chat_conv ON random_chat_threads (conversation_id, created_at DESC);
CREATE INDEX idx_random_chat_pair ON random_chat_threads (payer_uuid, earner_uuid, created_at DESC);
CREATE INDEX idx_random_chat_earner ON random_chat_threads (earner_uuid, created_at DESC);

CREATE TABLE matches (
  id SERIAL PRIMARY KEY,
  matched_at TIMESTAMP DEFAULT now(),
  is_active BOOLEAN DEFAULT true,
  user1_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  user2_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT matches_check CHECK (user1_uuid <> user2_uuid),
  CONSTRAINT matches_user1_uuid_user2_uuid_key UNIQUE (user1_uuid, user2_uuid)
);

CREATE INDEX idx_matches_active ON matches (is_active);
CREATE INDEX idx_matches_user1 ON matches (user1_uuid) WHERE is_active = true;
CREATE INDEX idx_matches_user2 ON matches (user2_uuid) WHERE is_active = true;

CREATE TABLE messages (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_text TEXT NOT NULL,
  message_type VARCHAR(50) DEFAULT 'text',
  is_read BOOLEAN DEFAULT false,
  read_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT now(),
  sender_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  receiver_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  ciphertext TEXT,
  nonce TEXT,
  is_encrypted BOOLEAN DEFAULT false,
  is_vip BOOLEAN DEFAULT false NOT NULL
);

CREATE INDEX idx_messages_conversation_created ON messages (conversation_id, created_at DESC);
CREATE INDEX idx_messages_created_at ON messages (created_at);
CREATE INDEX idx_messages_receiver_unread ON messages (receiver_uuid, is_read) WHERE is_read = false;
CREATE INDEX idx_messages_receiver_uuid ON messages (receiver_uuid);
CREATE INDEX idx_messages_sender_uuid ON messages (sender_uuid);

CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  type VARCHAR(50) NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN DEFAULT false,
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  from_user_uuid UUID REFERENCES users(uuid) ON DELETE CASCADE,
  content TEXT
);

CREATE INDEX idx_notifications_from_user ON notifications (from_user_uuid) WHERE from_user_uuid IS NOT NULL;
CREATE INDEX idx_notifications_read ON notifications (is_read);
CREATE INDEX idx_notifications_type ON notifications (type);
CREATE INDEX idx_notifications_user_read ON notifications (user_uuid, is_read);
CREATE INDEX idx_notifications_user_uuid_created ON notifications (user_uuid, created_at DESC);

-- Admin-pushed announcements shown in the homepage banner
CREATE TABLE announcements (
  id SERIAL PRIMARY KEY,
  category VARCHAR(32) NOT NULL DEFAULT 'announcement',
  title TEXT NOT NULL,
  body TEXT,
  cta_label TEXT,
  cta_path TEXT,
  target_role VARCHAR(16) NOT NULL DEFAULT 'all' CHECK (target_role IN ('all', 'earner', 'payer')),
  priority INTEGER NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT true,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_announcements_active ON announcements (active, expires_at);

CREATE TABLE payer_call_signals (
  id SERIAL PRIMARY KEY,
  call_id VARCHAR(24) NOT NULL REFERENCES call_sessions(id) ON DELETE CASCADE,
  signal_type VARCHAR(40) NOT NULL,
  signal_value NUMERIC(6,3),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_pcs_call ON payer_call_signals (call_id);
CREATE INDEX idx_pcs_earner_created ON payer_call_signals (earner_uuid, created_at DESC);
CREATE INDEX idx_pcs_payer_created ON payer_call_signals (payer_uuid, created_at DESC);

CREATE TABLE payer_daily_earner_connects (
  connect_date DATE DEFAULT CURRENT_DATE NOT NULL,
  connect_count INTEGER DEFAULT 1 NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT payer_daily_earner_connects_pkey PRIMARY KEY (payer_uuid, earner_uuid, connect_date)
);

CREATE INDEX idx_pdec_payer_date ON payer_daily_earner_connects (payer_uuid, connect_date);

CREATE TABLE payer_earner_calls (
  id BIGSERIAL PRIMARY KEY,
  call_id VARCHAR(24) NOT NULL UNIQUE,
  period_id BIGINT REFERENCES earner_performance_periods(id),
  chargeable_seconds INTEGER DEFAULT 0 NOT NULL,
  is_qualifying BOOLEAN DEFAULT false NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  boost_bonus_minutes NUMERIC(10,2) DEFAULT 0 NOT NULL,
  paid_minutes NUMERIC(10,2) DEFAULT 0 NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_pec_earner_payer ON payer_earner_calls (earner_uuid, payer_uuid, period_id);
CREATE INDEX idx_pec_earner_period ON payer_earner_calls (earner_uuid, period_id);
CREATE INDEX idx_pec_payer_earner ON payer_earner_calls (payer_uuid, earner_uuid, period_id);
CREATE INDEX IF NOT EXISTS idx_pec_earner_created ON payer_earner_calls (earner_uuid, created_at) WHERE is_qualifying = true;

CREATE TABLE payer_earner_chat_quota (
  free_used SMALLINT DEFAULT 0 NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT payer_earner_chat_quota_pkey PRIMARY KEY (payer_uuid, earner_uuid)
);

CREATE INDEX idx_pecq_earner ON payer_earner_chat_quota (earner_uuid);

CREATE TABLE payer_preferences (
  min_age SMALLINT,
  max_age SMALLINT,
  preferred_build TEXT[],
  preferred_appearance TEXT[],
  min_height_cm SMALLINT,
  max_height_cm SMALLINT,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  purpose VARCHAR(20),
  mood_preference VARCHAR(30),
  payer_uuid UUID REFERENCES users(uuid) ON DELETE CASCADE PRIMARY KEY
);

CREATE TABLE photo_requests (
  id SERIAL PRIMARY KEY,
  coins_spent INTEGER DEFAULT 15 NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' NOT NULL CHECK (status IN ('pending', 'fulfilled', 'declined', 'expired', 'approved', 'rejected')),
  photo_url VARCHAR(500),
  cloudinary_id VARCHAR(200),
  expires_at TIMESTAMPTZ,
  requested_at TIMESTAMPTZ DEFAULT now(),
  responded_at TIMESTAMPTZ,
  earner_uuid UUID REFERENCES users(uuid),
  payer_uuid UUID REFERENCES users(uuid)
);

CREATE INDEX idx_photo_requests_earner ON photo_requests (earner_uuid, status);
CREATE INDEX idx_photo_requests_payer ON photo_requests (payer_uuid, status);
CREATE INDEX idx_photo_requests_pending ON photo_requests (requested_at) WHERE status = 'pending';

CREATE TABLE photo_unlocks (
  unlocked_at TIMESTAMPTZ DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  coins_spent INTEGER DEFAULT 10 NOT NULL,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT photo_unlocks_pkey PRIMARY KEY (payer_uuid, earner_uuid)
);

CREATE INDEX idx_photo_unlocks_earner ON photo_unlocks (earner_uuid);

CREATE TABLE premium_chat_threads (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  last_message_at TIMESTAMPTZ,
  is_random_connect BOOLEAN DEFAULT false NOT NULL,
  expires_at TIMESTAMPTZ,
  bundle_messages_used SMALLINT DEFAULT 0 NOT NULL,
  payer_last_read_at TIMESTAMPTZ,
  earner_last_read_at TIMESTAMPTZ,
  payer_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  earner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payer_deleted_at TIMESTAMPTZ,
  earner_deleted_at TIMESTAMPTZ,
  payer_cleared_at TIMESTAMPTZ,
  earner_cleared_at TIMESTAMPTZ,
  payer_muted_at TIMESTAMPTZ,
  earner_muted_at TIMESTAMPTZ,
  CONSTRAINT premium_chat_threads_payer_uuid_earner_uuid_key UNIQUE (payer_uuid, earner_uuid)
);

CREATE INDEX idx_pct_both_deleted ON premium_chat_threads (id) WHERE payer_deleted_at IS NOT NULL AND earner_deleted_at IS NOT NULL;
CREATE INDEX idx_pct_earner ON premium_chat_threads (earner_uuid, last_message_at DESC);
CREATE INDEX idx_pct_expires_at ON premium_chat_threads (expires_at);
CREATE INDEX idx_pct_payer ON premium_chat_threads (payer_uuid, last_message_at DESC);
CREATE INDEX idx_pct_payer_random ON premium_chat_threads (payer_uuid, last_message_at DESC) WHERE is_random_connect = true;

CREATE TABLE premium_chat_messages (
  id BIGSERIAL PRIMARY KEY,
  thread_id BIGINT NOT NULL REFERENCES premium_chat_threads(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  coins_charged INTEGER DEFAULT 0 NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  client_message_id UUID,
  premium_earner_tier_snapshot VARCHAR(16),
  premium_earner_credit_micropaise BIGINT DEFAULT 0 NOT NULL,
  premium_pricing_applied_at TIMESTAMPTZ,
  flagged BOOLEAN DEFAULT false NOT NULL,
  flagged_reason TEXT,
  deleted_at TIMESTAMPTZ,
  sender_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  retain_until TIMESTAMPTZ,
  edited_at TIMESTAMPTZ,
  ciphertext TEXT,
  nonce TEXT,
  is_encrypted BOOLEAN DEFAULT false
);

CREATE INDEX idx_pcm_deleted ON premium_chat_messages (deleted_at) WHERE deleted_at IS NOT NULL;
CREATE UNIQUE INDEX idx_pcm_idempotency ON premium_chat_messages (thread_id, sender_uuid, client_message_id) WHERE client_message_id IS NOT NULL;
CREATE INDEX idx_pcm_sender_clientmsg ON premium_chat_messages (sender_uuid, client_message_id) WHERE client_message_id IS NOT NULL;
CREATE INDEX idx_pcm_retain_cleanup ON premium_chat_messages (created_at) WHERE retain_until IS NOT NULL;
CREATE INDEX idx_pcm_sender ON premium_chat_messages (sender_uuid);
CREATE INDEX idx_pcm_thread_created ON premium_chat_messages (thread_id, created_at DESC);

CREATE TABLE premium_message_earnings (
  id BIGSERIAL PRIMARY KEY,
  message_id BIGINT NOT NULL REFERENCES premium_chat_messages(id) UNIQUE,
  thread_id BIGINT NOT NULL REFERENCES premium_chat_threads(id),
  earner_tier_snapshot VARCHAR(16) NOT NULL,
  gross_coin_cost INTEGER DEFAULT 1 NOT NULL,
  gross_value_micropaise BIGINT DEFAULT 500 NOT NULL,
  earner_share_bps INTEGER NOT NULL,
  earner_credit_micropaise BIGINT NOT NULL,
  platform_commission_micropaise BIGINT NOT NULL,
  platform_taxable_base_micropaise BIGINT NOT NULL,
  platform_gst_micropaise BIGINT NOT NULL,
  withdrawal_status VARCHAR(16) DEFAULT 'available' NOT NULL CHECK (withdrawal_status IN ('available', 'reserved', 'withdrawn', 'reversed')),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  withdrawn_at TIMESTAMPTZ,
  earner_uuid UUID NOT NULL REFERENCES users(uuid),
  payer_uuid UUID NOT NULL REFERENCES users(uuid)
);

CREATE INDEX idx_pme_earner_available ON premium_message_earnings (earner_uuid, withdrawal_status) WHERE withdrawal_status = 'available';
CREATE INDEX idx_pme_earner_created ON premium_message_earnings (earner_uuid, created_at DESC);
CREATE INDEX idx_pme_payer_created ON premium_message_earnings (payer_uuid, created_at DESC);
CREATE INDEX idx_pme_thread ON premium_message_earnings (thread_id);

CREATE TABLE profile_views (
  id SERIAL PRIMARY KEY,
  viewed_at TIMESTAMP DEFAULT now() NOT NULL,
  viewer_uuid UUID REFERENCES users(uuid) ON DELETE CASCADE,
  viewed_uuid UUID REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_profile_views_unique_daily_uuid ON profile_views (viewer_uuid, viewed_uuid, date(viewed_at));
CREATE INDEX idx_profile_views_viewed_uuid ON profile_views (viewed_uuid, viewed_at DESC);
CREATE INDEX idx_profile_views_viewer_uuid ON profile_views (viewer_uuid, viewed_at DESC);

CREATE TABLE push_delivery_log (
  id BIGSERIAL PRIMARY KEY,
  type VARCHAR(64) NOT NULL,
  token TEXT NOT NULL,
  sent_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  opened_at TIMESTAMPTZ,
  failed BOOLEAN DEFAULT false NOT NULL,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_push_delivery_log_user_type ON push_delivery_log (user_uuid, type, sent_at DESC);

CREATE TABLE razorpay_transactions (
  id SERIAL PRIMARY KEY,
  razorpay_order_id VARCHAR(60) NOT NULL UNIQUE,
  razorpay_payment_id VARCHAR(60),
  pack_id VARCHAR(40),
  pack_label VARCHAR(120),
  amount_inr NUMERIC(10,2) NOT NULL,
  coins_credited INTEGER DEFAULT 0 NOT NULL,
  status VARCHAR(20) DEFAULT 'created' NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  completed_at TIMESTAMPTZ,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_rzp_txn_user ON razorpay_transactions (user_uuid, created_at DESC);
-- Refund / dispute reversal looks up the payment id.
CREATE INDEX IF NOT EXISTS idx_rzp_txn_payment ON razorpay_transactions (razorpay_payment_id) WHERE razorpay_payment_id IS NOT NULL;

-- Paddle coin-pack orders: created server-side before checkout opens so the webhook
-- and /verify can both validate that the transaction belongs to the right user/pack.
CREATE TABLE paddle_transactions (
  id SERIAL PRIMARY KEY,
  internal_id VARCHAR(64) NOT NULL UNIQUE,
  paddle_txn_id VARCHAR(64),
  pack_id VARCHAR(40) NOT NULL,
  pack_label VARCHAR(120),
  amount_inr NUMERIC(10,2) NOT NULL,
  coins_credited INTEGER DEFAULT 0 NOT NULL,
  status VARCHAR(20) DEFAULT 'created' NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  completed_at TIMESTAMPTZ,
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_paddle_txn_user ON paddle_transactions (user_uuid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_paddle_txn_internal ON paddle_transactions (internal_id);

CREATE TABLE referral_codes (
  code VARCHAR(32) PRIMARY KEY,
  uses INTEGER DEFAULT 0,
  created_at TIMESTAMP DEFAULT now(),
  owner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  commission_balance_inr NUMERIC(12,2) DEFAULT 0 NOT NULL,
  is_active BOOLEAN DEFAULT true NOT NULL
);

CREATE UNIQUE INDEX idx_referral_codes_owner ON referral_codes (owner_uuid);

CREATE TABLE safety_checkins (
  id SERIAL PRIMARY KEY,
  location VARCHAR(255) NOT NULL,
  scheduled_time TIMESTAMP NOT NULL,
  contact_id INTEGER REFERENCES emergency_contacts(id) ON DELETE SET NULL,
  status VARCHAR(50) DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'escalated')),
  created_at TIMESTAMP DEFAULT now(),
  updated_at TIMESTAMP DEFAULT now(),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE TABLE safety_reports (
  id SERIAL PRIMARY KEY,
  reason VARCHAR(255) NOT NULL,
  description TEXT,
  category VARCHAR(100) NOT NULL,
  incident_date TIMESTAMP,
  status VARCHAR(50) DEFAULT 'pending',
  created_at TIMESTAMP DEFAULT now(),
  reporter_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  reported_user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_safety_reports_reported ON safety_reports (reported_user_uuid, created_at DESC);
CREATE INDEX idx_safety_reports_reported_uuid ON safety_reports (reported_user_uuid, status);
-- One open report per reporter -> target (re-reporting is allowed once a report is 'dismissed')
CREATE UNIQUE INDEX idx_safety_reports_open_pair ON safety_reports (reporter_uuid, reported_user_uuid) WHERE status <> 'dismissed';

CREATE TABLE site_visits (
  id SERIAL PRIMARY KEY,
  visitor_type VARCHAR(50) NOT NULL,
  session_id TEXT NOT NULL,
  ip_address VARCHAR(45),
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL
);

CREATE INDEX idx_site_visits_created_at ON site_visits (created_at);
CREATE INDEX idx_site_visits_user_uuid ON site_visits (user_uuid);

CREATE TABLE swipes (
  id SERIAL PRIMARY KEY,
  swipe_type VARCHAR(20) NOT NULL,
  created_at TIMESTAMP DEFAULT now(),
  swiper_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  swiped_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT swipes_swiper_uuid_swiped_uuid_key UNIQUE (swiper_uuid, swiped_uuid)
);

CREATE INDEX idx_swipes_swiped ON swipes (swiped_uuid);
CREATE INDEX idx_swipes_type ON swipes (swipe_type);

CREATE TABLE user_flags (
  id SERIAL PRIMARY KEY,
  reason VARCHAR(255) NOT NULL,
  description TEXT,
  created_at TIMESTAMP DEFAULT now(),
  flagger_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  flagged_user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT user_flags_flagger_uuid_flagged_user_uuid_key UNIQUE (flagger_uuid, flagged_user_uuid)
);

CREATE TABLE user_follows (
  created_at TIMESTAMPTZ DEFAULT now(),
  follower_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  following_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT user_follows_pkey PRIMARY KEY (follower_uuid, following_uuid)
);

CREATE INDEX idx_user_follows_follower_created ON user_follows (follower_uuid, created_at DESC);
CREATE INDEX idx_user_follows_following_created ON user_follows (following_uuid, created_at DESC);

CREATE TABLE user_likes (
  id SERIAL PRIMARY KEY,
  created_at TIMESTAMP DEFAULT now(),
  liker_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  liked_user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  CONSTRAINT user_likes_liker_uuid_liked_user_uuid_key UNIQUE (liker_uuid, liked_user_uuid)
);

CREATE INDEX idx_user_likes_liked ON user_likes (liked_user_uuid);

CREATE TABLE user_photos (
  id SERIAL PRIMARY KEY,
  photo_url VARCHAR(500) NOT NULL,
  cloudinary_id VARCHAR(200),
  sort_order SMALLINT DEFAULT 0,
  is_primary BOOLEAN DEFAULT false,
  is_private BOOLEAN DEFAULT false NOT NULL,
  moderation_status VARCHAR(16) DEFAULT 'approved' NOT NULL CHECK (moderation_status IN ('approved', 'pending', 'rejected')),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE
);

CREATE INDEX idx_user_photos_user ON user_photos (user_uuid, sort_order);

-- Reports on gallery photos plus the moderation decision, kept after the photo itself is removed.
CREATE TABLE photo_reports (
  id SERIAL PRIMARY KEY,
  photo_id INTEGER NOT NULL,
  owner_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  reporter_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  storage_id VARCHAR(200),
  reason VARCHAR(64) NOT NULL,
  status VARCHAR(12) DEFAULT 'open' NOT NULL CHECK (status IN ('open', 'dismissed', 'removed')),
  resolved_by VARCHAR(100),
  resolved_at TIMESTAMPTZ,
  owner_notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  CONSTRAINT uq_photo_reports_reporter UNIQUE (photo_id, reporter_uuid)
);

CREATE INDEX idx_photo_reports_open ON photo_reports (photo_id) WHERE status = 'open';

CREATE TABLE wallet_ledger (
  id SERIAL NOT NULL,
  change INTEGER NOT NULL,
  reason VARCHAR(80) NOT NULL,
  balance_after INTEGER NOT NULL,
  call_id VARCHAR(40),
  created_at TIMESTAMPTZ DEFAULT now(),
  reference_id VARCHAR(80),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  from_user_uuid UUID REFERENCES users(uuid) ON DELETE SET NULL,
  CONSTRAINT wallet_ledger_pkey PRIMARY KEY (id)
);

CREATE INDEX idx_wallet_ledger_from_user ON wallet_ledger (from_user_uuid) WHERE from_user_uuid IS NOT NULL;
CREATE INDEX idx_wallet_ledger_user_uuid ON wallet_ledger (user_uuid, created_at DESC);

CREATE TABLE withdrawal_requests (
  id SERIAL PRIMARY KEY,
  amount_paise INTEGER NOT NULL,
  amount_inr NUMERIC(10,2) NOT NULL,
  status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'paid', 'failed', 'rejected', 'cancelled')),
  upi_id TEXT,
  bank_account TEXT,
  upi_hash VARCHAR(64),
  bank_hash VARCHAR(64),
  ifsc_code VARCHAR(20),
  processed_at TIMESTAMPTZ,
  admin_note TEXT,
  created_at TIMESTAMP DEFAULT now(),
  user_uuid UUID NOT NULL REFERENCES users(uuid) ON DELETE CASCADE,
  payout_type VARCHAR(10) DEFAULT 'weekly' CHECK (payout_type IN ('daily', 'weekly')),
  fee_paise INTEGER DEFAULT 0,
  net_amount_inr NUMERIC(10,2),
  paid_at TIMESTAMPTZ,
  rejected_at TIMESTAMPTZ,
  razorpay_payout_id VARCHAR(50),
  razorpay_fund_account_id VARCHAR(50),
  account_holder_name VARCHAR(100),
  failed_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  tds_deducted_paise INTEGER DEFAULT 0 NOT NULL,
  hold_until TIMESTAMPTZ,
  flagged_for_review BOOLEAN DEFAULT false NOT NULL,
  flagged_reason VARCHAR(200),
  utr_reference VARCHAR(50),
  utr_filed_at TIMESTAMPTZ,
  flag_reviewed_by VARCHAR(100),
  flag_reviewed_at TIMESTAMPTZ,
  flag_review_note TEXT,
  -- Rate/minutes lock-in snapshot, captured at request time under the unpaid-minutes payout model.
  rate_snapshot JSONB,
  minutes_snapshot JSONB,
  tier_key_locked TEXT
);

CREATE INDEX idx_withdrawal_bank_account ON withdrawal_requests (bank_account) WHERE bank_account IS NOT NULL;
CREATE UNIQUE INDEX idx_one_active_withdrawal ON withdrawal_requests (user_uuid) WHERE status IN ('pending', 'processing');
CREATE INDEX idx_withdrawal_flagged ON withdrawal_requests (user_uuid, created_at) WHERE flagged_for_review = true;
CREATE INDEX idx_withdrawal_payout_type ON withdrawal_requests (payout_type, status);
CREATE INDEX idx_withdrawal_pending_daily ON withdrawal_requests (created_at) WHERE status = 'pending' AND payout_type = 'daily';
CREATE INDEX idx_withdrawal_processing ON withdrawal_requests (payout_type, status);
CREATE UNIQUE INDEX idx_withdrawal_razorpay_payout_id ON withdrawal_requests (razorpay_payout_id) WHERE razorpay_payout_id IS NOT NULL;
CREATE INDEX idx_withdrawal_utr_filed ON withdrawal_requests (created_at) WHERE flagged_for_review = true AND utr_reference IS NULL;
CREATE INDEX idx_withdrawal_upi_lower ON withdrawal_requests (LOWER(upi_id)) WHERE upi_id IS NOT NULL;
CREATE INDEX idx_withdrawal_upi_hash ON withdrawal_requests (upi_hash) WHERE upi_hash IS NOT NULL;
CREATE INDEX idx_withdrawal_bank_hash ON withdrawal_requests (bank_hash) WHERE bank_hash IS NOT NULL;
CREATE INDEX idx_withdrawal_user ON withdrawal_requests (user_uuid, created_at DESC);

-- Payout cases a human must reconcile (money and DB state may disagree). Resolving never moves money.
CREATE TABLE payout_reconciliation (
  id SERIAL PRIMARY KEY,
  withdrawal_id INTEGER NOT NULL REFERENCES withdrawal_requests(id) ON DELETE CASCADE,
  reason VARCHAR(40) NOT NULL CHECK (reason IN ('paid_after_failed', 'amount_mismatch', 'manual_fail_without_gateway')),
  state VARCHAR(10) DEFAULT 'open' NOT NULL CHECK (state IN ('open', 'resolved')),
  details JSONB,
  notes TEXT,
  resolved_by VARCHAR(100),
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  resolved_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX uq_payout_recon_open ON payout_reconciliation (withdrawal_id, reason) WHERE state = 'open';
CREATE INDEX idx_payout_recon_state ON payout_reconciliation (state, created_at DESC);

-- Performance indexes for frequently-filtered FK columns
CREATE INDEX IF NOT EXISTS idx_users_city_id ON users (city_id);
CREATE INDEX IF NOT EXISTS idx_users_zone_id ON users (zone_id);
CREATE INDEX IF NOT EXISTS idx_confession_reports_reporter ON confession_reports (reporter_uuid);
CREATE INDEX IF NOT EXISTS idx_confession_reports_confession ON confession_reports (confession_id);
CREATE INDEX IF NOT EXISTS idx_user_flags_flagged ON user_flags (flagged_user_uuid);
CREATE INDEX IF NOT EXISTS idx_safety_checkins_user ON safety_checkins (user_uuid);

-- Foreign keys that close a dependency cycle
ALTER TABLE users ADD CONSTRAINT users_referred_by_code_fkey FOREIGN KEY (referred_by_code) REFERENCES referral_codes(code);

-- Functions

CREATE OR REPLACE FUNCTION cleanup_old_guests()
RETURNS void
LANGUAGE plpgsql
AS $function$
BEGIN
  DELETE FROM users
  WHERE is_guest = TRUE
    AND created_at < NOW() - INTERVAL '24 hours';
END;
$function$;

COMMENT ON FUNCTION cleanup_old_guests() IS 'Deletes guest users older than 24 hours';

CREATE OR REPLACE FUNCTION ensure_conversation_order()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
DECLARE
  tmp UUID;
BEGIN
  IF NEW.user1_uuid > NEW.user2_uuid THEN
    tmp := NEW.user1_uuid;
    NEW.user1_uuid := NEW.user2_uuid;
    NEW.user2_uuid := tmp;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION update_conversation_timestamp()
RETURNS trigger
LANGUAGE plpgsql
AS $function$
BEGIN
  UPDATE conversations
  SET last_message_at = NEW.created_at
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$function$;

-- Triggers

CREATE TRIGGER conversation_order_trigger BEFORE INSERT ON conversations FOR EACH ROW EXECUTE FUNCTION ensure_conversation_order();
CREATE TRIGGER update_last_message_trigger AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION update_conversation_timestamp();

-- Reference data

INSERT INTO cities (id, name, state) VALUES
  (1, 'Mumbai', 'Maharashtra'),
  (2, 'Delhi', 'Delhi'),
  (3, 'Bangalore', 'Karnataka'),
  (4, 'Hyderabad', 'Telangana'),
  (5, 'Chennai', 'Tamil Nadu'),
  (6, 'Kolkata', 'West Bengal'),
  (7, 'Pune', 'Maharashtra'),
  (8, 'Ahmedabad', 'Gujarat'),
  (9, 'Jaipur', 'Rajasthan'),
  (10, 'Lucknow', 'Uttar Pradesh'),
  (11, 'Surat', 'Gujarat'),
  (12, 'Kochi', 'Kerala'),
  (13, 'Chandigarh', 'Punjab'),
  (14, 'Bhopal', 'Madhya Pradesh'),
  (15, 'Patna', 'Bihar'),
  (16, 'Coimbatore', 'Tamil Nadu'),
  (17, 'Visakhapatnam', 'Andhra Pradesh'),
  (18, 'Indore', 'Madhya Pradesh'),
  (19, 'Nagpur', 'Maharashtra'),
  (20, 'Vadodara', 'Gujarat');

SELECT setval(pg_get_serial_sequence('cities', 'id'), (SELECT max(id) FROM cities));

INSERT INTO zones (id, city, name) VALUES
  (1, 'Hyderabad', 'Hitech City'),
  (2, 'Hyderabad', 'Gachibowli'),
  (3, 'Hyderabad', 'Kukatpally'),
  (4, 'Hyderabad', 'Ameerpet'),
  (5, 'Hyderabad', 'Begumpet'),
  (6, 'Hyderabad', 'Banjara Hills'),
  (7, 'Hyderabad', 'Mehdipatnam'),
  (8, 'Hyderabad', 'MG35'),
  (9, 'Hyderabad', 'Dilsukhnagar'),
  (10, 'Hyderabad', 'LB Nagar'),
  (11, 'Hyderabad', 'Uppal'),
  (12, 'Hyderabad', 'Kompally'),
  (13, 'Bengaluru', 'Koramangala'),
  (14, 'Bengaluru', 'Indiranagar'),
  (15, 'Bengaluru', 'Whitefield'),
  (16, 'Bengaluru', 'Electronic City'),
  (17, 'Bengaluru', 'Hebbal'),
  (18, 'Bengaluru', 'Jayanagar'),
  (19, 'Bengaluru', 'Rajajinagar'),
  (20, 'Bengaluru', 'Marathahalli'),
  (21, 'Bengaluru', 'HSR Layout'),
  (22, 'Bengaluru', 'Yelahanka'),
  (23, 'Bangalore', 'Koramangala'),
  (24, 'Bangalore', 'Indiranagar'),
  (25, 'Bangalore', 'Whitefield'),
  (26, 'Bangalore', 'Electronic City'),
  (27, 'Bangalore', 'Hebbal'),
  (28, 'Bangalore', 'Jayanagar'),
  (29, 'Bangalore', 'Rajajinagar'),
  (30, 'Bangalore', 'Marathahalli'),
  (31, 'Bangalore', 'HSR Layout'),
  (32, 'Bangalore', 'Yelahanka'),
  (33, 'Mumbai', 'Andheri'),
  (34, 'Mumbai', 'Bandra'),
  (35, 'Mumbai', 'Borivali'),
  (36, 'Mumbai', 'Powai'),
  (37, 'Mumbai', 'Lower Parel'),
  (38, 'Mumbai', 'Thane'),
  (39, 'Mumbai', 'Navi Mumbai'),
  (40, 'Mumbai', 'Dadar'),
  (41, 'Mumbai', 'Colaba'),
  (42, 'Mumbai', 'Malad'),
  (43, 'Delhi', 'Connaught Place'),
  (44, 'Delhi', 'South Delhi'),
  (45, 'Delhi', 'West Delhi'),
  (46, 'Delhi', 'North Delhi'),
  (47, 'Delhi', 'East Delhi'),
  (48, 'Delhi', 'Dwarka'),
  (49, 'Noida', 'Sector 18'),
  (50, 'Noida', 'Sector 62'),
  (51, 'Noida', 'Greater Noida'),
  (52, 'Noida', 'Indirapuram'),
  (53, 'Gurugram', 'Cyber City'),
  (54, 'Gurugram', 'MG Road'),
  (55, 'Gurugram', 'Golf Course Road'),
  (56, 'Gurugram', 'Sohna Road'),
  (57, 'Gurgaon', 'Cyber City'),
  (58, 'Gurgaon', 'MG Road'),
  (59, 'Gurgaon', 'Golf Course Road'),
  (60, 'Gurgaon', 'Sohna Road'),
  (61, 'Chennai', 'T Nagar'),
  (62, 'Chennai', 'Anna Nagar'),
  (63, 'Chennai', 'OMR'),
  (64, 'Chennai', 'Adyar'),
  (65, 'Chennai', 'Velachery'),
  (66, 'Chennai', 'Porur'),
  (67, 'Pune', 'Koregaon Park'),
  (68, 'Pune', 'Hinjewadi'),
  (69, 'Pune', 'Kothrud'),
  (70, 'Pune', 'Viman Nagar'),
  (71, 'Pune', 'Hadapsar'),
  (72, 'Pune', 'Baner'),
  (73, 'Kolkata', 'Park Street'),
  (74, 'Kolkata', 'Salt Lake'),
  (75, 'Kolkata', 'New Town'),
  (76, 'Kolkata', 'South Kolkata'),
  (77, 'Ahmedabad', 'SG Highway'),
  (78, 'Ahmedabad', 'Navrangpura'),
  (79, 'Ahmedabad', 'Satellite'),
  (80, 'Ahmedabad', 'Maninagar');

SELECT setval(pg_get_serial_sequence('zones', 'id'), (SELECT max(id) FROM zones));

INSERT INTO localities (id, zone_id, city, name) VALUES
  (1, 1, 'Hyderabad', 'Madhapur'),
  (2, 1, 'Hyderabad', 'Kondapur'),
  (3, 1, 'Hyderabad', 'Raidurgan'),
  (4, 1, 'Hyderabad', 'Hitech City'),
  (5, 2, 'Hyderabad', 'Gachibowli'),
  (6, 2, 'Hyderabad', 'Financial District'),
  (7, 2, 'Hyderabad', 'Nanakramguda'),
  (8, 2, 'Hyderabad', 'Shaikpet'),
  (9, 3, 'Hyderabad', 'Kukatpally'),
  (10, 3, 'Hyderabad', 'KPHB'),
  (11, 3, 'Hyderabad', 'Miyapur'),
  (12, 3, 'Hyderabad', 'Bachupally'),
  (13, 4, 'Hyderabad', 'Ameerpet'),
  (14, 4, 'Hyderabad', 'SR Nagar'),
  (15, 4, 'Hyderabad', 'Punjagutta'),
  (16, 4, 'Hyderabad', 'Somajiguda'),
  (17, 5, 'Hyderabad', 'Begumpet'),
  (18, 5, 'Hyderabad', 'Secunderabad'),
  (19, 5, 'Hyderabad', 'Trimulgherry'),
  (20, 5, 'Hyderabad', 'Marredpally'),
  (21, 6, 'Hyderabad', 'Banjara Hills'),
  (22, 6, 'Hyderabad', 'Jubilee Hills'),
  (23, 6, 'Hyderabad', 'Panjagutta'),
  (24, 7, 'Hyderabad', 'Mehdipatnam'),
  (25, 7, 'Hyderabad', 'Tolichowki'),
  (26, 7, 'Hyderabad', 'Attapur'),
  (27, 7, 'Hyderabad', 'Rethibowli'),
  (28, 8, 'Hyderabad', 'MG35'),
  (29, 8, 'Hyderabad', 'Abids'),
  (30, 8, 'Hyderabad', 'Nampally'),
  (31, 8, 'Hyderabad', 'Charminar'),
  (32, 8, 'Hyderabad', 'Old City'),
  (33, 9, 'Hyderabad', 'Dilsukhnagar'),
  (34, 9, 'Hyderabad', 'Kothapet'),
  (35, 9, 'Hyderabad', 'Malakpur'),
  (36, 9, 'Hyderabad', 'Moosarambagh'),
  (37, 10, 'Hyderabad', 'LB Nagar'),
  (38, 10, 'Hyderabad', 'Vanasthalipuram'),
  (39, 10, 'Hyderabad', 'Saroornagar'),
  (40, 10, 'Hyderabad', 'Hayathnagar'),
  (41, 11, 'Hyderabad', 'Uppal'),
  (42, 11, 'Hyderabad', 'Habsiguda'),
  (43, 11, 'Hyderabad', 'Nacharam'),
  (44, 11, 'Hyderabad', 'Ramanthapur'),
  (45, 12, 'Hyderabad', 'Kompally'),
  (46, 12, 'Hyderabad', 'Alwal'),
  (47, 12, 'Hyderabad', 'Bowenpally'),
  (48, 12, 'Hyderabad', 'Medchal'),
  (49, 13, 'Bengaluru', 'Koramangala'),
  (50, 13, 'Bengaluru', 'BTM Layout'),
  (51, 13, 'Bengaluru', 'Ejipura'),
  (52, 14, 'Bengaluru', 'Indiranagar'),
  (53, 14, 'Bengaluru', 'Domlur'),
  (54, 14, 'Bengaluru', 'Halasuru'),
  (55, 15, 'Bengaluru', 'Whitefield'),
  (56, 15, 'Bengaluru', 'Kadugodi'),
  (57, 15, 'Bengaluru', 'Brookefield'),
  (58, 16, 'Bengaluru', 'Electronic City'),
  (59, 16, 'Bengaluru', 'Begur'),
  (60, 16, 'Bengaluru', 'Hebbagodi'),
  (61, 17, 'Bengaluru', 'Hebbal'),
  (62, 17, 'Bengaluru', 'Thanisandra'),
  (63, 17, 'Bengaluru', 'Sahakara Nagar'),
  (64, 18, 'Bengaluru', 'Jayanagar'),
  (65, 18, 'Bengaluru', 'JP Nagar'),
  (66, 18, 'Bengaluru', 'Banashankari'),
  (67, 19, 'Bengaluru', 'Rajajinagar'),
  (68, 19, 'Bengaluru', 'Malleshwaram'),
  (69, 19, 'Bengaluru', 'Yeshwanthpur'),
  (70, 20, 'Bengaluru', 'Marathahalli'),
  (71, 20, 'Bengaluru', 'Bellandur'),
  (72, 20, 'Bengaluru', 'Sarjapur Road'),
  (73, 21, 'Bengaluru', 'HSR Layout'),
  (74, 21, 'Bengaluru', 'Agara'),
  (75, 21, 'Bengaluru', 'Haralur'),
  (76, 22, 'Bengaluru', 'Yelahanka'),
  (77, 22, 'Bengaluru', 'Kogilu'),
  (78, 22, 'Bengaluru', 'Jakkur'),
  (79, 23, 'Bangalore', 'Koramangala'),
  (80, 23, 'Bangalore', 'BTM Layout'),
  (81, 23, 'Bangalore', 'Ejipura'),
  (82, 24, 'Bangalore', 'Indiranagar'),
  (83, 24, 'Bangalore', 'Domlur'),
  (84, 24, 'Bangalore', 'Halasuru'),
  (85, 25, 'Bangalore', 'Whitefield'),
  (86, 25, 'Bangalore', 'Kadugodi'),
  (87, 25, 'Bangalore', 'Brookefield'),
  (88, 26, 'Bangalore', 'Electronic City'),
  (89, 26, 'Bangalore', 'Begur'),
  (90, 26, 'Bangalore', 'Hebbagodi'),
  (91, 27, 'Bangalore', 'Hebbal'),
  (92, 27, 'Bangalore', 'Thanisandra'),
  (93, 27, 'Bangalore', 'Sahakara Nagar'),
  (94, 28, 'Bangalore', 'Jayanagar'),
  (95, 28, 'Bangalore', 'JP Nagar'),
  (96, 28, 'Bangalore', 'Banashankari'),
  (97, 29, 'Bangalore', 'Rajajinagar'),
  (98, 29, 'Bangalore', 'Malleshwaram'),
  (99, 29, 'Bangalore', 'Yeshwanthpur'),
  (100, 30, 'Bangalore', 'Marathahalli'),
  (101, 30, 'Bangalore', 'Bellandur'),
  (102, 30, 'Bangalore', 'Sarjapur Road'),
  (103, 31, 'Bangalore', 'HSR Layout'),
  (104, 31, 'Bangalore', 'Agara'),
  (105, 31, 'Bangalore', 'Haralur'),
  (106, 32, 'Bangalore', 'Yelahanka'),
  (107, 32, 'Bangalore', 'Kogilu'),
  (108, 32, 'Bangalore', 'Jakkur'),
  (109, 33, 'Mumbai', 'Andheri West'),
  (110, 33, 'Mumbai', 'Andheri East'),
  (111, 33, 'Mumbai', 'Versova'),
  (112, 34, 'Mumbai', 'Bandra West'),
  (113, 34, 'Mumbai', 'Bandra East'),
  (114, 34, 'Mumbai', 'Khar'),
  (115, 35, 'Mumbai', 'Borivali West'),
  (116, 35, 'Mumbai', 'Borivali East'),
  (117, 35, 'Mumbai', 'Kandivali'),
  (118, 36, 'Mumbai', 'Powai'),
  (119, 36, 'Mumbai', 'Chandivali'),
  (120, 36, 'Mumbai', 'Vikhroli'),
  (121, 37, 'Mumbai', 'Lower Parel'),
  (122, 37, 'Mumbai', 'Worli'),
  (123, 37, 'Mumbai', 'Prabhadevi'),
  (124, 38, 'Mumbai', 'Thane West'),
  (125, 38, 'Mumbai', 'Thane East'),
  (126, 38, 'Mumbai', 'Ghodbunder Road'),
  (127, 39, 'Mumbai', 'Vashi'),
  (128, 39, 'Mumbai', 'Kharghar'),
  (129, 39, 'Mumbai', 'Belapur'),
  (130, 39, 'Mumbai', 'Airoli'),
  (131, 40, 'Mumbai', 'Dadar'),
  (132, 40, 'Mumbai', 'Matunga'),
  (133, 40, 'Mumbai', 'Sion'),
  (134, 41, 'Mumbai', 'Colaba'),
  (135, 41, 'Mumbai', 'Fort'),
  (136, 41, 'Mumbai', 'Churchgate'),
  (137, 42, 'Mumbai', 'Malad West'),
  (138, 42, 'Mumbai', 'Malad East'),
  (139, 42, 'Mumbai', 'Goregaon'),
  (140, 43, 'Delhi', 'Connaught Place'),
  (141, 43, 'Delhi', 'Karol Bagh'),
  (142, 43, 'Delhi', 'Paharganj'),
  (143, 44, 'Delhi', 'Lajpat Nagar'),
  (144, 44, 'Delhi', 'Saket'),
  (145, 44, 'Delhi', 'Greater Kailash'),
  (146, 44, 'Delhi', 'Hauz Khas'),
  (147, 44, 'Delhi', 'Malviya Nagar'),
  (148, 45, 'Delhi', 'Janakpuri'),
  (149, 45, 'Delhi', 'Rajouri Garden'),
  (150, 45, 'Delhi', 'Tilak Nagar'),
  (151, 46, 'Delhi', 'Rohini'),
  (152, 46, 'Delhi', 'Pitampura'),
  (153, 46, 'Delhi', 'Model Town'),
  (154, 47, 'Delhi', 'Mayur Vihar'),
  (155, 47, 'Delhi', 'Preet Vihar'),
  (156, 47, 'Delhi', 'Laxmi Nagar'),
  (157, 48, 'Delhi', 'Dwarka Sector 10'),
  (158, 48, 'Delhi', 'Dwarka Sector 12'),
  (159, 48, 'Delhi', 'Uttam Nagar'),
  (160, 49, 'Noida', 'Sector 18'),
  (161, 49, 'Noida', 'Sector 27'),
  (162, 49, 'Noida', 'Sector 15'),
  (163, 50, 'Noida', 'Sector 62'),
  (164, 50, 'Noida', 'Sector 63'),
  (165, 50, 'Noida', 'Sector 58'),
  (166, 51, 'Noida', 'Greater Noida West'),
  (167, 51, 'Noida', 'Crossing Republik'),
  (168, 51, 'Noida', 'Sector 137'),
  (169, 52, 'Noida', 'Indirapuram'),
  (170, 52, 'Noida', 'Vaishali'),
  (171, 52, 'Noida', 'Kaushambi'),
  (172, 53, 'Gurugram', 'Cyber City'),
  (173, 53, 'Gurugram', 'Udyog Vihar'),
  (174, 53, 'Gurugram', 'DLF Phase 2'),
  (175, 54, 'Gurugram', 'MG Road'),
  (176, 54, 'Gurugram', 'Sector 29'),
  (177, 54, 'Gurugram', 'Shushant Lok'),
  (178, 55, 'Gurugram', 'Golf Course Road'),
  (179, 55, 'Gurugram', 'DLF Phase 5'),
  (180, 55, 'Gurugram', 'Sector 54'),
  (181, 56, 'Gurugram', 'Sohna Road'),
  (182, 56, 'Gurugram', 'Sector 48'),
  (183, 56, 'Gurugram', 'Sector 49'),
  (184, 57, 'Gurgaon', 'Cyber City'),
  (185, 57, 'Gurgaon', 'Udyog Vihar'),
  (186, 57, 'Gurgaon', 'DLF Phase 2'),
  (187, 58, 'Gurgaon', 'MG Road'),
  (188, 58, 'Gurgaon', 'Sector 29'),
  (189, 58, 'Gurgaon', 'Shushant Lok'),
  (190, 59, 'Gurgaon', 'Golf Course Road'),
  (191, 59, 'Gurgaon', 'DLF Phase 5'),
  (192, 59, 'Gurgaon', 'Sector 54'),
  (193, 60, 'Gurgaon', 'Sohna Road'),
  (194, 60, 'Gurgaon', 'Sector 48'),
  (195, 60, 'Gurgaon', 'Sector 49'),
  (196, 61, 'Chennai', 'T Nagar'),
  (197, 61, 'Chennai', 'Mylapore'),
  (198, 61, 'Chennai', 'Nungambakkam'),
  (199, 62, 'Chennai', 'Anna Nagar'),
  (200, 62, 'Chennai', 'Arumbakkam'),
  (201, 62, 'Chennai', 'Koyambedu'),
  (202, 63, 'Chennai', 'Sholinganallur'),
  (203, 63, 'Chennai', 'Perungudi'),
  (204, 63, 'Chennai', 'Thoraipakkam'),
  (205, 64, 'Chennai', 'Adyar'),
  (206, 64, 'Chennai', 'Besant Nagar'),
  (207, 64, 'Chennai', 'Thiruvanmiyur'),
  (208, 65, 'Chennai', 'Velachery'),
  (209, 65, 'Chennai', 'Pallikaranai'),
  (210, 65, 'Chennai', 'Medavakkam'),
  (211, 66, 'Chennai', 'Porur'),
  (212, 66, 'Chennai', 'Vadapalani'),
  (213, 66, 'Chennai', 'Valasaravakkam'),
  (214, 67, 'Pune', 'Koregaon Park'),
  (215, 67, 'Pune', 'Kalyani Nagar'),
  (216, 67, 'Pune', 'Boat Club Road'),
  (217, 68, 'Pune', 'Hinjewadi Phase 1'),
  (218, 68, 'Pune', 'Hinjewadi Phase 2'),
  (219, 68, 'Pune', 'Wakad'),
  (220, 69, 'Pune', 'Kothrud'),
  (221, 69, 'Pune', 'Karve Nagar'),
  (222, 69, 'Pune', 'Warje'),
  (223, 70, 'Pune', 'Viman Nagar'),
  (224, 70, 'Pune', 'Nagar Road'),
  (225, 70, 'Pune', 'Kharadi'),
  (226, 71, 'Pune', 'Hadapsar'),
  (227, 71, 'Pune', 'Magarpatta'),
  (228, 71, 'Pune', 'Fatimanagar'),
  (229, 72, 'Pune', 'Baner'),
  (230, 72, 'Pune', 'Aundh'),
  (231, 72, 'Pune', 'Balewadi'),
  (232, 73, 'Kolkata', 'Park Street'),
  (233, 73, 'Kolkata', 'Esplanade'),
  (234, 73, 'Kolkata', 'Camac Street'),
  (235, 74, 'Kolkata', 'Salt Lake Sector 1'),
  (236, 74, 'Kolkata', 'Salt Lake Sector 5'),
  (237, 74, 'Kolkata', 'Lake Town'),
  (238, 75, 'Kolkata', 'New Town'),
  (239, 75, 'Kolkata', 'Rajarhat'),
  (240, 75, 'Kolkata', 'Action Area 1'),
  (241, 76, 'Kolkata', 'Ballygunge'),
  (242, 76, 'Kolkata', 'Jadavpur'),
  (243, 76, 'Kolkata', 'Behala'),
  (244, 77, 'Ahmedabad', 'SG Highway'),
  (245, 77, 'Ahmedabad', 'Prahlad Nagar'),
  (246, 77, 'Ahmedabad', 'Bodakdev'),
  (247, 78, 'Ahmedabad', 'Navrangpura'),
  (248, 78, 'Ahmedabad', 'CG Road'),
  (249, 78, 'Ahmedabad', 'Law Garden'),
  (250, 79, 'Ahmedabad', 'Satellite'),
  (251, 79, 'Ahmedabad', 'Jodhpur'),
  (252, 79, 'Ahmedabad', 'Vastrapur'),
  (253, 80, 'Ahmedabad', 'Maninagar'),
  (254, 80, 'Ahmedabad', 'Vatva'),
  (255, 80, 'Ahmedabad', 'Isanpur');

SELECT setval(pg_get_serial_sequence('localities', 'id'), (SELECT max(id) FROM localities));

-- Trigram indexes: admin user search and confession title search use ILIKE '%term%'.
CREATE INDEX IF NOT EXISTS idx_users_name_trgm ON users USING gin (name gin_trgm_ops); -- verify exact expression in source
CREATE INDEX IF NOT EXISTS idx_users_email_trgm ON users USING gin (email gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_confessions_title_trgm ON confessions USING gin (title gin_trgm_ops);

COMMIT;
