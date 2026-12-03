import { AgentProviderError } from './provider';

interface ChatCall {
  index: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

interface StreamEvent {
  type?: string;
  delta?: string;
  response?: Record<string, unknown>;
  usage?: unknown;
  choices?: { index: number; delta?: { content?: string; tool_calls?: ChatCall[] }; finish_reason?: string }[];
}

/** Collect the terminal response for existing callers while emitting actual model text as it arrives. */
export function createModelSseCollector(mode: 'responses' | 'chat', onText?: (text: string) => void) {
  const decoder = new TextDecoder();
  let pending = '';
  let data: string[] = [];
  let terminal: Record<string, unknown> | undefined;
  let content = '';
  let usage: unknown;
  let finishReason: string | undefined;
  const calls = new Map<number, { id?: string; type: 'function'; function: { name: string; arguments: string } }>();

  function handleFrame() {
    if (!data.length) return;
    const body = data.join('\n');
    data = [];
    if (body === '[DONE]') {
      if (mode === 'chat' && finishReason) terminal = { choices: [{ message: { content, tool_calls: [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call) }, finish_reason: finishReason }], usage };
      return;
    }
    let event: StreamEvent;
    try { event = JSON.parse(body) as StreamEvent; } catch { throw new AgentProviderError('OPENAI_INVALID_RESPONSE'); }
    if (!event || typeof event !== 'object') throw new AgentProviderError('OPENAI_INVALID_RESPONSE');
    if (mode === 'responses') {
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') onText?.(event.delta);
      if (event.type === 'response.completed' || event.type === 'response.incomplete' || event.type === 'response.failed') terminal = event.response;
      if (event.type === 'error') throw new AgentProviderError('OPENAI_STREAM_FAILED');
      return;
    }
    usage = event.usage ?? usage;
    const choice = event.choices?.find(row => row.index === 0);
    if (!choice) return;
    finishReason = choice.finish_reason || finishReason;
    if (typeof choice.delta?.content === 'string') {
      content += choice.delta.content;
      onText?.(choice.delta.content);
    }
    for (const part of choice.delta?.tool_calls ?? []) {
      if (!Number.isInteger(part.index) || part.index < 0 || part.index > 32) throw new AgentProviderError('OPENAI_INVALID_RESPONSE');
      const call = calls.get(part.index) ?? { type: 'function' as const, function: { name: '', arguments: '' } };
      if (part.id) call.id = part.id;
      call.function.name += part.function?.name ?? '';
      call.function.arguments += part.function?.arguments ?? '';
      calls.set(part.index, call);
    }
  }

  function readLines(text: string) {
    pending += text;
    let end = pending.indexOf('\n');
    while (end !== -1) {
      const line = pending.slice(0, end).replace(/\r$/, '');
      pending = pending.slice(end + 1);
      if (!line) handleFrame();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      end = pending.indexOf('\n');
    }
  }

  return {
    write: (bytes: Uint8Array) => readLines(decoder.decode(bytes, { stream: true })),
    finish() {
      readLines(decoder.decode() + '\n\n');
      if (!terminal) throw new AgentProviderError('OPENAI_INCOMPLETE_RESPONSE');
      return JSON.stringify(terminal);
    },
  };
}
