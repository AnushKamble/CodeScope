import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeSnapshotHash } from '@patchwork/contracts';
import { createPool, createStore, runMigrations } from '@patchwork/db';
import { buildApp } from './app.js';
import { walkClonedDir } from './github-import.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3001);
const embeddedWorker = process.env.EMBEDDED_WORKER !== 'false';
const seedSample = process.env.SEED_SAMPLE !== 'false';

async function seedSampleRepositoryIfEmpty(store) {
  const existing = await store.listRepositories({ limit: 1 });
  if (existing.items && existing.items.length > 0) {
    return;
  }

  const sampleDir = path.join(REPO_ROOT, 'packages/fixtures/sample-repo');
  const walked = await walkClonedDir(sampleDir);
  if (walked.files.length === 0) {
    return;
  }

  const repo = await store.createRepository({
    name: 'sample-repo',
    rootLabel: 'sample-repo'
  });
  const snapshotHash = computeSnapshotHash(walked.files);
  await store.createSnapshot(repo.id, {
    snapshotHash,
    files: walked.files
  });
  console.log(`Seeded sample-repo (${walked.files.length} files) for first-run exploration.`);
}

const pool = createPool();
const store = createStore(pool);

const applied = await runMigrations(pool);
if (applied.length > 0) {
  console.log(`Applied migrations: ${applied.join(', ')}`);
}

if (seedSample) {
  await seedSampleRepositoryIfEmpty(store);
}

let workerProc = null;
if (embeddedWorker) {
  const workerEntry = path.resolve(__dirname, '../../indexer/src/worker.js');
  workerProc = spawn(process.execPath, [workerEntry], {
    cwd: REPO_ROOT,
    env: process.env,
    stdio: 'inherit'
  });
  workerProc.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`Embedded indexer worker exited unexpectedly (code=${code}, signal=${signal})`);
    }
  });
}

const app = buildApp({
  pool,
  store,
  logger: true,
  serveWeb: process.env.SERVE_WEB !== 'false',
  trustProxy: process.env.TRUST_PROXY !== 'false'
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info(`Received ${signal}, shutting down gracefully...`);
  try {
    await app.close();
    if (workerProc && !workerProc.killed) {
      workerProc.kill('SIGTERM');
    }
    await pool.end();
    process.exit(0);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

try {
  await app.listen({ host, port });
} catch (err) {
  app.log.error(err);
  if (workerProc && !workerProc.killed) {
    workerProc.kill('SIGTERM');
  }
  await pool.end();
  process.exit(1);
}
