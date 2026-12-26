import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkHeadings } from '../../extension/checks/headings.js';
import { makeData, rawWith, codes } from './helpers.js';

const h = (id, level, text, visibility = 'visible') => ({ id, level, text, visibility });

test('clean structure is ok and returns an outline', () => {
  const data = makeData({
    headings: [h('g1', 1, 'Titel'), h('g2', 2, 'Teil'), h('g3', 3, 'Unterteil'), h('g4', 2, 'Teil zwei')],
    raw: rawWith({ bodyText: 'Titel Teil Unterteil Teil zwei' }),
  });
  const result = checkHeadings(data);
  assert.equal(result.status, 'ok');
  assert.deepEqual(codes(result), ['headings_ok']);
  assert.deepEqual(result.findings[0].params, ['4']);
  assert.equal(result.data.outline.length, 4);
});

test('missing H1 is a problem', () => {
  const result = checkHeadings(makeData({ headings: [h('g1', 2, 'A')], raw: rawWith({ bodyText: 'A' }) }));
  assert.ok(codes(result).includes('headings_noH1'));
  assert.equal(result.status, 'problem');
});

test('multiple H1 points to the second one', () => {
  const result = checkHeadings(makeData({ headings: [h('g1', 1, 'A'), h('g2', 1, 'B')], raw: rawWith({ bodyText: 'A B' }) }));
  const item = result.findings.find((f) => f.code === 'headings_multipleH1');
  assert.deepEqual(item.params, ['2']);
  assert.equal(item.targetId, 'g2');
});

test('jump in the hierarchy', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'A'), h('g2', 2, 'B'), h('g3', 4, 'C')],
    raw: rawWith({ bodyText: 'A B C' }),
  }));
  const item = result.findings.find((f) => f.code === 'headings_jump');
  assert.deepEqual(item.params, ['H2', 'H4']);
  assert.equal(item.targetId, 'g3');
});

test('going back up a level is not a jump', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'A'), h('g2', 2, 'B'), h('g3', 3, 'C'), h('g4', 2, 'D')],
    raw: rawWith({ bodyText: 'A B C D' }),
  }));
  assert.equal(codes(result).includes('headings_jump'), false);
});

test('empty heading is reported once and not also as hidden', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'A'), h('g2', 2, '  ', 'hidden')],
    raw: rawWith({ bodyText: 'A' }),
  }));
  assert.deepEqual(codes(result), ['headings_empty']);
});

test('hidden is a problem, collapsed is a hint', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'A'), h('g2', 2, 'B', 'hidden'), h('g3', 2, 'C', 'collapsed')],
    raw: rawWith({ bodyText: 'A B C' }),
  }));
  assert.deepEqual(codes(result), ['headings_hidden', 'headings_collapsed']);
  assert.equal(result.findings[0].level, 'problem');
  assert.equal(result.findings[1].level, 'hint');
});

test('heading that only exists via JavaScript', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'Titel'), h('g2', 2, 'Nachgeladen')],
    raw: rawWith({ bodyText: 'Titel' }),
  }));
  assert.deepEqual(codes(result), ['headings_jsOnly']);
  assert.equal(result.data.outline[1].jsOnly, true);
});

test('no JavaScript comparison when raw HTML is unavailable', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'Titel')],
    raw: rawWith({ ok: false, bodyText: '' }),
  }));
  assert.deepEqual(codes(result), ['headings_ok']);
});

test('empty collapsed heading is reported only as empty', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'A'), h('g2', 2, '', 'collapsed')],
    raw: rawWith({ bodyText: 'A' }),
  }));
  assert.deepEqual(codes(result), ['headings_empty']);
});

test('first heading H3 only reports the missing H1, no jump', () => {
  const result = checkHeadings(makeData({ headings: [h('g1', 3, 'A')], raw: rawWith({ bodyText: 'A' }) }));
  assert.deepEqual(codes(result), ['headings_noH1']);
});

test('raw HTML loaded but with empty body marks headings as JavaScript-only', () => {
  const result = checkHeadings(makeData({
    headings: [h('g1', 1, 'Titel')],
    raw: rawWith({ ok: true, bodyText: '' }),
  }));
  assert.deepEqual(codes(result), ['headings_jsOnly']);
  assert.equal(result.data.outline[0].jsOnly, true);
});
