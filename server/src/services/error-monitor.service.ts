import { createHash } from 'node:crypto';
import { stableLogCode } from '../config/logger';
import { currentRequestId } from '../middleware/request-id.middleware';
import { recordErrorMetric } from './metrics.service';

const MAX_RECENT = 1024;
const ERROR_NAMES = new Set(['Error', 'ApiError', 'TypeError', 'RangeError', 'SyntaxError', 'MongoServerError', 'ValidationError']);
const METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

export interface CapturedError {
  at: string;
  requestId?: string;
  name: string;
  code?: string;
  status: number;
  method?: string;
  route?: string;
  message: string;
  stack?: string;
}

const recent: CapturedError[] = [];

export function captureError(error: unknown, context: {
  status: number;
  code?: string;
  method?: string;
  route?: string;
  requestId?: string;
}): void {
  const err = error instanceof Error ? error : undefined;
  const name = err && ERROR_NAMES.has(err.name) ? err.name : 'Error';
  const code = stableLogCode(context.code);
  const requestId = context.requestId ?? currentRequestId();
  const frames = context.status >= 500 ? err?.stack?.split('\n', 24).filter(line => /^\s+at /.test(line)) : undefined;
  const route = context.route && /^[\w/:.-]{1,160}$/.test(context.route) ? context.route : undefined;
  recent.push({
    at: new Date().toISOString(),
    requestId,
    name,
    code,
    status: context.status,
    method: context.method && METHODS.has(context.method) ? context.method : undefined,
    route,
    message: context.status >= 500 ? '服务处理失败' : '请求未通过',
    ...(frames?.length ? { stack: `sha256:${createHash('sha256').update(frames.join('\n')).digest('hex')} frames=${frames.length}` } : {}),
  });
  if (recent.length > MAX_RECENT) recent.shift();
  if (context.status >= 500) recordErrorMetric(code ?? name);
}

export function recentErrors(requestId?: string): CapturedError[] {
  if (requestId) return recent.filter(item => item.requestId === requestId).reverse();
  return recent.slice(-100).reverse();
}
