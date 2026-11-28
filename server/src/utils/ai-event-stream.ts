import type { Request, Response } from 'express';
import { ApiError } from './ApiError';

export type AiStage = 'retrieving' | 'generating' | 'verifying';
export interface AiProgress {
  signal: AbortSignal;
  stage(stage: AiStage): void;
  preview(text: string): void;
}

export function acceptsAiEvents(req: Request): boolean {
  return (req.get('accept') ?? '').split(',').some(value => value.trim() === 'text/event-stream');
}

export async function sendAiEvents<T>(res: Response, run: (progress: AiProgress) => Promise<T>) {
  const abort = new AbortController();
  const disconnected = () => abort.abort();
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, no-transform',
    'X-Accel-Buffering': 'no',
  });
  res.once('close', disconnected);
  res.flushHeaders();
  const write = (event: object) => {
    if (!res.destroyed && !res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keepalive\n\n');
  }, 12_000).unref();
  const deadline = setTimeout(() => abort.abort(new Error('AI_STREAM_TIMEOUT')), 170_000).unref();
  const progress: AiProgress = {
    signal: abort.signal,
    stage: stage => { if (!abort.signal.aborted) write({ type: 'stage', stage }); },
    preview: text => {
      if (!abort.signal.aborted && res.writableLength < 64 * 1024) write({ type: 'preview', text: text.slice(0, 3000) });
    },
  };
  try {
    progress.stage('retrieving');
    const result = await run(progress);
    write({ type: 'result', result });
  } catch (error) {
    const status = error instanceof ApiError ? error.statusCode : 500;
    const message = error instanceof ApiError && status < 500 ? error.message : '生成未完成，请重试或继续人工编辑';
    write({ type: 'error', status, message });
  } finally {
    clearInterval(heartbeat);
    clearTimeout(deadline);
    res.removeListener('close', disconnected);
    if (!res.writableEnded) res.end();
  }
}
