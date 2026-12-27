import { ZodError } from 'zod';
import { ERROR_CODES } from '../../shared/schema.js';

const STATUS_BY_CODE: Record<string, number> = {
  [ERROR_CODES.INVALID_CREDENTIALS]: 401,
  [ERROR_CODES.LOCKED_OUT]: 423,
  [ERROR_CODES.UNAUTHORIZED]: 401,
  [ERROR_CODES.FORBIDDEN]: 403,
  [ERROR_CODES.PIN_CHANGE_REQUIRED]: 403,
  [ERROR_CODES.NOT_FOUND]: 404,
  [ERROR_CODES.ALREADY_CLOCKED_IN]: 409,
  [ERROR_CODES.NOT_CLOCKED_IN]: 409,
  [ERROR_CODES.ENTRY_OVERLAP]: 409,
  [ERROR_CODES.CONFLICT]: 409,
  [ERROR_CODES.LAST_ADMIN]: 409,
  [ERROR_CODES.VALIDATION_FAILED]: 400,
  [ERROR_CODES.TOO_MANY_REQUESTS]: 429,
  [ERROR_CODES.INTERNAL_ERROR]: 500,
};

/**
 * Installs the uniform error envelope + request id handling.
 *
 * Applied directly on the root Fastify instance (not via `register`) so the
 * handler covers every route plugin — Fastify's encapsulation would otherwise
 * keep a registered handler out of sibling route scopes.
 */
export function installErrors(fastify: any): void {
  fastify.setErrorHandler(
    (
      error: Error & { code?: string; details?: unknown; statusCode?: number; validation?: boolean },
      request: any,
      reply: any,
    ) => {
      const requestId = request.id;

      if (error instanceof ZodError) {
        return reply.status(400).send({
          error: { code: ERROR_CODES.VALIDATION_FAILED, message: 'Invalid request', details: error.issues },
          requestId,
        });
      }

      if (error.code && error.code in STATUS_BY_CODE) {
        const status = STATUS_BY_CODE[error.code] ?? 400;
        if (status >= 500) {
          fastify.log.error({ err: error, reqId: requestId }, 'internal error');
        }
        return reply.status(status).send({
          error: { code: error.code, message: error.message, details: error.details },
          requestId,
        });
      }

      if (error.statusCode === 400 || error.validation) {
        return reply.status(400).send({
          error: { code: ERROR_CODES.VALIDATION_FAILED, message: 'Invalid request', details: error.message },
          requestId,
        });
      }

      fastify.log.error({ err: error, reqId: requestId }, 'unhandled error');
      return reply.status(500).send({
        error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' },
        requestId,
      });
    },
  );

  fastify.setNotFoundHandler((request: any, reply: any) => {
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: 'Route not found' },
      requestId: request.id,
    });
  });
}

export default installErrors;
