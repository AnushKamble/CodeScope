CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  commit_sha TEXT NULL CHECK (commit_sha IS NULL OR commit_sha ~ '^[a-f0-9]{7,40}$'),
  parser_version TEXT NOT NULL CHECK (char_length(parser_version) BETWEEN 1 AND 64),
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'completed', 'partial', 'failed')),
  file_count INTEGER NOT NULL CHECK (file_count >= 0 AND file_count <= 10000),
  total_bytes BIGINT NOT NULL CHECK (total_bytes >= 0 AND total_bytes <= 52428800),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ NULL,
  UNIQUE (repository_id, content_hash, parser_version)
);

CREATE INDEX idx_snapshots_repo_created ON snapshots (repository_id, created_at DESC);

CREATE TABLE indexed_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  path TEXT NOT NULL CHECK (char_length(path) BETWEEN 1 AND 1024),
  language TEXT NOT NULL CHECK (language IN ('js', 'ts')),
  content_hash TEXT NOT NULL CHECK (content_hash ~ '^[a-f0-9]{64}$'),
  bytes INTEGER NOT NULL CHECK (bytes >= 0 AND bytes <= 1048576),
  is_test BOOLEAN NOT NULL DEFAULT FALSE,
  parse_state TEXT NOT NULL CHECK (parse_state IN ('pending', 'parsed', 'partial', 'error')),
  UNIQUE (snapshot_id, path)
);

CREATE INDEX idx_indexed_files_snapshot_path ON indexed_files (snapshot_id, path);
CREATE INDEX idx_indexed_files_snapshot_test ON indexed_files (snapshot_id, is_test);

CREATE TABLE graph_edges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  source_file_id UUID NOT NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
  target_file_id UUID NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
  unresolved_specifier TEXT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('imports', 'test_imports')),
  parser_source TEXT NOT NULL,
  confidence TEXT NOT NULL CHECK (confidence IN ('direct_static', 'incomplete_context')),
  evidence_line INTEGER NULL CHECK (evidence_line IS NULL OR evidence_line >= 1),
  evidence_column INTEGER NULL CHECK (evidence_column IS NULL OR evidence_column >= 1)
);

CREATE UNIQUE INDEX uq_graph_edges_resolved
  ON graph_edges (snapshot_id, source_file_id, target_file_id, kind)
  WHERE target_file_id IS NOT NULL;
CREATE INDEX idx_graph_edges_snapshot_target ON graph_edges (snapshot_id, target_file_id);
CREATE INDEX idx_graph_edges_snapshot_source ON graph_edges (snapshot_id, source_file_id);

CREATE TABLE index_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('queued', 'running', 'completed', 'partial', 'failed')),
  attempt INTEGER NOT NULL DEFAULT 0 CHECK (attempt >= 0),
  lease_until TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ NULL,
  finished_at TIMESTAMPTZ NULL,
  error_code TEXT NULL
);

CREATE INDEX idx_index_jobs_state_created ON index_jobs (state, created_at);
CREATE INDEX idx_index_jobs_lease ON index_jobs (lease_until);

CREATE TABLE parse_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES snapshots(id) ON DELETE CASCADE,
  file_id UUID NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'error')),
  message TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_parse_issues_snapshot_severity ON parse_issues (snapshot_id, severity);

CREATE OR REPLACE FUNCTION prevent_terminal_snapshot_mutation()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.state IN ('completed', 'partial', 'failed') THEN
    RAISE EXCEPTION 'Terminal snapshot % is immutable', OLD.id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_snapshots_immutable
  BEFORE UPDATE ON snapshots
  FOR EACH ROW
  EXECUTE FUNCTION prevent_terminal_snapshot_mutation();

CREATE OR REPLACE FUNCTION prevent_terminal_snapshot_child_mutation()
RETURNS TRIGGER AS $$
DECLARE
  snap_state TEXT;
BEGIN
  SELECT state INTO snap_state FROM snapshots WHERE id = OLD.snapshot_id;
  IF snap_state IN ('completed', 'partial', 'failed') THEN
    RAISE EXCEPTION 'Cannot mutate records of terminal snapshot %', OLD.snapshot_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_indexed_files_immutable
  BEFORE UPDATE ON indexed_files
  FOR EACH ROW
  EXECUTE FUNCTION prevent_terminal_snapshot_child_mutation();

CREATE TRIGGER trg_graph_edges_immutable
  BEFORE UPDATE ON graph_edges
  FOR EACH ROW
  EXECUTE FUNCTION prevent_terminal_snapshot_child_mutation();

CREATE TRIGGER trg_parse_issues_immutable
  BEFORE UPDATE ON parse_issues
  FOR EACH ROW
  EXECUTE FUNCTION prevent_terminal_snapshot_child_mutation();
