import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from '../../extension/checks/index.js';
import { makeData } from './helpers.js';

test('runs all five checks in a fixed order', () => {
  const results = runChecks(makeData());
  assert.deepEqual(results.map((r) => r.id), ['headings', 'javascript', 'crawler', 'structured', 'trust']);
  for (const result of results) assert.ok(Array.isArray(result.findings));
});

test('a failing check does not stop the others', () => {
  const results = runChecks(makeData(), [
    { id: 'boom', run: () => { throw new Error('kaputt'); } },
    { id: 'fine', run: () => ({ status: 'ok', findings: [], data: null }) },
  ]);
  assert.equal(results[0].status, 'error');
  assert.equal(results[0].findings[0].code, 'check_error');
  assert.deepEqual(results[0].findings[0].params, ['kaputt']);
  assert.equal(results[1].status, 'ok');
});

test('non-Error throws still give a readable message', () => {
  const results = runChecks(makeData(), [
    { id: 'string', run: () => { throw 'kaputt'; } },
    { id: 'null', run: () => { throw null; } },
  ]);
  assert.deepEqual(results[0].findings[0].params, ['kaputt']);
  assert.equal(results[1].status, 'error');
  assert.equal(results[1].findings[0].code, 'check_error');
});

test('a result without findings array becomes an error', () => {
  const results = runChecks(makeData(), [
    { id: 'empty', run: () => ({ status: 'ok' }) },
    { id: 'nothing', run: () => undefined },
  ]);
  for (const result of results) {
    assert.equal(result.status, 'error');
    assert.equal(result.findings[0].code, 'check_error');
  }
});
