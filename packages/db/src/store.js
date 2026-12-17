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
    }
  };
}
