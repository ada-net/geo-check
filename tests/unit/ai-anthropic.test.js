import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelsRequest, parseModels, completionRequest, parseCompletion } from '../../extension/lib/ai/anthropic.js';

const BROWSER_HEADERS = {
  'content-type': 'application/json',
  'x-api-key': 'k',
  'anthropic-version': '2026-10-21',
  'anthropic-dangerous-direct-browser-access': 'true',
};

test('models request uses the Claude headers', () => {
  const { url, init } = modelsRequest('https://api.anthropic.com/v1', 'k');
  assert.equal(url, 'https://api.anthropic.com/v1/models?limit=100');
  assert.deepEqual(init, { method: 'GET', headers: BROWSER_HEADERS });
});

test('parseModels keeps the order of the API (newest first)', () => {
  assert.deepEqual(parseModels({ data: [{ id: 'claude-opus-5-5' }, { id: 'claude-haiku-5-5' }, {}] }), ['claude-opus-5-5', 'claude-haiku-5-5']);
});

test('completion request: system, user message, JSON schema output, no sampling or effort', () => {
  const schema = { type: 'object', additionalProperties: false, properties: {}, required: [] };
  const { url, init } = completionRequest('https://api.anthropic.com/v1', 'k', { model: 'claude-haiku-5-5', system: 'SYS', user: 'USER', schema });
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.deepEqual(init.headers, BROWSER_HEADERS);
  assert.deepEqual(JSON.parse(init.body), {
    model: 'claude-haiku-5-5',
    max_tokens: 16000,
    system: 'SYS',
    messages: [{ role: 'user', content: 'USER' }],
    output_config: { format: { type: 'json_schema', schema } },
  });
});

test('parseCompletion joins the text blocks and skips thinking blocks', () => {
  const body = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] };
  assert.equal(parseCompletion(body), '{"a":1}');
});

test('a refusal or an empty answer is a badResponse', () => {
  assert.throws(() => parseCompletion({ stop_reason: 'refusal', content: [{ type: 'text', text: '{}' }] }), (error) => error.code === 'badResponse');
  assert.throws(() => parseCompletion({ stop_reason: 'end_turn', content: [] }), (error) => error.code === 'badResponse');
});
