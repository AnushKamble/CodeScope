import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app.js';

describe('API static web serving for unified deployment', () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it('serves built web assets, SPA fallback, and keeps strict CSP on /api/v1/*', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'codescope-web-dist-'));
    cleanups.push(() => fs.rm(tmpDir, { recursive: true, force: true }));

    await fs.mkdir(path.join(tmpDir, 'assets'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'index.html'), '<!doctype html><html><body>CodeScope</body></html>');
    await fs.writeFile(path.join(tmpDir, 'assets', 'app.js'), 'console.log("ok");');

    const store = {
      async ping() {
        return true;
      }
    };
    const app = buildApp({ store, webDistDir: tmpDir });
    cleanups.push(() => app.close());

    const apiRes = await app.inject({ method: 'GET', url: '/api/v1/health' });
    expect(apiRes.statusCode).toBe(200);
    expect(apiRes.headers['content-security-policy']).toBe("default-src 'none'; frame-ancestors 'none'");

    const rootRes = await app.inject({ method: 'GET', url: '/' });
    expect(rootRes.statusCode).toBe(200);
    expect(rootRes.headers['content-type']).toContain('text/html');
    expect(rootRes.headers['content-security-policy']).toContain("script-src 'self'");
    expect(rootRes.body).toContain('CodeScope');

    const spaRes = await app.inject({ method: 'GET', url: '/repositories/123/graph' });
    expect(spaRes.statusCode).toBe(200);
    expect(spaRes.body).toContain('CodeScope');

    const assetRes = await app.inject({ method: 'GET', url: '/assets/app.js' });
    expect(assetRes.statusCode).toBe(200);
    expect(assetRes.headers['content-type']).toContain('application/javascript');
    expect(assetRes.headers['cache-control']).toContain('immutable');

    const missingAssetRes = await app.inject({ method: 'GET', url: '/assets/missing.js' });
    expect(missingAssetRes.statusCode).toBe(404);

    const traversalRes = await app.inject({ method: 'GET', url: '/..%2fpackage.json' });
    expect(traversalRes.statusCode).toBe(403);
  });
});
