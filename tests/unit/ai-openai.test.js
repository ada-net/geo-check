import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelsRequest, parseModels, completionRequest, parseCompletion } from '../../extension/lib/ai/openai-compatible.js';

test('models request sends the key as Bearer token only when there is one', () => {
  const withKey = modelsRequest('https://api.mistral.ai/v1', 'abc');
  assert.equal(withKey.url, 'https://api.mistral.ai/v1/models');
  assert.equal(withKey.init.method, 'GET');
  assert.equal(withKey.init.headers.authorization, 'Bearer abc');
  const withoutKey = modelsRequest('http://localhost:11434/v1', '');
  assert.equal(withoutKey.init.headers.authorization, undefined);
});

test('parseModels returns sorted ids and ignores junk', () => {
  assert.deepEqual(parseModels({ data: [{ id: 'b' }, { id: 'a' }, { name: 'x' }, null] }), ['a', 'b']);
  assert.deepEqual(parseModels({}), []);
});

test('completion request: system text with schema, user text, JSON answer format', () => {
  const schema = { type: 'object' };
  const { url, init } = completionRequest('http://localhost:11434/v1', '', { model: 'llama', system: 'SYS', user: 'USER', schema });
  assert.equal(url, 'http://localhost:11434/v1/chat/completions');
  assert.equal(init.method, 'POST');
  const body = JSON.parse(init.body);
  assert.equal(body.model, 'llama');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /^SYS\n\nJSON schema of the answer:\n\{"type":"object"\}$/);
  assert.deepEqual(body.messages[1], { role: 'user', content: 'USER' });
});

test('parseCompletion returns the text of the first choice or fails with badResponse', () => {
  assert.equal(parseCompletion({ choices: [{ message: { content: '{"a":1}' } }] }), '{"a":1}');
  assert.throws(() => parseCompletion({ choices: [] }), (error) => error.code === 'badResponse');
  assert.throws(() => parseCompletion({ choices: [{ message: { content: '  ' } }] }), (error) => error.code === 'badResponse');
});

test('parseCompletion reads the text parts of a reasoning model and leaves out its thoughts', () => {
  const answer = (content) => parseCompletion({ choices: [{ message: { content } }] });
  const thinking = { type: 'thinking', thinking: [{ type: 'text', text: 'Hm, {vielleicht}' }] };
  assert.equal(answer([thinking, { type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }]), '{"a":1}');
  assert.throws(() => answer([thinking]), (error) => error.code === 'badResponse');
  assert.throws(() => answer([null, { type: 'text' }]), (error) => error.code === 'badResponse');
});

test('Mistral Large is asked to think briefly; other models and servers do not get the parameter', () => {
  const effort = (baseUrl, model) => JSON.parse(completionRequest(baseUrl, '', { model, system: 'S', user: 'U', schema: {} }).init.body).reasoning_effort;
  assert.equal(effort('https://api.mistral.ai/v1', 'mistral-large-latest'), 'low');
  assert.equal(effort('https://api.mistral.ai/v1', 'mistral-large-4-0'), 'low');
  assert.equal(effort('https://api.mistral.ai/v1', 'mistral-large-2512'), undefined);
  assert.equal(effort('https://api.mistral.ai/v1', 'mistral-small-latest'), undefined);
  assert.equal(effort('http://localhost:11434/v1', 'mistral-large-latest'), undefined);
});
