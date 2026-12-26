import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkJavascript } from '../../extension/checks/javascript.js';
import { makeData, rawWith, codes } from './helpers.js';

const block = (id, text) => ({ id, tag: 'p', text });
const long = (word) => `${word} `.repeat(10).trim();

test('unavailable when the raw HTML could not be loaded', () => {
  const result = checkJavascript(makeData({ raw: rawWith({ ok: false, error: 'reason:timeout' }) }));
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(codes(result), ['js_unavailable']);
  assert.deepEqual(result.findings[0].params, ['reason:timeout']);
});

test('page without text', () => {
  assert.deepEqual(codes(checkJavascript(makeData())), ['js_noText']);
});

test('all text in raw HTML is ok', () => {
  const result = checkJavascript(makeData({
    blocks: [block('g1', long('alpha'))],
    raw: rawWith({ bodyText: long('alpha') }),
  }));
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.findings[0].params, ['100']);
});

test('JavaScript-only blocks are listed, 50 percent is a hint', () => {
  const result = checkJavascript(makeData({
    blocks: [block('g1', long('alpha')), block('g2', long('bravo'))],
    raw: rawWith({ bodyText: long('alpha') }),
  }));
  assert.equal(result.status, 'hint');
  assert.deepEqual(result.findings[0].params, ['50']);
  assert.deepEqual(result.findings.slice(1).map((f) => f.targetId), ['g2']);
  assert.equal(result.findings[1].code, 'js_block');
  assert.equal(result.data.jsOnlyCount, 1);
});

test('below 50 percent is a problem', () => {
  const result = checkJavascript(makeData({
    blocks: [block('g1', long('alpha')), block('g2', long('bravo')), block('g3', long('charlie'))],
    raw: rawWith({ bodyText: long('alpha') }),
  }));
  assert.equal(result.status, 'problem');
});

test('blocks shorter than 20 characters are ignored', () => {
  const result = checkJavascript(makeData({
    blocks: [block('g1', 'Kurz'), block('g2', long('alpha'))],
    raw: rawWith({ bodyText: long('alpha') }),
  }));
  assert.equal(result.status, 'ok');
});

test('89 percent is a hint, 90 percent is ok', () => {
  const run = (foundLength, missingLength) => checkJavascript(makeData({
    blocks: [block('g1', 'a'.repeat(foundLength)), block('g2', 'b'.repeat(missingLength))],
    raw: rawWith({ bodyText: 'a'.repeat(foundLength) }),
  }));
  const hint = run(178, 22);
  assert.deepEqual(hint.findings[0].params, ['89']);
  assert.equal(hint.status, 'hint');
  const ok = run(180, 20);
  assert.deepEqual(ok.findings[0].params, ['90']);
  assert.equal(ok.status, 'ok');
});

test('more than 100 JavaScript-only blocks are summarised', () => {
  const blocks = Array.from({ length: 105 }, (_, i) => block(`g${i}`, `nachgeladener Absatz Nummer ${i}`));
  const result = checkJavascript(makeData({ blocks, raw: rawWith({ bodyText: 'nichts davon' }) }));
  assert.equal(result.findings.filter((f) => f.code === 'js_block').length, 100);
  const more = result.findings.find((f) => f.code === 'js_moreBlocks');
  assert.deepEqual(more.params, ['5']);
  assert.equal(result.data.jsOnlyCount, 105);
});

test('raw HTML with HTTP error and no error message names the status', () => {
  const result = checkJavascript(makeData({ raw: rawWith({ ok: false, status: 404, error: null }) }));
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(result.findings[0].params, ['HTTP 404']);
});
