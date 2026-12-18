import {
  PARSER_VERSION,
  computeSnapshotHash,
  notFound,
  validateSnapshotFiles
} from '@patchwork/contracts';

function mapRepository(row) {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapSnapshot(row) {
  return {
    id: row.id,
    repositoryId: row.repository_id,
    contentHash: row.content_hash,
    commitSha: row.commit_sha,
    parserVersion: row.parser_version,
    state: row.state,
    fileCount: Number(row.file_count),
    totalBytes: Number(row.total_bytes),
    createdAt: row.created_at,
    completedAt: row.completed_at
  };
}

function mapJob(row) {
  return {
    id: row.id,
    snapshotId: row.snapshot_id,
    state: row.state,
    attempt: Number(row.attempt),
    leaseUntil: row.lease_until,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    errorCode: row.error_code
  };
}

export function createStore(pool) {
  return {
    async healthCheck() {
      await pool.query('SELECT 1');
      return true;
    },

    async listRepositories(limit = 50) {
      const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
      const res = await pool.query(
        'SELECT id, name, created_at, updated_at FROM repositories ORDER BY created_at DESC LIMIT $1',
        [safeLimit]
      );
      return { items: res.rows.map(mapRepository) };
    },

    async createRepository(name) {
      const res = await pool.query(
        'INSERT INTO repositories (name) VALUES ($1) RETURNING id, name, created_at, updated_at',
        [name]
      );
      return mapRepository(res.rows[0]);
    },

    async getRepository(id) {
      const res = await pool.query(
        'SELECT id, name, created_at, updated_at FROM repositories WHERE id = $1',
        [id]
      );
      if (res.rowCount === 0) {
        throw notFound(`Repository ${id} not found`);
      }
      return mapRepository(res.rows[0]);
    },

    async createSnapshot(repositoryId, { files: rawFiles, commitSha = null, parserVersion = PARSER_VERSION }) {
      const { files, totalBytes } = validateSnapshotFiles(rawFiles);
      const contentHash = computeSnapshotHash(files);

      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        const repoRes = await client.query('SELECT id FROM repositories WHERE id = $1', [repositoryId]);
        if (repoRes.rowCount === 0) {
          throw notFound(`Repository ${repositoryId} not found`);
        }

        const existingSnap = await client.query(
          `SELECT id, repository_id, content_hash, commit_sha, parser_version, state, file_count, total_bytes, created_at, completed_at
           FROM snapshots
           WHERE repository_id = $1 AND content_hash = $2 AND parser_version = $3`,
          [repositoryId, contentHash, parserVersion]
        );

        if (existingSnap.rowCount > 0) {
          const snap = mapSnapshot(existingSnap.rows[0]);
          const jobRes = await client.query(
            `SELECT id, snapshot_id, state, attempt, lease_until, created_at, started_at, finished_at, error_code
             FROM index_jobs WHERE snapshot_id = $1 ORDER BY created_at DESC LIMIT 1`,
            [snap.id]
          );
          await client.query('COMMIT');
          return {
            duplicate: true,
            snapshot: snap,
            indexJob: jobRes.rowCount > 0 ? mapJob(jobRes.rows[0]) : null
          };
        }

        const snapRes = await client.query(
          `INSERT INTO snapshots (repository_id, content_hash, commit_sha, parser_version, state, file_count, total_bytes)
           VALUES ($1, $2, $3, $4, 'queued', $5, $6)
           RETURNING id, repository_id, content_hash, commit_sha, parser_version, state, file_count, total_bytes, created_at, completed_at`,
          [repositoryId, contentHash, commitSha, parserVersion, files.length, totalBytes]
        );
        const snapshot = mapSnapshot(snapRes.rows[0]);

        for (const file of files) {
          await client.query(
            `INSERT INTO indexed_files (snapshot_id, path, language, content_hash, bytes, is_test, parse_state)
             VALUES ($1, $2, $3, $4, $5, FALSE, 'pending')`,
            [snapshot.id, file.path, file.language, file.contentHash, file.byteLength]
          );
          await client.query(
            `INSERT INTO snapshot_staging_files (snapshot_id, path, content)
             VALUES ($1, $2, $3)`,
            [snapshot.id, file.path, file.bytes]
          );
        }

        const jobRes = await client.query(
          `INSERT INTO index_jobs (snapshot_id, state)
           VALUES ($1, 'queued')
           RETURNING id, snapshot_id, state, attempt, lease_until, created_at, started_at, finished_at, error_code`,
          [snapshot.id]
        );

        await client.query('COMMIT');
        return {
          duplicate: false,
          snapshot,
          indexJob: mapJob(jobRes.rows[0])
        };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async listRepositorySnapshots(repositoryId, { limit = 20, cursor = null } = {}) {
      await this.getRepository(repositoryId);
      const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
      const params = [repositoryId];
      let whereCursor = '';
      if (cursor) {
        params.push(cursor);
        whereCursor = `AND created_at < $${params.length}`;
      }
      params.push(safeLimit + 1);

      const res = await pool.query(
        `SELECT id, repository_id, content_hash, commit_sha, parser_version, state, file_count, total_bytes, created_at, completed_at
         FROM snapshots
         WHERE repository_id = $1 ${whereCursor}
         ORDER BY created_at DESC
         LIMIT $${params.length}`,
        params
      );

      const hasMore = res.rows.length > safeLimit;
      const items = res.rows.slice(0, safeLimit).map(mapSnapshot);
      const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].createdAt : null;
      return { items, nextCursor };
    },

    async getSnapshotDetails(snapshotId) {
      const snapRes = await pool.query(
        `SELECT id, repository_id, content_hash, commit_sha, parser_version, state, file_count, total_bytes, created_at, completed_at
         FROM snapshots WHERE id = $1`,
        [snapshotId]
      );
      if (snapRes.rowCount === 0) {
        throw notFound(`Snapshot ${snapshotId} not found`);
      }
      const snapshot = mapSnapshot(snapRes.rows[0]);

      const countsRes = await pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE parse_state = 'parsed') AS parsed_count,
           COUNT(*) FILTER (WHERE parse_state = 'partial') AS partial_count,
           COUNT(*) FILTER (WHERE parse_state = 'error') AS error_count,
           COUNT(*) FILTER (WHERE is_test = TRUE) AS test_count
         FROM indexed_files WHERE snapshot_id = $1`,
        [snapshotId]
      );
      const issuesRes = await pool.query(
        `SELECT
           COUNT(*) FILTER (WHERE severity = 'error') AS error_issues,
           COUNT(*) FILTER (WHERE severity = 'warning') AS warning_issues,
           COUNT(*) FILTER (WHERE severity = 'info') AS info_issues
         FROM parse_issues WHERE snapshot_id = $1`,
        [snapshotId]
      );
      const c = countsRes.rows[0];
      const i = issuesRes.rows[0];

      return {
        ...snapshot,
        coverage: {
          parsedFiles: Number(c.parsed_count),
          partialFiles: Number(c.partial_count),
          errorFiles: Number(c.error_count),
          testFiles: Number(c.test_count)
        },
        issueCounts: {
          error: Number(i.error_issues),
          warning: Number(i.warning_issues),
          info: Number(i.info_issues)
        }
      };
    },

    async listSnapshotFiles(snapshotId, { limit = 50, cursor = null, q = null, testsOnly = false } = {}) {
      const snapCheck = await pool.query('SELECT id FROM snapshots WHERE id = $1', [snapshotId]);
      if (snapCheck.rowCount === 0) {
        throw notFound(`Snapshot ${snapshotId} not found`);
      }

      const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
      const params = [snapshotId];
      const clauses = ['snapshot_id = $1'];

      if (cursor) {
        params.push(cursor);
        clauses.push(`path > $${params.length}`);
      }
      if (q) {
        params.push(`%${q}%`);
        clauses.push(`path ILIKE $${params.length}`);
      }
      if (testsOnly) {
        clauses.push('is_test = TRUE');
      }

      params.push(safeLimit + 1);
      const res = await pool.query(
        `SELECT id, path, language, content_hash, bytes, is_test, parse_state
         FROM indexed_files
         WHERE ${clauses.join(' AND ')}
         ORDER BY path ASC
         LIMIT $${params.length}`,
        params
      );

      const hasMore = res.rows.length > safeLimit;
      const items = res.rows.slice(0, safeLimit).map((r) => ({
        id: r.id,
        path: r.path,
        language: r.language,
        contentHash: r.content_hash,
        bytes: Number(r.bytes),
        isTest: Boolean(r.is_test),
        parseState: r.parse_state
      }));
      const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].path : null;
      return { items, nextCursor };
    },

    async listSnapshotIssues(snapshotId, { severity = null, limit = 50, cursor = null } = {}) {
      const snapCheck = await pool.query('SELECT id FROM snapshots WHERE id = $1', [snapshotId]);
      if (snapCheck.rowCount === 0) {
        throw notFound(`Snapshot ${snapshotId} not found`);
      }

      const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
      const params = [snapshotId];
      const clauses = ['i.snapshot_id = $1'];

      if (severity) {
        params.push(severity);
        clauses.push(`i.severity = $${params.length}`);
      }
      if (cursor) {
        params.push(cursor);
        clauses.push(`i.id > $${params.length}`);
      }

      params.push(safeLimit + 1);
      const res = await pool.query(
        `SELECT i.id, i.code, i.severity, i.message, i.created_at, f.path AS file_path
         FROM parse_issues i
         LEFT JOIN indexed_files f ON f.id = i.file_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY i.id ASC
         LIMIT $${params.length}`,
        params
      );

      const hasMore = res.rows.length > safeLimit;
      const items = res.rows.slice(0, safeLimit).map((r) => ({
        id: r.id,
        code: r.code,
        severity: r.severity,
        message: r.message,
        filePath: r.file_path,
        createdAt: r.created_at
      }));
      const nextCursor = hasMore && items.length > 0 ? items[items.length - 1].id : null;
      return { items, nextCursor };
    },

    async claimNextJob(leaseMs = 30_000) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const jobRes = await client.query(
          `SELECT id, snapshot_id, state, attempt, lease_until, created_at, started_at, finished_at, error_code
           FROM index_jobs
           WHERE state = 'queued'
              OR (state = 'running' AND lease_until IS NOT NULL AND lease_until < NOW())
           ORDER BY created_at ASC
           FOR UPDATE SKIP LOCKED
           LIMIT 1`
        );

        if (jobRes.rowCount === 0) {
          await client.query('COMMIT');
          return null;
        }

        const rawJob = jobRes.rows[0];
        const updatedJobRes = await client.query(
          `UPDATE index_jobs
           SET state = 'running',
               attempt = attempt + 1,
               started_at = COALESCE(started_at, NOW()),
               lease_until = NOW() + ($2 * INTERVAL '1 millisecond')
           WHERE id = $1
           RETURNING id, snapshot_id, state, attempt, lease_until, created_at, started_at, finished_at, error_code`,
          [rawJob.id, leaseMs]
        );

        await client.query(
          `UPDATE snapshots SET state = 'running' WHERE id = $1 AND state IN ('queued', 'running')`,
          [rawJob.snapshot_id]
        );

        const stagedRes = await client.query(
          `SELECT f.id, f.path, f.language, s.content
           FROM indexed_files f
           JOIN snapshot_staging_files s ON s.snapshot_id = f.snapshot_id AND s.path = f.path
           WHERE f.snapshot_id = $1
           ORDER BY f.path ASC`,
          [rawJob.snapshot_id]
        );

        await client.query('COMMIT');
        return {
          job: mapJob(updatedJobRes.rows[0]),
          files: stagedRes.rows.map((r) => ({
            id: r.id,
            path: r.path,
            language: r.language,
            content: r.content.toString('utf8')
          }))
        };
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async completeJob(jobId, snapshotId, { state, errorCode = null, fileUpdates = [], edges = [], issues = [] }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');

        for (const update of fileUpdates) {
          await client.query(
            `UPDATE indexed_files
             SET is_test = $2, parse_state = $3
             WHERE id = $1 AND snapshot_id = $4`,
            [update.fileId, Boolean(update.isTest), update.parseState, snapshotId]
          );
        }

        for (const edge of edges) {
          await client.query(
            `INSERT INTO graph_edges (
               snapshot_id, source_file_id, target_file_id, unresolved_specifier,
               kind, parser_source, confidence, evidence_line, evidence_column
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             ON CONFLICT DO NOTHING`,
            [
              snapshotId,
              edge.sourceFileId,
              edge.targetFileId ?? null,
              edge.unresolvedSpecifier ?? null,
              edge.kind,
              edge.parserSource,
              edge.confidence,
              edge.evidenceLine ?? null,
              edge.evidenceColumn ?? null
            ]
          );
        }

        for (const issue of issues) {
          const safeMsg = String(issue.message || 'Parse issue').slice(0, 500);
          await client.query(
            `INSERT INTO parse_issues (snapshot_id, file_id, code, severity, message)
             VALUES ($1, $2, $3, $4, $5)`,
            [snapshotId, issue.fileId ?? null, issue.code, issue.severity, safeMsg]
          );
        }

        await client.query(
          `UPDATE index_jobs
           SET state = $2, finished_at = NOW(), lease_until = NULL, error_code = $3
           WHERE id = $1`,
          [jobId, state, errorCode]
        );

        await client.query(
          `UPDATE snapshots
           SET state = $2, completed_at = NOW()
           WHERE id = $1`,
          [snapshotId, state]
        );

        await client.query('DELETE FROM snapshot_staging_files WHERE snapshot_id = $1', [snapshotId]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },

    async getSnapshotGraphData(snapshotId) {
      const snapRes = await pool.query(
        `SELECT id, repository_id, content_hash, commit_sha, parser_version, state, file_count, total_bytes, created_at, completed_at
         FROM snapshots WHERE id = $1`,
        [snapshotId]
      );
      if (snapRes.rowCount === 0) {
        throw notFound(`Snapshot ${snapshotId} not found`);
      }

      const filesRes = await pool.query(
        `SELECT id, path, language, content_hash, is_test, parse_state
         FROM indexed_files
         WHERE snapshot_id = $1
         ORDER BY path ASC`,
        [snapshotId]
      );

      const edgesRes = await pool.query(
        `SELECT id, source_file_id, target_file_id, unresolved_specifier, kind, parser_source, confidence, evidence_line, evidence_column
         FROM graph_edges
         WHERE snapshot_id = $1`,
        [snapshotId]
      );

      const issuesRes = await pool.query(
        `SELECT id, file_id, code, severity, message, created_at
         FROM parse_issues
         WHERE snapshot_id = $1`,
        [snapshotId]
      );

      return {
        snapshot: mapSnapshot(snapRes.rows[0]),
        files: filesRes.rows.map((r) => ({
          id: r.id,
          path: r.path,
          language: r.language,
          contentHash: r.content_hash,
          isTest: Boolean(r.is_test),
          parseState: r.parse_state
        })),
        edges: edgesRes.rows.map((r) => ({
          id: r.id,
          sourceFileId: r.source_file_id,
          targetFileId: r.target_file_id,
          unresolvedSpecifier: r.unresolved_specifier,
          kind: r.kind,
          parserSource: r.parser_source,
          confidence: r.confidence,
          evidenceLine: r.evidence_line,
          evidenceColumn: r.evidence_column
        })),
        issues: issuesRes.rows.map((r) => ({
          id: r.id,
          fileId: r.file_id,
          code: r.code,
          severity: r.severity,
          message: r.message,
          createdAt: r.created_at
        }))
      };
    }
  };
}
