CREATE TABLE snapshot_staging_files (
  snapshot_id UUID NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  content BYTEA NOT NULL,
  PRIMARY KEY (snapshot_id, path)
);
