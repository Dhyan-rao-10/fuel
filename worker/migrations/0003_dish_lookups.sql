-- Restaurant and brand dishes looked up on the web, so the same dish isn't searched for twice.
CREATE TABLE dish_lookups (
  key TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
