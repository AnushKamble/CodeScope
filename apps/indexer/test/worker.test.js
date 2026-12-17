import { describe, expect, it } from 'vitest';
import { processNextJob } from '../src/worker.js';

function createInMemoryJobStore(initialJobs, initialFilesBySnap) {
  const jobs = initialJobs.map((j) => ({ ...j }));
  const staging = new Map(Object.entries(initialFilesBySnap));
  const completions = [];

  return {
    jobs,
    staging,
    completions,
    async claimNextJob(leaseMs) {
      const now = Date.now();
      const job = jobs.find(
        (j) => j.state === 'queued' || (j.state === 'running' && j.leaseUntil && j.leaseUntil < now)
      );
      if (!job) return null;
      job.state = 'running';
      job.attempt += 1;
      job.leaseUntil = now + leaseMs;
      return {
        job: { ...job },
        files: staging.get(job.snapshotId) || []
      };
    },
    async completeJob(jobId, snapshotId, payload) {
      const job = jobs.find((j) => j.id === jobId);
      if (job) {
        job.state = payload.state;
        job.leaseUntil = null;
        job.errorCode = payload.errorCode ?? null;
      }
      staging.delete(snapshotId);
      completions.push({ jobId, snapshotId, payload });
    }
  };
}

describe('@patchwork/indexer worker', () => {
  it('returns null when no jobs are queued', async () => {
    const store = createInMemoryJobStore([], {});
    expect(await processNextJob(store)).toBeNull();
  });

  it('claims a queued job, completes it, and clears staging', async () => {
    const store = createInMemoryJobStore(
      [{ id: 'job-1', snapshotId: 'snap-1', state: 'queued', attempt: 0, leaseUntil: null }],
      { 'snap-1': [{ id: 'f1', path: 'src/a.js', content: 'export const a = 1;' }] }
    );

    const res = await processNextJob(store);
    expect(res).toEqual({ jobId: 'job-1', snapshotId: 'snap-1', attempt: 1, state: 'completed' });
    expect(store.staging.has('snap-1')).toBe(false);
    expect(store.completions).toHaveLength(1);
  });

  it('recovers a running job whose lease has expired', async () => {
    const store = createInMemoryJobStore(
      [
        {
          id: 'job-2',
          snapshotId: 'snap-2',
          state: 'running',
          attempt: 1,
          leaseUntil: Date.now() - 5_000
        }
      ],
      { 'snap-2': [{ id: 'f2', path: 'tests/a.test.js', content: 'export const t = 1;' }] }
    );

    const res = await processNextJob(store);
    expect(res).toEqual({ jobId: 'job-2', snapshotId: 'snap-2', attempt: 2, state: 'completed' });
    expect(store.jobs[0].state).toBe('completed');
    expect(store.staging.has('snap-2')).toBe(false);
  });

  it('marks job failed safely on timeout', async () => {
    const store = createInMemoryJobStore(
      [{ id: 'job-3', snapshotId: 'snap-3', state: 'queued', attempt: 0, leaseUntil: null }],
      { 'snap-3': [{ id: 'f3', path: 'src/slow.js', content: '' }] }
    );

    const res = await processNextJob(store, {
      timeoutMs: 20,
      analyzeFn: () => new Promise((resolve) => setTimeout(resolve, 200))
    });

    expect(res.state).toBe('failed');
    expect(res.errorCode).toBe('JOB_TIMEOUT');
    expect(store.staging.has('snap-3')).toBe(false);
  });
});
