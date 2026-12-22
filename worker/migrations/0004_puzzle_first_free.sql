CREATE TABLE IF NOT EXISTS puzzle_first_free (
  principal_key TEXT NOT NULL,
  puzzle_id TEXT NOT NULL,
  used_at TEXT NOT NULL,
  PRIMARY KEY (principal_key, puzzle_id)
);
