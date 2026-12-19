CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS password_reset_tokens_user_id_idx
  ON password_reset_tokens (user_id);

CREATE INDEX IF NOT EXISTS password_reset_tokens_expires_at_idx
  ON password_reset_tokens (expires_at);

CREATE TABLE IF NOT EXISTS user_profiles (
  identity_key TEXT PRIMARY KEY,
  email TEXT,
  username TEXT,
  avatar_seed INTEGER NOT NULL DEFAULT floor(random() * 2147483647)::INTEGER,
  avatar_data BYTEA,
  tracked_wallet_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deletion_scheduled_at TIMESTAMPTZ,
  banned_at TIMESTAMPTZ,
  ban_reason TEXT,
  banned_by TEXT,
  invite_code TEXT,
  referred_by_identity_key TEXT REFERENCES user_profiles(identity_key) ON DELETE SET NULL
);

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS deletion_scheduled_at TIMESTAMPTZ;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS ban_reason TEXT;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS banned_by TEXT;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS invite_code TEXT;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS referred_by_identity_key TEXT REFERENCES user_profiles(identity_key) ON DELETE SET NULL;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS tracked_wallet_address TEXT;

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS avatar_data BYTEA;

CREATE INDEX IF NOT EXISTS user_profiles_deletion_scheduled_at_idx
  ON user_profiles (deletion_scheduled_at)
  WHERE deletion_scheduled_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS user_profiles_banned_at_idx
  ON user_profiles (banned_at)
  WHERE banned_at IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_invite_code_idx
  ON user_profiles (invite_code)
  WHERE invite_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS user_profiles_referred_by_idx
  ON user_profiles (referred_by_identity_key)
  WHERE referred_by_identity_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS user_profiles_username_lower_idx
  ON user_profiles (LOWER(username))
  WHERE username IS NOT NULL;

CREATE TABLE IF NOT EXISTS user_login_events (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  wallet_address TEXT,
  auth_type TEXT NOT NULL CHECK (auth_type IN ('email', 'wallet')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_visitors (
  visitor_id TEXT PRIMARY KEY,
  wallet_address TEXT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS site_activity_events (
  id BIGSERIAL PRIMARY KEY,
  visitor_id TEXT NOT NULL REFERENCES site_visitors(visitor_id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('site_visit', 'wallet_connect', 'contract_scan', 'token_track')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_staff_wallets (
  wallet_address TEXT PRIMARY KEY,
  added_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS landing_events (
  id BIGSERIAL PRIMARY KEY,
  badge TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  event_date TEXT NOT NULL DEFAULT '',
  cta TEXT NOT NULL DEFAULT 'Explore event',
  link_url TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE landing_events
  ADD COLUMN IF NOT EXISTS link_url TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS landing_event_images (
  id UUID PRIMARY KEY,
  content_type TEXT NOT NULL,
  image_data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_chat_messages (
  id BIGSERIAL PRIMARY KEY,
  sender_identity_key TEXT NOT NULL,
  sender_wallet_address TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  attachment_name TEXT,
  attachment_content_type TEXT,
  attachment_data BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT admin_chat_message_has_content CHECK (message <> '' OR attachment_data IS NOT NULL),
  CONSTRAINT admin_chat_attachment_fields_match CHECK (
    (attachment_data IS NULL AND attachment_name IS NULL AND attachment_content_type IS NULL)
    OR (attachment_data IS NOT NULL AND attachment_name IS NOT NULL AND attachment_content_type IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS admin_chat_messages_created_at_idx
  ON admin_chat_messages (created_at, id);

CREATE TABLE IF NOT EXISTS site_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS holder_reward_claims (
  id BIGSERIAL PRIMARY KEY,
  identity_key TEXT NOT NULL,
  wallet_key TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  chain_id TEXT NOT NULL,
  reward_period_start DATE NOT NULL,
  token_address TEXT NOT NULL,
  funding_wallet_address TEXT NOT NULL DEFAULT '',
  token_balance TEXT NOT NULL,
  weekly_creator_rewards_usd NUMERIC(24, 2) NOT NULL,
  estimated_reward_usd NUMERIC(24, 8) NOT NULL,
  estimated_reward_tokens TEXT NOT NULL,
  holder_share_percent NUMERIC(24, 12) NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'successful', 'rejected')),
  transaction_signature TEXT,
  verified_at TIMESTAMPTZ,
  reviewed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (wallet_key, reward_period_start)
);

CREATE INDEX IF NOT EXISTS holder_reward_claims_status_created_idx
  ON holder_reward_claims (status, created_at DESC);

ALTER TABLE holder_reward_claims
  ADD COLUMN IF NOT EXISTS funding_wallet_address TEXT NOT NULL DEFAULT '';

ALTER TABLE holder_reward_claims
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS holder_reward_claims_transaction_signature_unique_idx
  ON holder_reward_claims (transaction_signature)
  WHERE transaction_signature IS NOT NULL AND verified_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS holder_reward_period_snapshots (
  reward_period_start DATE NOT NULL,
  token_address TEXT NOT NULL,
  token_decimals INTEGER NOT NULL,
  total_eligible_balance TEXT NOT NULL,
  total_weighted_eligible_balance TEXT NOT NULL,
  eligible_holder_count INTEGER NOT NULL,
  bonus_eligible_holder_count INTEGER NOT NULL,
  eligible_holders JSONB NOT NULL,
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (reward_period_start, token_address)
);

CREATE TABLE IF NOT EXISTS watchlist (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  coin_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, coin_id)
);

CREATE INDEX IF NOT EXISTS watchlist_coin_id_idx ON watchlist (coin_id);
CREATE INDEX IF NOT EXISTS user_login_events_created_at_idx ON user_login_events (created_at);
CREATE INDEX IF NOT EXISTS user_login_events_auth_type_idx ON user_login_events (auth_type);
CREATE INDEX IF NOT EXISTS site_activity_events_created_at_idx ON site_activity_events (created_at);
CREATE INDEX IF NOT EXISTS site_activity_events_event_type_idx ON site_activity_events (event_type);
CREATE INDEX IF NOT EXISTS landing_events_display_order_idx ON landing_events (display_order, id);

CREATE TABLE IF NOT EXISTS market_price_snapshots (
  chain_id TEXT NOT NULL,
  token_address TEXT NOT NULL,
  sampled_at TIMESTAMPTZ NOT NULL,
  price_usd NUMERIC NOT NULL CHECK (price_usd > 0),
  market_cap_usd NUMERIC CHECK (market_cap_usd IS NULL OR market_cap_usd > 0),
  PRIMARY KEY (chain_id, token_address, sampled_at)
);

CREATE INDEX IF NOT EXISTS market_price_snapshots_sampled_at_idx
  ON market_price_snapshots (sampled_at);

CREATE TABLE IF NOT EXISTS market_history_tracked_tokens (
  chain_id TEXT NOT NULL,
  token_address TEXT NOT NULL,
  tracked_at TIMESTAMPTZ NOT NULL,
  last_seen_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (chain_id, token_address)
);

CREATE INDEX IF NOT EXISTS market_history_tracked_tokens_last_seen_at_idx
  ON market_history_tracked_tokens (last_seen_at);
