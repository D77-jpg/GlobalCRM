import { http } from './api';

export type AiStage = 'retrieving' | 'generating' | 'verifying';
export type AiUpdate = { type: 'stage'; stage: AiStage } | { type: 'preview'; text: string };
type AiEvent<T> = AiUpdate | { type: 'result'; result: T } | { type: 'error'; message: string };

export const aiStageLabel: Record<AiStage, string> = {
  retrieving: '读取当前资料',
  generating: '生成回复',
  verifying: '核对事实与发送规则',
};

export async function postAiEvents<T>(url: string, body: unknown, onUpdate: (update: AiUpdate) => void, signal?: AbortSignal): Promise<T> {
  const response = await http.post<ReadableStream<Uint8Array>>(url, body, {
    adapter: 'fetch', responseType: 'stream', timeout: 180_000, signal, headers: { Accept: 'text/event-stream' },
  });
  if (!String(response.headers['content-type'] ?? '').includes('text/event-stream')) {
    const fallback = await new Response(response.data).json() as { success: boolean; data: T; error?: { message?: string } };
    if (!fallback.success) throw new Error(fallback.error?.message || '生成失败');
    return fallback.data;
  }

  const decoder = new TextDecoder();
  const reader = response.data.getReader();
  let pending = '';
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) throw new Error('连接在生成完成前中断，可重试或继续人工编辑');
      pending += decoder.decode(next.value, { stream: true });
      if (pending.length > 4 * 1024 ** 2) throw new Error('生成结果超过接收上限');
      let boundary = pending.indexOf('\n\n');
      while (boundary >= 0) {
        const frame = pending.slice(0, boundary);
        pending = pending.slice(boundary + 2);
        if (frame.startsWith('data: ')) {
          const event = JSON.parse(frame.slice(6)) as AiEvent<T>;
          if (event.type === 'result') return event.result;
          if (event.type === 'error') throw new Error(event.message);
          if (event.type === 'stage' || event.type === 'preview') onUpdate(event);
        }
        boundary = pending.indexOf('\n\n');
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
