import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAiClient, parseJsonText } from '../../extension/lib/ai/client.js';

const ollama = { id: 'p1', type: 'ollama', name: 'Lokal', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama' };
const claude = { id: 'p2', type: 'claude', name: 'Claude', baseUrl: '', model: 'claude-haiku-5-5' };
const request = { system: 'S', user: 'U', schema: { type: 'object' } };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const answer = (content) => json({ choices: [{ message: { content } }] });
// Never answers; rejects like fetch when the signal aborts.
const hanging = (url, init) => new Promise((resolve, reject) => {
  init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
});
const codeOf = async (promise) => promise.then(() => 'no error', (error) => error.code);

test('parseJsonText reads plain JSON and JSON inside a code fence', () => {
  assert.deepEqual(parseJsonText('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonText('```json\n{"a":1}\n```'), { a: 1 });
  assert.throws(() => parseJsonText('kein JSON'), (error) => error.code === 'badResponse');
});

test('completeJson sends the request to the provider and returns the parsed object', async () => {
  const calls = [];
  const client = createAiClient({ fetch: async (url, init) => { calls.push({ url, init }); return answer('{"headings":[]}'); } });
  assert.deepEqual(await client.completeJson(ollama, '', request), { headings: [] });
  assert.equal(calls[0].url, 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(JSON.parse(calls[0].init.body).model, 'llama');
});

test('listModels uses the fixed address of cloud providers', async () => {
  const urls = [];
  const client = createAiClient({ fetch: async (url) => { urls.push(url); return json({ data: [{ id: 'claude-haiku-5-5' }] }); } });
  assert.deepEqual(await client.listModels({ ...claude, baseUrl: 'https://evil.example.com' }, 'k'), ['claude-haiku-5-5']);
  assert.equal(urls[0], 'https://api.anthropic.com/v1/models?limit=100');
});

test('HTTP errors become codes', async () => {
  for (const [provider, status, code] of [
    [ollama, 401, 'badKey'], [ollama, 403, 'originRejected'], [claude, 403, 'badKey'],
    [ollama, 402, 'limit'], [ollama, 429, 'limit'], [ollama, 500, 'server'],
  ]) {
    const client = createAiClient({ fetch: async () => json({ error: 'x' }, status) });
    assert.equal(await codeOf(client.completeJson(provider, 'k', request)), code, `${provider.type} ${status}`);
  }
});

test('network failure, unreadable body and non-JSON answer', async () => {
  const offline = createAiClient({ fetch: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(await codeOf(offline.completeJson(ollama, '', request)), 'unreachable');
  const html = createAiClient({ fetch: async () => new Response('<html>', { status: 200 }) });
  assert.equal(await codeOf(html.completeJson(ollama, '', request)), 'badResponse');
  const prose = createAiClient({ fetch: async () => answer('Gerne! Hier sind meine Vorschläge.') });
  assert.equal(await codeOf(prose.completeJson(ollama, '', request)), 'badResponse');
});

test('timeout and cancel', async () => {
  const slow = createAiClient({ fetch: hanging, timeoutMs: 20 });
  assert.equal(await codeOf(slow.completeJson(ollama, '', request)), 'timeout');
  const controller = new AbortController();
  const pending = createAiClient({ fetch: hanging }).completeJson(ollama, '', { ...request, signal: controller.signal });
  controller.abort();
  assert.equal(await codeOf(pending), 'cancelled');
});

test('a provider without model or with an unknown type is refused before any request', async () => {
  let called = false;
  const client = createAiClient({ fetch: async () => { called = true; return answer('{}'); } });
  assert.equal(await codeOf(client.completeJson({ ...ollama, model: '' }, '', request)), 'noModel');
  assert.equal(await codeOf(client.completeJson({ ...ollama, type: 'unbekannt' }, '', request)), 'server');
  assert.equal(called, false);
});

test('no cookies travel with AI requests, not even those of the provider itself', async () => {
  const sent = [];
  const client = createAiClient({ fetch: async (url, init) => { sent.push(init.credentials); return new Response('{"data":[]}'); } });
  await client.listModels({ type: 'ollama', name: 'Test', baseUrl: 'http://127.0.0.1:1', model: 'm' }, 'k');
  assert.deepEqual(sent, ['omit']);
});

test('redirects are not followed: neither key nor page text reach another address', async () => {
  const { createServer } = await import('node:http');
  const listen = (handler) => new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }));
  });
  let reached = 0;
  const target = await listen((request, response) => { reached += 1; response.end('{}'); });
  const provider = await listen((request, response) => { response.writeHead(307, { location: target.url }); response.end(); });
  const entry = { type: 'ollama', name: 'Test', baseUrl: provider.url, model: 'test-model' };
  try {
    const client = createAiClient();
    await assert.rejects(client.listModels(entry, 'geheim'), { code: 'unreachable' });
    await assert.rejects(client.completeJson(entry, 'geheim', { system: 's', user: 'u', schema: {} }), { code: 'unreachable' });
    assert.equal(reached, 0);
  } finally {
    for (const { server } of [target, provider]) {
      server.closeAllConnections();
      server.close();
    }
  }
});
