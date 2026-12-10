CREATE TABLE IF NOT EXISTS contributions (
  id TEXT PRIMARY KEY,
  dish TEXT NOT NULL,
  restaurant TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
  reviewed_at INTEGER,
  review_note TEXT,
  notice_claim TEXT,
  notice_lease_until INTEGER,
  notice_sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS review_queue ON contributions(status, created_at DESC, id);
CREATE INDEX IF NOT EXISTS review_notice ON contributions(status, notice_sent_at, notice_lease_until, created_at);

