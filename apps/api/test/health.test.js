import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

describe('@patchwork/api health', () => {
  it('returns ok status on GET /api/v1/health', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/health'
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'ok',
      service: 'patchwork-api',
      parserVersion: '1.0.0-ts-ast'
    });
    await app.close();
  });
});
