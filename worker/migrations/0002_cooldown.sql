-- When a provider is overloaded (503) or times out, skip it for a while instead of waiting on it.
ALTER TABLE ai_usage ADD COLUMN cooldown_until INTEGER NOT NULL DEFAULT 0;
