-- CricketAuction V1 PostgreSQL Schema (Spec Section 10)
-- Money is stored as integer smallest unit (integer lakh; switchable to paise if needed).

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT,
  provider_id TEXT,
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'ACTIVE'
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  avatar_id TEXT NOT NULL DEFAULT 'default',
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  statistics JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS leagues (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  country TEXT NOT NULL,
  default_currency TEXT NOT NULL DEFAULT 'INR'
);

CREATE TABLE IF NOT EXISTS seasons (
  id TEXT PRIMARY KEY,
  league_id TEXT NOT NULL REFERENCES leagues(id),
  year INTEGER NOT NULL,
  format_label TEXT NOT NULL,
  data_status TEXT NOT NULL CHECK (data_status IN ('VERIFIED','CROSS-VERIFIED','PARTIAL','UNVERIFIED','SAMPLE')),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS franchises (
  id TEXT PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  short_code TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS franchise_seasons (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  franchise_id TEXT NOT NULL REFERENCES franchises(id),
  display_name TEXT NOT NULL,
  brand_asset_id TEXT
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  verified_dob DATE,
  nationality_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS player_seasons (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  season_id TEXT NOT NULL REFERENCES seasons(id),
  role TEXT NOT NULL CHECK (role IN ('BAT','BOWL','AR','WK')),
  capped_status BOOLEAN NOT NULL,
  overseas_status BOOLEAN NOT NULL,
  availability TEXT NOT NULL DEFAULT 'ELIGIBLE'
);

CREATE TABLE IF NOT EXISTS rulesets (
  id TEXT PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  version INTEGER NOT NULL,
  config_json JSONB NOT NULL,
  verification_status TEXT NOT NULL,
  source_manifest JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS rooms (
  id UUID PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  invite_token TEXT NOT NULL,
  owner_user_id UUID REFERENCES users(id),
  visibility TEXT NOT NULL CHECK (visibility IN ('PUBLIC','PRIVATE','SOLO')),
  status TEXT NOT NULL,
  config_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_members (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  franchise_season_id TEXT REFERENCES franchise_seasons(id),
  role TEXT NOT NULL CHECK (role IN ('OWNER','PLAYER','SPECTATOR')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_active_human_franchise_per_room
  ON room_members (room_id, franchise_season_id)
  WHERE franchise_season_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS auctions (
  id UUID PRIMARY KEY,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  ruleset_id TEXT NOT NULL REFERENCES rulesets(id),
  state TEXT NOT NULL,
  current_lot_id TEXT,
  sequence BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS auction_lots (
  id UUID PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  player_season_id TEXT NOT NULL REFERENCES player_seasons(id),
  lot_order INTEGER NOT NULL,
  set_code TEXT,
  base_price INTEGER NOT NULL,
  status TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bids (
  id UUID PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  lot_id UUID NOT NULL REFERENCES auction_lots(id),
  franchise_season_id TEXT NOT NULL REFERENCES franchise_seasons(id),
  user_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL,
  accepted BOOLEAN NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auction_events (
  id UUID PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  sequence BIGINT NOT NULL,
  type TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (auction_id, sequence)
);

CREATE TABLE IF NOT EXISTS auction_results (
  id UUID PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  player_season_id TEXT NOT NULL REFERENCES player_seasons(id),
  franchise_season_id TEXT REFERENCES franchise_seasons(id),
  winning_bid INTEGER,
  contracted_fee INTEGER,
  outcome TEXT NOT NULL CHECK (outcome IN ('SOLD','UNSOLD','WITHDRAWN')),
  UNIQUE (auction_id, player_season_id)
);

CREATE TABLE IF NOT EXISTS squad_players (
  id UUID PRIMARY KEY,
  auction_id UUID NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
  franchise_season_id TEXT NOT NULL REFERENCES franchise_seasons(id),
  player_season_id TEXT NOT NULL REFERENCES player_seasons(id),
  acquisition_type TEXT NOT NULL CHECK (acquisition_type IN ('AUCTION','RETENTION','RTM')),
  cost_minor INTEGER NOT NULL,
  UNIQUE (auction_id, player_season_id)
);

CREATE TABLE IF NOT EXISTS retentions (
  id UUID PRIMARY KEY,
  season_id TEXT NOT NULL REFERENCES seasons(id),
  franchise_season_id TEXT NOT NULL REFERENCES franchise_seasons(id),
  player_season_id TEXT NOT NULL REFERENCES player_seasons(id),
  deduction_minor INTEGER NOT NULL,
  retention_type TEXT NOT NULL CHECK (retention_type IN ('CAPPED','UNCAPPED'))
);

CREATE TABLE IF NOT EXISTS source_records (
  id UUID PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  url TEXT NOT NULL,
  publisher TEXT NOT NULL,
  retrieved_at TIMESTAMPTZ NOT NULL,
  confidence TEXT NOT NULL,
  note TEXT
);
