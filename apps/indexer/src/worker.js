import { PARSER_VERSION } from '@patchwork/contracts';
import { createPool, createStore } from '@patchwork/db';

export function getWorkerInfo() {
  return {
    service: 'patchwork-indexer',
    parserVersion: PARSER_VERSION,
    status: 'ready'
  };
}

export function defaultAnalyzeSnapshot(files) {
  return {
    state: 'completed',
    fileUpdates: files.map((file) => ({
      fileId: file.id,
      isTest: /(^|\/)(tests?|__tests__)\/|(\.(test|spec)\.[cm]?[jt]sx?)$/.test(file.path),
      parseState: 'parsed'
    })),
    edges: [],
    issues: []
  };
}

async function runWithTimeout(fn, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(fn),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`Indexing job timed out after ${timeoutMs}ms`);
          err.code = 'JOB_TIMEOUT';
          reject(err);
        }, timeoutMs);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function processNextJob(store, options = {}) {
  const leaseMs = options.leaseMs ?? 30_000;
  const timeoutMs = options.timeoutMs ?? 25_000;
  const analyzeFn = options.analyzeFn ?? defaultAnalyzeSnapshot;

  const claimed = await store.claimNextJob(leaseMs);
  if (!claimed) {
    return null;
  }

  const { job, files } = claimed;
  try {
    const result = await runWithTimeout(() => analyzeFn(files, job), timeoutMs);
    await store.completeJob(job.id, job.snapshotId, {
      state: result.state,
      errorCode: result.errorCode ?? null,
      fileUpdates: result.fileUpdates ?? [],
      edges: result.edges ?? [],
      issues: result.issues ?? []
    });
    return {
      jobId: job.id,
      snapshotId: job.snapshotId,
      attempt: job.attempt,
      state: result.state
    };
  } catch (err) {
    const errorCode = err.code || 'WORKER_ERROR';
    await store.completeJob(job.id, job.snapshotId, {
      state: 'failed',
      errorCode,
      issues: [
        {
          fileId: null,
          code: errorCode,
          severity: 'error',
          message: 'Indexing job failed safely without executing repository code'
        }
      ]
    });
    return {
      jobId: job.id,
      snapshotId: job.snapshotId,
      attempt: job.attempt,
      state: 'failed',
      errorCode
    };
  }
}

export function startWorkerLoop(store, options = {}) {
  const pollIntervalMs = options.pollIntervalMs ?? 1000;
  let stopped = false;

  const loopPromise = (async () => {
    while (!stopped) {
      const processed = await processNextJob(store, options);
      if (!processed && !stopped) {
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }
    }
  })();

  return {
    stop() {
      stopped = true;
    },
    done: loopPromise
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const pool = createPool();
  const store = createStore(pool);
  const loop = startWorkerLoop(store);

  const shutdown = async () => {
    loop.stop();
    await loop.done;
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
