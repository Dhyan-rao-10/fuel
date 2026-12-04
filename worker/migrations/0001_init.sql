-- Generic synced records: one row per app record, last-write-wins on updated_at.
CREATE TABLE IF NOT EXISTS records (
  tbl TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  -- server write order, used as the pull cursor (immune to phone clock skew)
  server_ts INTEGER NOT NULL,
  PRIMARY KEY (tbl, id)
);
CREATE INDEX IF NOT EXISTS records_server_ts ON records (server_ts);

-- Daily AI usage per provider/model, so exhausted free tiers are skipped until the next day.
CREATE TABLE IF NOT EXISTS ai_usage (
  day TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  exhausted INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  PRIMARY KEY (day, provider, model)
);
