import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

describe('@patchwork/api routes & error envelope', () => {
  it('returns ok status on GET /api/v1/health when store is healthy', async () => {
    const app = buildApp({
      store: {
        healthCheck: async () => true
      }
    });
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/health'
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'ok',
      service: 'patchwork-api',
      parserVersion: '1.0.0-ts-ast',
      db: 'ok'
    });
    await app.close();
  });

  it('validates repository name and UUID params with safe error envelope', async () => {
    const app = buildApp({ store: {} });

    const badRepo = await app.inject({
      method: 'POST',
      url: '/api/v1/repositories',
      payload: { name: '   ' }
    });
    expect(badRepo.statusCode).toBe(400);
    expect(badRepo.json().error.code).toBe('INVALID_REQUEST');
    expect(badRepo.json().error.requestId).toBeTruthy();

    const badUuid = await app.inject({
      method: 'GET',
      url: '/api/v1/snapshots/not-a-uuid'
    });
    expect(badUuid.statusCode).toBe(400);
    expect(badUuid.json().error.code).toBe('INVALID_REQUEST');

    await app.close();
  });

  it('sanitizes unexpected 500 errors without leaking internal details', async () => {
    const app = buildApp({
      store: {
        createRepository: async () => {
          throw new Error('secret connection string postgres://user:pass@host/db');
        }
      }
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/repositories',
      payload: { name: 'demo' }
    });
    expect(res.statusCode).toBe(500);
    expect(res.json().error.code).toBe('INTERNAL_ERROR');
    expect(res.json().error.message).toBe('Internal server error');
    expect(JSON.stringify(res.json())).not.toContain('postgres://');

    await app.close();
  });
});
