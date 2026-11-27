-- Seed announcements for Bloop homepage banner
-- Run once: psql $DATABASE_URL -f seed_announcements.sql
-- Safe to re-run: ON CONFLICT DO NOTHING (requires unique title+target_role, adjust if needed)

INSERT INTO announcements (category, title, body, cta_label, cta_path, target_role, priority, active) VALUES
  -- Platform-wide notices
  ('announcement', 'Welcome to Bloop!',
   'Connect with real people through audio, video, or chat. Set your preferences before joining a call for a better match.',
   NULL, NULL, 'all', 60, true),

  ('update', 'Matching preferences are live',
   'You can now filter by language, city, and vibe before connecting. Tap your preferences before joining a call.',
   'Set preferences', '/call-connect', 'payer', 55, true),

  ('announcement', 'Community rules apply to everyone',
   'Respect, boundaries, and honesty keep Bloop safe. Review the community rules if you haven''t already.',
   'Read the rules', '/community-rules', 'all', 48, true),

  ('update', 'Premium Chat is now available',
   'Send messages to verified companions directly - no call needed. Some messages require coins.',
   'Open Premium Chat', '/premium-chat', 'payer', 52, true),

  ('announcement', 'Refer friends and earn',
   'Invite friends to Bloop and earn up to ₹10,000/month in referral bonuses.',
   'Invite now', '/referrals', 'all', 45, true),

  -- Earner-only notices
  ('update', 'Tier system is now active',
   'Your earning rate depends on your tier - Starter, Growth, Premium, or Elite. Check My Tier to see where you stand and what it takes to move up.',
   'View my tier', '/my-tier', 'earner', 53, true),

  ('announcement', 'Safe Mode is available',
   'You can enable Safe Mode to set a content boundary. It is mutually exclusive with the Romantic purpose setting.',
   NULL, NULL, 'earner', 45, true),

  ('update', 'Payout tracking is live',
   'Open Earnings to check your eligible balance, payout minimum, and estimated arrival times. KYC verification is required.',
   'View earnings', '/earner-earnings', 'earner', 51, true),

  -- Payer-only notices
  ('update', 'Daily promo coins are available',
   'Claim your free daily promo coins every 24 hours. Promotional coins expire 7 days after you claim them.',
   NULL, NULL, 'payer', 50, true),

  ('announcement', 'Your wallet tracks every transaction',
   'All coin purchases, call charges, and message credits are logged in your wallet.',
   'Open wallet', '/coins', 'payer', 44, true);
