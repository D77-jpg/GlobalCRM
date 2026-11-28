import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

const requestContext = new AsyncLocalStorage<{ id: string; startedAt: number }>();

export function currentRequestId(): string | undefined {
  return requestContext.getStore()?.id;
}

export function currentRequestDuration(): number | undefined {
  const startedAt = requestContext.getStore()?.startedAt;
  return startedAt === undefined ? undefined : performance.now() - startedAt;
}

/**
 * Attach a server-generated request id to every API request. The id is
 * returned to the client and included in audit records / error responses.
 */
export const requestIdMiddleware: RequestHandler = (_req, res, next) => {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  requestContext.run({ id: requestId, startedAt: performance.now() }, next);
};

export default requestIdMiddleware;
