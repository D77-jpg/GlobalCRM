import { appendFileSync, statSync, renameSync, rmSync, lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import env from './env';
import { currentRequestId } from '../middleware/request-id.middleware';

type Level = 'debug' | 'info' | 'warn' | 'error';
const windowMs = 1000;
const maxEventsPerWindow = 100;
const maxLineBytes = 1024;
const fileLimitBytes = 2_097_152;
let windowAt = Date.now();
let written = 0;
let suppressed = 0;
let priorityWritten = 0;

const logCodes = new Set([
  'BAD_REQUEST','UNAUTHORIZED','FORBIDDEN_SCOPE','PROJECT_MISMATCH','PAYLOAD_TOO_LARGE','MAIL_SEND_FAILED',
  'PDF_UNAVAILABLE','IMPORT_FAILED','VALIDATION_ERROR','FORBIDDEN','NOT_FOUND','CONFLICT',
  'INTERNAL_ERROR','RATE_LIMITED','OPENAI_TIMEOUT','OPENAI_UNREACHABLE','OPENAI_CIRCUIT_OPEN','OPENAI_CAPACITY',
  'OPENAI_NOT_CONFIGURED','OPENAI_INVALID_RESPONSE','OPENAI_INVALID_STRUCTURED_OUTPUT','OPENAI_INCOMPLETE_RESPONSE','OPENAI_RESPONSE_LIMIT','OPENAI_HTTP_400',
  'OPENAI_HTTP_401','OPENAI_HTTP_403','OPENAI_HTTP_404','OPENAI_HTTP_429','OPENAI_HTTP_500','OPENAI_HTTP_502',
  'OPENAI_HTTP_503','OPENAI_HTTP_504','TASK_WORKFLOW_LIMIT','TASK_BUDGET_EXCEEDED','TASK_INPUT_CHANGED','AGENT_RUNTIME_ERROR',
  'cancelled','timeout','index_stale','retrieval_failed',
]);

const numericFields = [
  'status', 'statusCode', 'durationMs', 'elapsedMs', 'attempt', 'attempts', 'count', 'total', 'done', 'inputTokens', 'outputTokens',
];

export function stableLogCode(code: unknown): string | undefined {
  return typeof code === 'string' && logCodes.has(code) ? code : undefined;
}

export function logStatus() {
  return { windowMs, maxEventsPerWindow, maxLineBytes, written, suppressed, priorityWritten, privateText: false, fileLimitBytes, fileCopies: 3 };
}

function writeLogFile(line: string, location: string): void {
  try {
    const file = resolve(location);
    for (const path of [file, file + '.1', file + '.2']) {
      try {
        if (lstatSync(path).isSymbolicLink()) return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return;
      }
    }
    let size = 0;
    try { size = statSync(file).size; } catch { /* First write creates the log. */ }
    if (size + Buffer.byteLength(line) + 1 > fileLimitBytes) {
      rmSync(file + '.2', { force: true });
      try { renameSync(file + '.1', file + '.2'); } catch { /* No older copy. */ }
      try { renameSync(file, file + '.1'); } catch { /* Console remains available. */ }
    }
    appendFileSync(file, line + '\n', { mode: 0o600 });
  } catch { /* Console remains available. */ }
}

export function safeLog(level: Level, scope: string, meta?: unknown): void {
  if (level === 'debug' && env.isProd) return;
  if (level === 'warn' || level === 'error') {
    priorityWritten++;
  } else {
    if (Date.now() - windowAt >= windowMs) {
      windowAt = Date.now();
      written = 0;
    }
    if (written >= maxEventsPerWindow) {
      suppressed++;
      return;
    }
    written++;
  }

  const record = meta && typeof meta === 'object' ? meta as Record<string, unknown> : {};
  const numeric: Record<string, number> = {};
  for (const key of numericFields) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) numeric[key] = value;
  }
  const explicitId = record.requestId;
  const requestId = typeof explicitId === 'string' && /^[a-f0-9-]{36}$/.test(explicitId) ? explicitId : currentRequestId();

  // Allow-listed fields only. Caller input, raw paths and free-form messages stay out of both sinks.
  const line = JSON.stringify({
    at: new Date().toISOString(),
    level,
    scope: /^[a-zA-Z0-9_-]{1,48}$/.test(scope) ? scope : 'service',
    event: 'service_' + level,
    requestId,
    code: stableLogCode(record.code),
    ...numeric,
  });
  if (process.env.CRM_LOG_FILE) writeLogFile(line, process.env.CRM_LOG_FILE);
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line.slice(0, maxLineBytes));
}

export const createLogger = (scope: string) => ({
  debug: (_msg: string, meta?: unknown) => safeLog('debug', scope, meta),
  info: (_msg: string, meta?: unknown) => safeLog('info', scope, meta),
  warn: (_msg: string, meta?: unknown) => safeLog('warn', scope, meta),
  error: (_msg: string, meta?: unknown) => safeLog('error', scope, meta),
});

export const logger = createLogger('app');
export default logger;
