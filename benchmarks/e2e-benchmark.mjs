import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { buildApp } from '../apps/api/src/app.js';
import { processNextJob } from '../apps/indexer/src/worker.js';
import { createPool, createStore, runMigrations } from '../packages/db/src/index.js';

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function generateCorpus(fileCount = 1000, runSalt = '0') {
  const files = [];
  for (let i = 0; i < fileCount; i += 1) {
    const isTest = i % 10 === 9;
    const filePath = isTest ? `tests/mod_${i}.test.ts` : `src/mod_${i}.ts`;
    const imports = [];
    if (i > 0) {
      const prev = i - 1;
      if (prev % 10 !== 9) {
        imports.push(`import { v${prev} } from '../src/mod_${prev}.js';`);
      }
    }
    if (i > 12 && i % 5 === 0) {
      imports.push(`import { v${i - 3} } from '../src/mod_${i - 3}.js';`);
    }
    const content = `${imports.join('\n')}\nexport const v${i}: number = ${i}; // ${runSalt}\n`;
    files.push({ path: filePath, content });
  }
  return files;
}

const dbUrl =
  process.env.DATABASE_URL || 'postgresql://patchwork:patchwork@127.0.0.1:55432/patchwork';
const pool = createPool(dbUrl);
await runMigrations(pool);
const store = createStore(pool);

const app = buildApp({ store, logger: false });
await app.listen({ host: '127.0.0.1', port: 0 });
const { port } = app.server.address();
const baseUrl = `http://127.0.0.1:${port}/api/v1`;

const createdRepoIds = [];
const runs = [];

try {
  // 1 warmup + 3 measured runs
  for (let iter = 0; iter < 4; iter += 1) {
    const isWarmup = iter === 0;
    const corpus = generateCorpus(1000, `iter-${iter}`);

    const repoRes = await fetch(`${baseUrl}/repositories`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: `bench-e2e-${Date.now()}-${iter}` })
    });
    const repo = await repoRes.json();
    createdRepoIds.push(repo.id);

    const tUpload0 = performance.now();
    const snapRes = await fetch(`${baseUrl}/repositories/${repo.id}/snapshots`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ files: corpus })
    });
    const snapJson = await snapRes.json();
    const uploadAndPersistMs = performance.now() - tUpload0;

    const tJob0 = performance.now();
    const jobRes = await processNextJob(store, { timeoutMs: 60_000 });
    const indexJobMs = performance.now() - tJob0;

    const tGraph0 = performance.now();
    const graphRes = await fetch(`${baseUrl}/snapshots/${snapJson.snapshot.id}/graph?maxNodes=500`);
    const graphJson = await graphRes.json();
    const graphApiMs = performance.now() - tGraph0;

    const impactLatencies = [];
    for (let q = 0; q < 20; q += 1) {
      const targetIdx = (q * 41) % 900;
      const targetPath = targetIdx % 10 === 9 ? `src/mod_${targetIdx - 1}.ts` : `src/mod_${targetIdx}.ts`;
      const tImp0 = performance.now();
      await fetch(`${baseUrl}/snapshots/${snapJson.snapshot.id}/impact`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ changedFiles: [targetPath] })
      });
      impactLatencies.push(performance.now() - tImp0);
    }

    if (!isWarmup) {
      runs.push({
        fileCount: corpus.length,
        totalEdgesInSnapshot: graphJson.totalEdges,
        jobState: jobRes.state,
        uploadAndPersistMs: Number(uploadAndPersistMs.toFixed(2)),
        indexJobMs: Number(indexJobMs.toFixed(2)),
        graphApiMs: Number(graphApiMs.toFixed(2)),
        impactApiMedianMs: Number(median(impactLatencies).toFixed(2)),
        impactApiP95Ms: Number(percentile(impactLatencies, 95).toFixed(2))
      });
    }
  }

  const dbSizeRes = await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  const pgVerRes = await pool.query('SHOW server_version');

  for (const id of createdRepoIds) {
    await pool.query('DELETE FROM repositories WHERE id = $1', [id]);
  }

  const commitSha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  const cpus = os.cpus();

  const report = {
    timestamp: new Date().toISOString(),
    commit: commitSha,
    corpusSeed: 'deterministic-1000-ts-files',
    warmupRuns: 1,
    measuredRuns: runs.length,
    environment: {
      os: `${os.platform()} ${os.release()} (${os.arch()})`,
      cpu: cpus[0]?.model || 'unknown',
      cpuCores: cpus.length,
      totalRamGiB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
      nodeVersion: process.version,
      postgresVersion: pgVerRes.rows[0].server_version
    },
    databaseBytesDuringRun: Number(dbSizeRes.rows[0].bytes),
    runs,
    medians: {
      uploadAndPersistMs: Number(median(runs.map((r) => r.uploadAndPersistMs)).toFixed(2)),
      indexJobMs: Number(median(runs.map((r) => r.indexJobMs)).toFixed(2)),
      graphApiMs: Number(median(runs.map((r) => r.graphApiMs)).toFixed(2)),
      impactApiMedianMs: Number(median(runs.map((r) => r.impactApiMedianMs)).toFixed(2)),
      impactApiP95Ms: Number(median(runs.map((r) => r.impactApiP95Ms)).toFixed(2))
    }
  };

  const dateStr = report.timestamp.slice(0, 10);
  const outDir = path.resolve('benchmarks/results');
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, `e2e-${dateStr}-${commitSha}.json`);
  await fs.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ outPath, report }, null, 2));
} finally {
  await app.close();
  await pool.end();
}
