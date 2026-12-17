import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, createStore, runMigrations } from '../src/index.js';

const hasDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDb)('PostgreSQL migrations, constraints, and immutability', () => {
  let pool;
  let store;

  beforeAll(async () => {
    pool = createPool(process.env.DATABASE_URL);
    await runMigrations(pool);
    store = createStore(pool);
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('creates repositories, deduplicates identical snapshots, and enforces terminal immutability', async () => {
    const repo = await store.createRepository('integration-test-repo');
    expect(repo.id).toBeTruthy();

    const files = [
      { path: 'src/a.js', content: 'export const a = 1;\n' },
      { path: 'tests/a.test.js', content: "import { a } from '../src/a.js';\n" }
    ];

    const first = await store.createSnapshot(repo.id, { files });
    expect(first.duplicate).toBe(false);
    expect(first.snapshot.state).toBe('queued');
    expect(first.indexJob.state).toBe('queued');

    const second = await store.createSnapshot(repo.id, { files: [...files].reverse() });
    expect(second.duplicate).toBe(true);
    expect(second.snapshot.id).toBe(first.snapshot.id);

    await pool.query("UPDATE snapshots SET state = 'completed', completed_at = NOW() WHERE id = $1", [
      first.snapshot.id
    ]);

    await expect(
      pool.query("UPDATE snapshots SET state = 'failed' WHERE id = $1", [first.snapshot.id])
    ).rejects.toThrow(/immutable/i);

    await expect(
      pool.query("UPDATE indexed_files SET parse_state = 'error' WHERE snapshot_id = $1", [
        first.snapshot.id
      ])
    ).rejects.toThrow(/Cannot mutate records/i);

    await pool.query('DELETE FROM repositories WHERE id = $1', [repo.id]);
    const check = await pool.query('SELECT id FROM snapshots WHERE id = $1', [first.snapshot.id]);
    expect(check.rowCount).toBe(0);
  });

  it('claims queued jobs, recovers expired leases, and deletes staging rows on completion', async () => {
    const repo = await store.createRepository('lease-recovery-repo');
    const created = await store.createSnapshot(repo.id, {
      files: [{ path: 'src/a.js', content: 'export const a = 1;' }]
    });

    const claimed1 = await store.claimNextJob(1000);
    expect(claimed1.job.id).toBe(created.indexJob.id);
    expect(claimed1.job.attempt).toBe(1);
    expect(claimed1.files).toHaveLength(1);

    await pool.query("UPDATE index_jobs SET lease_until = NOW() - INTERVAL '5 seconds' WHERE id = $1", [
      claimed1.job.id
    ]);

    const recovered = await store.claimNextJob(5000);
    expect(recovered.job.id).toBe(created.indexJob.id);
    expect(recovered.job.attempt).toBe(2);

    await store.completeJob(recovered.job.id, created.snapshot.id, {
      state: 'completed',
      fileUpdates: [{ fileId: recovered.files[0].id, isTest: false, parseState: 'parsed' }]
    });

    const stagingLeft = await pool.query(
      'SELECT COUNT(*)::int AS cnt FROM snapshot_staging_files WHERE snapshot_id = $1',
      [created.snapshot.id]
    );
    expect(stagingLeft.rows[0].cnt).toBe(0);

    await pool.query('DELETE FROM repositories WHERE id = $1', [repo.id]);
  });
});
