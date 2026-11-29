import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

let memory: MongoMemoryServer;
let app: Server;
let gateway: Server;
let origin: string;
let gatewayOrigin: string;
let headers: Record<string, string>;
let upstreamRequests = 0;
let interrupted = 0;
const reply = 'Thank you for the details. Please share your final drawing.';

function localOrigin(server: Server) {
  return `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}`;
}

before(async () => {
  gateway = createServer(async (req, res) => {
    let raw = '';
    for await (const part of req) raw += part;
    const input = JSON.parse(raw) as { stream?: boolean; text?: unknown };
    const pricingReply = raw.includes('PRICING-CASE');
    const message = pricingReply ? 'The price is USD 9.91. ' : reply;
    const structured = input.text && raw.includes('workbench_multichannel_draft');
    const content = structured ? JSON.stringify({ subject: 'Product request', reply: message, reply_short: message }) : message;
    if (req.url?.endsWith('/compat/responses')) { res.writeHead(404).end('{}'); return; }
    if (req.url?.endsWith('/compat/chat/completions')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: 'Checking.', tool_calls: [{ index: 0, id: 'a', function: { name: 'get_customer', arguments: '{"id":' } }] } }] }) + '\r\n\r\n');
      res.write('data: ' + JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"example"}' } }] }, finish_reason: 'tool_calls' }] }) + '\r\n\r\n');
      res.end('data: [DONE]\r\n\r\n');
      return;
    }
    upstreamRequests++;
    const terminal = { status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: content }] }], usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 } };
    if (!input.stream) { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(terminal)); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.flushHeaders();
    const hold = raw.includes('TIMEOUT-CASE');
    res.on('close', () => { if (hold && !res.writableEnded) interrupted++; });
    const frame = (payload: object) => 'data: ' + JSON.stringify(payload) + '\n\n';
    const first = structured ? content.slice(0, content.indexOf('. ') + 2) : 'Thank you for the details. ';
    await delay(70);
    if (res.destroyed) return;
    const bytes = Buffer.from(frame({ type: 'response.output_text.delta', delta: first }));
    res.write(bytes.subarray(0, 25));
    res.write(bytes.subarray(25));
    if (hold) return;
    await delay(180);
    if (res.destroyed) return;
    res.write(frame({ type: 'response.output_text.delta', delta: content.slice(first.length) }));
    res.end(frame({ type: 'response.completed', response: terminal }));
  }).listen(0, '127.0.0.1');
  await once(gateway, 'listening');
  gatewayOrigin = localOrigin(gateway);
  Object.assign(process.env, {
    NODE_ENV: 'test', AI_PROVIDER: 'openai', OPENAI_API_KEY: 'fixture-only', OPENAI_MODEL: 'p32-fixture',
    OPENAI_BASE_URL: `${gatewayOrigin}/v1`, AI_ALLOWED_INTERNAL_ORIGINS: gatewayOrigin, CRM_EDITION: 'self_hosted',
    AI_REQUEST_TIMEOUT_MS: '1250', MAIL_TRANSPORT: 'mock', KNOWLEDGE_RETRIEVAL_MODE: 'keyword',
    JWT_SECRET: 'isolated-p32-fictional-test-key-does-not-leave-fixtures', ADMIN_PASSWORD: 'isolated-p32-fictional-test-password',
  });
  memory = await MongoMemoryServer.create();
  await mongoose.connect(memory.getUri('p32_fixture'));
  const { Organization, Project, User, hashPassword } = await import('../src/models');
  const org = await Organization.create({ name: 'Fictional Stream Org', slug: 'p32-stream' });
  const project = await Project.create({ organizationId: org._id, name: 'Stream evaluation', slug: 'p32', code: 'P32', companyName: 'Fictional only', mailProfileKey: 'default' });
  const password = 'fictional-stream-test-password';
  await User.create({ organizationId: org._id, username: 'p32-fixture', passwordHash: await hashPassword(password), role: 'admin', projectIds: [project._id] });
  const { createApp } = await import('../src/app');
  app = createApp().listen(0, '127.0.0.1');
  await once(app, 'listening');
  origin = `${localOrigin(app)}/api`;
  const login = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'p32-fixture', password }) });
  assert.equal(login.status, 200);
  const cookies = login.headers.getSetCookie().map(cookie => cookie.split(';')[0]);
  headers = { 'content-type': 'application/json', cookie: cookies.join('; '), 'x-project-id': project.id,
    'x-csrf-token': cookies.find(cookie => cookie.startsWith('cdlm_csrf='))!.slice('cdlm_csrf='.length) };
});

after(async () => {
  await Promise.all([app, gateway].filter(Boolean).map(server => {
    server.closeAllConnections();
    return new Promise<void>(resolve => server.close(() => resolve()));
  }));
  await mongoose.disconnect();
  await memory?.stop();
});

async function post(path: string, body: object, accept = 'application/json', signal?: AbortSignal) {
  return fetch(origin + path, { method: 'POST', headers: { ...headers, accept, 'accept-encoding': 'gzip' }, body: JSON.stringify(body), signal });
}

async function readEvents(response: Response, started: number, onPreview?: () => void) {
  assert.equal(response.status, 200, await (response.ok ? Promise.resolve('') : response.clone().text()));
  assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/);
  assert.equal(response.headers.get('content-encoding'), null);
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  const events: { type: string; text?: string; stage?: string; result?: any }[] = [];
  let buffer = '';
  let firstText = -1;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      let end = buffer.indexOf('\n\n');
      while (end >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (frame.startsWith('data: ')) {
          const event = JSON.parse(frame.slice(6));
          events.push(event);
          if (event.type === 'preview' && event.text?.trim() && firstText < 0) {
            firstText = performance.now() - started;
            onPreview?.();
          }
        }
        end = buffer.indexOf('\n\n');
      }
    }
  } finally { reader.releaseLock(); }
  return { events, firstText, elapsed: performance.now() - started };
}

test('only complete sentences of the top-level customer reply are previewed, including across escape boundaries', async () => {
  const { createReplyPreview } = await import('../src/services/workbench-reply-preview');
  const chunks: string[] = [];
  const feed = createReplyPreview(text => chunks.push(text));
  const json = '{"notes":[{"reply":"Internal."}],"summary":"quoted \\"reply\\"","reply":"Use 1.25 units.\\nThen verify \\u03b1.","later":"Internal."}';
  for (const char of json) feed(char);
  assert.equal(chunks.at(-1), 'Use 1.25 units.\nThen verify α.');
  assert(chunks.some(text => text.trimEnd() === 'Use 1.25 units.'));
  assert(chunks.every(text => !text.includes('Internal') && !text.endsWith('1.')));
});

test('HTTP Copilot streams actual reply sentences before the final three-version result', async () => {
  const path = '/workbench/draft-inquiry';
  const input = { inboundText: 'Could we send our new pouch drawing for review?' };
  const first = await readEvents(await post(path, input, 'text/event-stream'), performance.now());
  assert.ok(first.firstText >= 0);
  assert.equal(first.events[0]?.stage, 'retrieving');
  assert.ok(first.events.some(event => event.stage === 'verifying'));
  assert.equal(first.events.at(-1)?.result.drafts.B.body, reply);
  const legacy = await post(path, input);
  assert.equal(legacy.status, 200);
  assert.equal((await legacy.json() as any).data.drafts.B.body, reply);

  const begin = performance.now();
  const prohibited = await readEvents(await post(path, { inboundText: 'PRICING-CASE What is the price?' }, 'text/event-stream'), begin);
  assert.ok(prohibited.events.every(event => !event.text?.includes('9.91')));
  assert.doesNotMatch(prohibited.events.at(-1)?.result.drafts.B.body, /9\.91/);

  const measurements: number[] = [];
  for (let batch = 0; batch < 5; batch++) {
    const results = await Promise.all(Array.from({ length: 4 }, async () => {
      const start = performance.now();
      return readEvents(await post(path, input, 'text/event-stream'), start);
    }));
    for (const result of results) {
      assert.ok(result.firstText > 0 && result.firstText < result.elapsed);
      assert.equal(result.events.at(-1)?.result.drafts.B.body, reply);
      measurements.push(result.firstText);
    }
  }
  measurements.sort((a, b) => a - b);
  const p95 = measurements[Math.ceil(measurements.length * 0.95) - 1];
  assert.ok(p95 < 1500, `reply sentence fixture P95 ${p95} ms`);
  console.log(JSON.stringify({ scenario: 'Copilot first visible sentence', requests: measurements.length, concurrency: 4, p95Ms: Math.round(p95) }));
});

test('Agent concurrent stream first visible text and retry preserve exactly one chat turn', async () => {
  const created = await post('/agent/sessions', { context: { type: 'global' } });
  assert.equal(created.status, 201);
  const { data: session } = await created.json() as { data: { id: string } };
  const path = `/agent/sessions/${session.id}/messages`;
  const measurements: number[] = [];
  const input = { content: 'Say hello briefly.', idempotencyKey: randomUUID() };
  const before = upstreamRequests;
  for (let batch = 0; batch < 5; batch++) {
    const results = await Promise.all(Array.from({ length: 4 }, async (_, index) => {
      const body = batch === 0 && index === 0 ? input : { ...input, idempotencyKey: randomUUID() };
      const start = performance.now();
      return readEvents(await post(path, body, 'text/event-stream'), start);
    }));
    for (const result of results) {
      assert.ok(result.firstText > 0 && result.firstText < result.elapsed);
      assert.equal(result.events.at(-1)?.result.assistantMessage.content, reply);
      measurements.push(result.firstText);
    }
  }
  assert.equal(upstreamRequests - before, 20);
  const retry = await readEvents(await post(path, input, 'text/event-stream'), performance.now());
  assert.equal(retry.events.at(-1)?.result.idempotent, true);
  assert.equal(upstreamRequests - before, 20);
  measurements.sort((a, b) => a - b);
  const p95 = measurements[Math.ceil(measurements.length * 0.95) - 1];
  assert.ok(p95 < 1500, `first visible text fixture P95 ${p95} ms`);
  console.log(JSON.stringify({ scenario: 'Agent first visible text', requests: measurements.length, concurrency: 4, p95Ms: Math.round(p95) }));
});

test('timeout and client disconnect release model connections and keep manual quoting available', async () => {
  const started = performance.now();
  const input = { inboundText: 'TIMEOUT-CASE Could you review the final sample?' };
  const expired = await readEvents(await post('/workbench/draft-inquiry', input, 'text/event-stream'), started);
  assert.equal(expired.events.at(-1)?.result.usedAi, false);
  assert.equal(expired.events.at(-1)?.result.aiFallbackReason, 'OPENAI_TIMEOUT');

  const abort = new AbortController();
  const cancellation = await post('/workbench/draft-inquiry', input, 'text/event-stream', abort.signal);
  await assert.rejects(readEvents(cancellation, performance.now(), () => abort.abort()));
  await delay(150);
  assert.equal(interrupted, 2);
  const buyer = await post('/customers', { name: 'Fictional buyer', email: 'stream-manual@example.test' });
  assert.equal(buyer.status, 201);
  const { data } = await buyer.json() as { data: { id: string } };
  assert.equal((await post(`/customers/${data.id}/quotations`, { title: 'Manual quote', currency: 'USD', items: [{ productName: 'Fixture pouch', quantity: 500, unitPrice: 1.25 }] })).status, 201);
});

test('Chat Completions streaming preserves tool calls and positional chunks across the Responses fallback', async () => {
  const { OpenAIResponsesProvider } = await import('../src/services/agent/openai-provider');
  const provider = new OpenAIResponsesProvider({ apiKey: 'fixture-only', model: 'compat-fixture', baseUrl: `${gatewayOrigin}/compat`, timeoutMs: 1000 });
  const text: string[] = [];
  const turn = await provider.createTurn({ context: { type: 'global' }, instructions: 'Test only', input: [], tools: [], userPrompt: 'Test', safetyIdentifier: 'fixture',
    stream: { signal: new AbortController().signal, onText: delta => text.push(delta) } });
  assert.deepEqual(text, ['Checking.']);
  assert.deepEqual(turn.toolCalls, [{ callId: 'a', name: 'get_customer', arguments: '{"id":"example"}' }]);
});
