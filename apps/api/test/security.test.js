import { describe, expect, it } from 'vitest';
import { validateSnapshotFiles } from '@patchwork/contracts';
import { buildApp } from '../src/app.js';

describe('SECURITY.md matrix — API & path validation', () => {
  it('sets strict security headers on API responses', async () => {
    const app = buildApp({ store: { healthCheck: async () => true } });
    const res = await app.inject({ method: 'GET', url: '/api/v1/health' });

    expect(res.statusCode).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    await app.close();
  });

  it('rejects Unicode NFC/NFD collision paths', () => {
    const nfc = 'src/caf\u00e9.js';
    const nfd = 'src/cafe\u0301.js';
    expect(() =>
      validateSnapshotFiles([
        { path: nfc, content: 'export const a = 1;' },
        { path: nfd, content: 'export const b = 2;' }
      ])
    ).toThrow(/Duplicate normalized path/i);
  });

  it('rejects traversal and encoded separator payloads at API ingress', async () => {
    const app = buildApp({
      store: {
        createSnapshot: async (_repoId, input) => {
          validateSnapshotFiles(input.files);
          return {};
        }
      }
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/repositories/11111111-1111-4111-8111-111111111111/snapshots',
      payload: {
        files: [{ path: 'src/%2e%2e/secret.js', content: 'x' }]
      }
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('UNSAFE_PATH');

    await app.close();
  });
});
