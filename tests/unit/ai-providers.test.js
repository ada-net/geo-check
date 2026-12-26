import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROVIDER_TYPES, baseUrlFor, normalizeBaseUrl, originPattern, preferredModel, isUnencrypted } from '../../extension/lib/ai/providers.js';
import { AiError, errorForStatus, errorMessage, ERROR_KEYS } from '../../extension/lib/ai/errors.js';

test('http is unencrypted unless the server runs on this computer', () => {
  for (const url of ['http://192.168.1.20:11434/v1', 'http://ki.example.com', 'http://localhost.example.com', 'http://127.example.com']) assert.equal(isUnencrypted(url), true, url);
  for (const url of ['https://ki.example.com', 'http://localhost:11434/v1', 'http://127.0.0.1:11434', 'http://[::1]:11434', 'http://ki.localhost', null]) assert.equal(isUnencrypted(url), false, String(url));
});

test('cloud providers use their fixed address, Ollama the stored one', () => {
  assert.equal(baseUrlFor({ type: 'claude', baseUrl: 'https://evil.example.com' }), 'https://api.anthropic.com/v1');
  assert.equal(baseUrlFor({ type: 'gemini', baseUrl: '' }), 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(baseUrlFor({ type: 'ollama', baseUrl: 'http://127.0.0.1:8080/v1' }), 'http://127.0.0.1:8080/v1');
  assert.deepEqual(Object.keys(PROVIDER_TYPES), ['claude', 'openai', 'gemini', 'mistral', 'ollama']);
  assert.equal(PROVIDER_TYPES.ollama.needsKey, false);
  assert.equal(PROVIDER_TYPES.claude.adapter, 'anthropic');
  assert.equal(PROVIDER_TYPES.mistral.adapter, 'openai');
});

test('normalizeBaseUrl accepts http(s) only and drops slash, query and fragment', () => {
  assert.equal(normalizeBaseUrl('http://127.0.0.1:8080/v1/'), 'http://127.0.0.1:8080/v1');
  assert.equal(normalizeBaseUrl('  https://example.com  '), 'https://example.com');
  assert.equal(normalizeBaseUrl('http://localhost:11434/v1?x=1#y'), 'http://localhost:11434/v1');
  assert.equal(normalizeBaseUrl('ftp://example.com'), null);
  assert.equal(normalizeBaseUrl('keine adresse'), null);
});

test('originPattern keeps scheme, host and port', () => {
  assert.equal(originPattern('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080/*');
  assert.equal(originPattern('https://api.anthropic.com/v1'), 'https://api.anthropic.com/*');
});

test('preferredModel picks a Haiku model for Claude, otherwise the first one', () => {
  assert.equal(preferredModel('claude', ['claude-opus-5-5', 'claude-haiku-5-5']), 'claude-haiku-5-5');
  assert.equal(preferredModel('claude', ['claude-opus-5-5']), 'claude-opus-5-5');
  assert.equal(preferredModel('mistral', ['codestral-latest', 'mistral-small-latest']), 'mistral-small-latest');
  assert.equal(preferredModel('mistral', ['codestral-latest']), '');
  assert.equal(preferredModel('ollama', ['b', 'a']), 'b');
  assert.equal(preferredModel('openai', []), '');
});

test('errorForStatus maps HTTP status to codes; 403 means "origin rejected" only for Ollama', () => {
  assert.equal(errorForStatus(401, 'claude').code, 'badKey');
  assert.equal(errorForStatus(403, 'claude').code, 'badKey');
  assert.equal(errorForStatus(403, 'ollama').code, 'originRejected');
  assert.equal(errorForStatus(401, 'ollama').code, 'badKey');
  assert.equal(errorForStatus(402, 'openai').code, 'limit');
  assert.equal(errorForStatus(429, 'openai').code, 'limit');
  const server = errorForStatus(500, 'mistral');
  assert.equal(server.code, 'server');
  assert.equal(server.status, 500);
  assert.ok(server instanceof AiError);
});

test('errorMessage fills in origin, name or status and never a key', () => {
  const t = (key, params = []) => `${key}|${params.join(',')}`;
  const provider = { type: 'ollama', name: 'Lokal', baseUrl: 'http://127.0.0.1:8080/v1' };
  assert.equal(errorMessage(t, new AiError('noPermission'), provider), 'ui_aiErr_noPermission|http://127.0.0.1:8080');
  assert.equal(errorMessage(t, new AiError('unreachable'), provider), 'ui_aiErr_unreachable|Lokal');
  assert.equal(errorMessage(t, new AiError('server', { status: 502 }), provider), 'ui_aiErr_server|502');
  assert.equal(errorMessage(t, new Error('boom'), provider), 'ui_aiErr_server|–');
  assert.equal(errorMessage(t, new AiError('timeout'), provider), 'ui_aiErr_timeout|');
  assert.equal(ERROR_KEYS.cancelled, undefined);
});
