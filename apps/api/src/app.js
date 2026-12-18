import Fastify from 'fastify';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADVISORY_DISCLAIMER,
  AppError,
  IMPORT_LIMITS,
  ISSUE_SEVERITIES,
  PARSER_VERSION,
  badRequest,
  serviceUnavailable
} from '@patchwork/contracts';
import { createPool, createStore } from '@patchwork/db';
import { cloneAndWalkGithubRepo } from './github-import.js';
import {
  buildBoundedGraph,
  compareSnapshots,
  computeReverseImpact,
  formatTestPlanExport
} from './impact.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMIT_SHA_RE = /^[a-f0-9]{7,40}$/;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function resolveWebDistDir(options) {
  if (options.webDistDir) {
    return path.resolve(options.webDistDir);
  }
  if (options.serveWeb ?? process.env.SERVE_WEB === 'true') {
    const here = path.dirname(fileURLToPath(import.meta.url));
    return path.resolve(here, '../../web/dist');
  }
  return null;
}

function assertUuid(value, label) {
  if (typeof value !== 'string' || !UUID_RE.test(value)) {
    throw badRequest(`Invalid ${label} UUID`);
  }
}

export function buildApp(options = {}) {
  const pool = options.pool ?? (options.store ? null : createPool());
  const store = options.store ?? createStore(pool);
  const cloneGithubRepo = options.cloneGithubRepo ?? cloneAndWalkGithubRepo;
  const onSnapshotQueued = options.onSnapshotQueued ?? null;
  const webDistDir = resolveWebDistDir(options);
  const rateLimitMax = options.githubImportRateLimit ?? 5;
  const rateWindowMs = 60_000;
  const importHits = new Map();

  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? process.env.TRUST_PROXY === 'true',
    bodyLimit: IMPORT_LIMITS.maxTotalBytes + 1024 * 1024,
    genReqId: () => crypto.randomUUID()
  });

  if (pool && !options.pool) {
    app.addHook('onClose', async () => {
      await pool.end();
    });
  }

  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    const isApi = request.url.startsWith('/api/');
    if (isApi || !webDistDir) {
      reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
      reply.header('Cache-Control', 'no-store');
    } else {
      reply.header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'"
      );
    }
    return payload;
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.statusCode).send({
        error: {
          code: err.code,
          message: err.message,
          requestId: request.id,
          ...(err.details ? { details: err.details } : {})
        }
      });
    }

    if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.code(413).send({
        error: {
          code: 'LIMIT_EXCEEDED',
          message: 'Request payload exceeds allowed size limit',
          requestId: request.id
        }
      });
    }

    if (err.code === 'ECONNREFUSED' || err.code === 'ENOTFOUND' || err.code === '57P03') {
      return reply.code(503).send({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database unavailable',
          requestId: request.id
        }
      });
    }

    const statusCode = err.statusCode && err.statusCode >= 400 && err.statusCode < 500 ? err.statusCode : 500;
    const code = statusCode >= 500 ? 'INTERNAL_ERROR' : (err.code || 'BAD_REQUEST');
    const message = statusCode >= 500 ? 'Internal server error' : err.message;
    return reply.code(statusCode).send({
      error: {
        code,
        message,
        requestId: request.id
      }
    });
  });

  app.get('/api/v1/health', async () => {
    let db = 'not_configured';
    if (store?.healthCheck) {
      try {
        await store.healthCheck();
        db = 'ok';
      } catch {
        throw serviceUnavailable('Database health check failed');
      }
    }
    return {
      status: 'ok',
      service: 'patchwork-api',
      parserVersion: PARSER_VERSION,
      db
    };
  });

  app.get('/api/v1/repositories', async (request) => {
    const { limit } = request.query || {};
    return store.listRepositories(limit);
  });

  app.post('/api/v1/repositories', async (request, reply) => {
    const name = request.body?.name;
    if (typeof name !== 'string' || name.trim().length === 0 || name.trim().length > 200) {
      throw badRequest('Repository name must be 1..200 characters');
    }
    const repo = await store.createRepository(name.trim());
    return reply.code(201).send(repo);
  });

  app.post('/api/v1/repositories/import-github', async (request, reply) => {
    const clientIp = request.ip || '127.0.0.1';
    const now = Date.now();
    const recent = (importHits.get(clientIp) || []).filter((ts) => now - ts < rateWindowMs);
    if (recent.length >= rateLimitMax) {
      throw new AppError(429, 'RATE_LIMITED', 'Too many GitHub import requests; please wait a minute');
    }
    recent.push(now);
    importHits.set(clientIp, recent);

    const { url, branch = null, name = null } = request.body || {};
    const cloned = await cloneGithubRepo({ url, branch });
    const repoName =
      typeof name === 'string' && name.trim().length > 0 ? name.trim() : cloned.repositoryName;

    const repo = await store.createRepository(repoName);
    const result = await store.createSnapshot(repo.id, {
      files: cloned.files,
      commitSha: cloned.commitSha
    });

    if (!result.duplicate && onSnapshotQueued) {
      Promise.resolve().then(() => onSnapshotQueued(result.snapshot.id)).catch(() => {});
    }

    return reply.code(202).send({
      repository: repo,
      duplicate: result.duplicate,
      snapshot: result.snapshot,
      indexJob: result.indexJob
    });
  });

  app.post('/api/v1/repositories/:id/snapshots', async (request, reply) => {
    assertUuid(request.params.id, 'repository id');
    const body = request.body || {};
    const commitSha = body.commitSha ?? null;
    if (commitSha !== null && (typeof commitSha !== 'string' || !COMMIT_SHA_RE.test(commitSha))) {
      throw badRequest('commitSha must be a 7..40 character lowercase hex string');
    }

    const result = await store.createSnapshot(request.params.id, {
      files: body.files,
      commitSha
    });

    return reply.code(202).send({
      duplicate: result.duplicate,
      snapshot: result.snapshot,
      indexJob: result.indexJob
    });
  });

  app.get('/api/v1/repositories/:id/snapshots', async (request) => {
    assertUuid(request.params.id, 'repository id');
    const { limit, cursor } = request.query || {};
    return store.listRepositorySnapshots(request.params.id, { limit, cursor });
  });

  app.get('/api/v1/repositories/:id/snapshots/compare', async (request) => {
    assertUuid(request.params.id, 'repository id');
    const { base, target } = request.query || {};
    assertUuid(base, 'base snapshot id');
    assertUuid(target, 'target snapshot id');
    const [baseData, targetData] = await Promise.all([
      store.getSnapshotGraphData(base),
      store.getSnapshotGraphData(target)
    ]);
    if (
      baseData.snapshot.repositoryId !== request.params.id ||
      targetData.snapshot.repositoryId !== request.params.id
    ) {
      throw badRequest('Both snapshots must belong to the requested repository');
    }
    return compareSnapshots(baseData, targetData);
  });

  app.get('/api/v1/snapshots/:id', async (request) => {
    assertUuid(request.params.id, 'snapshot id');
    const details = await store.getSnapshotDetails(request.params.id);
    return {
      ...details,
      advisoryNote: ADVISORY_DISCLAIMER
    };
  });

  app.get('/api/v1/snapshots/:id/files', async (request) => {
    assertUuid(request.params.id, 'snapshot id');
    const { limit, cursor, q, testsOnly } = request.query || {};
    return store.listSnapshotFiles(request.params.id, {
      limit,
      cursor,
      q: typeof q === 'string' && q.length > 0 ? q : null,
      testsOnly: testsOnly === 'true' || testsOnly === true
    });
  });

  app.get('/api/v1/snapshots/:id/issues', async (request) => {
    assertUuid(request.params.id, 'snapshot id');
    const { severity, limit, cursor } = request.query || {};
    if (severity && !ISSUE_SEVERITIES.includes(severity)) {
      throw badRequest(`severity must be one of: ${ISSUE_SEVERITIES.join(', ')}`);
    }
    return store.listSnapshotIssues(request.params.id, {
      severity: severity || null,
      limit,
      cursor
    });
  });

  app.get('/api/v1/snapshots/:id/graph', async (request) => {
    assertUuid(request.params.id, 'snapshot id');
    const { path: focusPath, depth = 2, maxNodes = 200 } = request.query || {};
    const safeMaxNodes = Math.min(Math.max(Number(maxNodes) || 200, 1), 1000);
    const data = await store.getSnapshotGraphData(request.params.id);
    return buildBoundedGraph({
      files: data.files,
      edges: data.edges,
      focusPath: typeof focusPath === 'string' && focusPath.length > 0 ? focusPath : null,
      depth: Number(depth),
      maxNodes: safeMaxNodes
    });
  });

  app.post('/api/v1/snapshots/:id/impact', async (request) => {
    assertUuid(request.params.id, 'snapshot id');
    const body = request.body || {};
    const data = await store.getSnapshotGraphData(request.params.id);
    return computeReverseImpact({
      snapshot: data.snapshot,
      files: data.files,
      edges: data.edges,
      issues: data.issues,
      changedFiles: body.changedFiles,
      maxTests: body.maxTests
    });
  });

  app.post('/api/v1/snapshots/:id/export-test-plan', async (request, reply) => {
    assertUuid(request.params.id, 'snapshot id');
    const body = request.body || {};
    const format = body.format || 'text';
    const data = await store.getSnapshotGraphData(request.params.id);
    const impactResult = computeReverseImpact({
      snapshot: data.snapshot,
      files: data.files,
      edges: data.edges,
      issues: data.issues,
      changedFiles: body.changedFiles,
      maxTests: body.maxTests
    });
    const exported = formatTestPlanExport({
      snapshot: data.snapshot,
      impactResult,
      format
    });
    return reply.header('content-type', exported.contentType).send(exported.body);
  });

  if (webDistDir) {
    app.get('/*', async (request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'API route not found',
            requestId: request.id
          }
        });
      }

      const rawPath = (request.url.split('?')[0] || '/').replace(/^\/+/, '');
      let decoded = rawPath;
      try {
        decoded = decodeURIComponent(rawPath);
      } catch {
        return reply.code(400).send({
          error: { code: 'BAD_REQUEST', message: 'Invalid URL encoding', requestId: request.id }
        });
      }

      if (decoded.includes('\0')) {
        return reply.code(400).send({
          error: { code: 'BAD_REQUEST', message: 'Invalid path', requestId: request.id }
        });
      }

      const candidate = path.resolve(webDistDir, decoded || 'index.html');
      const isInside =
        candidate === webDistDir || candidate.startsWith(webDistDir + path.sep);
      if (!isInside) {
        return reply.code(403).send({
          error: { code: 'FORBIDDEN', message: 'Path traversal rejected', requestId: request.id }
        });
      }

      let targetFile = candidate;
      let isAsset = false;
      try {
        const stat = await fs.stat(targetFile);
        if (stat.isDirectory()) {
          targetFile = path.join(webDistDir, 'index.html');
        } else {
          isAsset = decoded.startsWith('assets/');
        }
      } catch {
        // SPA fallback for client-side routes (only when not requesting a specific missing asset file)
        if (decoded.startsWith('assets/')) {
          return reply.code(404).send({
            error: { code: 'NOT_FOUND', message: 'Asset not found', requestId: request.id }
          });
        }
        targetFile = path.join(webDistDir, 'index.html');
      }

      const ext = path.extname(targetFile).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const body = await fs.readFile(targetFile);
      reply.header(
        'Cache-Control',
        isAsset ? 'public, max-age=31536000, immutable' : 'no-cache'
      );
      return reply.type(contentType).send(body);
    });
  }

  return app;
}
