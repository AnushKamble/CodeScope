import Fastify from 'fastify';
import crypto from 'node:crypto';
import { PARSER_VERSION } from '@patchwork/contracts';

export function buildApp(options = {}) {
  const app = Fastify({
    logger: options.logger ?? false,
    genReqId: () => crypto.randomUUID()
  });

  app.setErrorHandler((err, request, reply) => {
    const statusCode = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    const code = statusCode >= 500 ? 'INTERNAL_ERROR' : (err.code || 'BAD_REQUEST');
    const message = statusCode >= 500 ? 'Internal server error' : err.message;
    reply.code(statusCode).send({
      error: {
        code,
        message,
        requestId: request.id
      }
    });
  });

  app.get('/api/v1/health', async () => ({
    status: 'ok',
    service: 'patchwork-api',
    parserVersion: PARSER_VERSION
  }));

  return app;
}
