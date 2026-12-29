-- SpecBench shared report snapshots
CREATE TABLE IF NOT EXISTS shared_runs (
  slug TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shared_runs_created ON shared_runs(created_at DESC);
