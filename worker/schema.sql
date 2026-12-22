CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT,
  stripe_customer_id TEXT UNIQUE,
  extra_credits INTEGER NOT NULL DEFAULT 0 CHECK (extra_credits >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE monthly_usage (
  principal_key TEXT NOT NULL,
  year_month TEXT NOT NULL,
  free_used INTEGER NOT NULL DEFAULT 0 CHECK (free_used >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (principal_key, year_month)
);

CREATE TABLE puzzle_consumptions (
  game_id TEXT PRIMARY KEY,
  principal_key TEXT NOT NULL,
  user_id TEXT,
  puzzle_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('free', 'credit')),
  year_month TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE credit_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stripe_checkout_session_id TEXT NOT NULL UNIQUE,
  amount_jpy INTEGER NOT NULL,
  credits_granted INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE stripe_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TEXT NOT NULL
);

CREATE INDEX idx_sessions_user_id ON sessions(user_id);
CREATE INDEX idx_puzzle_consumptions_user_month ON puzzle_consumptions(user_id, year_month);
