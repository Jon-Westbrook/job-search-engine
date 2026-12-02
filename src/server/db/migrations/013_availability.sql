ALTER TABLE jobs ADD COLUMN availability_status TEXT NOT NULL DEFAULT 'unknown'
  CHECK (availability_status IN ('unknown', 'open', 'closed'));
ALTER TABLE jobs ADD COLUMN availability_checked_at TEXT;
