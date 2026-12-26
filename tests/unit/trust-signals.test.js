import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTrustSignals } from '../../extension/checks/trust-signals.js';
import { makeData, codes } from './helpers.js';

const base = makeData();

test('all signals from JSON-LD', () => {
  const result = checkTrustSignals(makeData({
    jsonLd: [{ id: 'g1', text: JSON.stringify({
      '@type': 'Article',
      author: { '@type': 'Person', name: 'Erika Musterfrau' },
      datePublished: '2026-05-01',
      dateModified: '2026-10-01',
    }) }],
    trust: { ...base.trust, externalLinks: { count: 2, samples: [] } },
  }));
  assert.deepEqual(codes(result), ['trust_authorFound', 'trust_publishedFound', 'trust_modifiedFound', 'trust_sourcesFound']);
  assert.deepEqual(result.findings[0].params, ['Erika Musterfrau', 'JSON-LD']);
  assert.deepEqual(result.findings[3].params, ['2']);
  assert.equal(result.status, 'ok');
});

test('everything missing', () => {
  const result = checkTrustSignals(base);
  assert.deepEqual(codes(result), ['trust_authorMissing', 'trust_publishedMissing', 'trust_modifiedMissing', 'trust_sourcesMissing']);
  assert.equal(result.status, 'hint');
});

test('falls back to meta tags and time elements', () => {
  const result = checkTrustSignals(makeData({
    meta: { ...base.meta, author: 'Max Mustermann', modified: '2026-09-01' },
    trust: { ...base.trust, times: [{ datetime: '2026-01-02', text: '2. Januar' }] },
  }));
  assert.deepEqual(result.findings[0].params, ['Max Mustermann', 'meta author']);
  assert.deepEqual(result.findings[1].params, ['2026-01-02', '<time>']);
  assert.deepEqual(result.findings[2].params, ['2026-09-01', 'article:modified_time']);
});

test('falls back to a byline', () => {
  const result = checkTrustSignals(makeData({ trust: { ...base.trust, byline: 'Von Erika Musterfrau' } }));
  assert.deepEqual(result.findings[0].params, ['Von Erika Musterfrau', 'byline']);
});

test('modification older than 12 months is a hint', () => {
  const result = checkTrustSignals(makeData({ meta: { ...base.meta, modified: '2025-01-01' } }));
  const item = result.findings.find((f) => f.code === 'trust_modifiedOld');
  assert.deepEqual(item.params, ['2025-01-01', 'article:modified_time']);
  assert.equal(item.level, 'hint');
});

test('invalid JSON-LD is ignored', () => {
  const result = checkTrustSignals(makeData({ jsonLd: [{ id: 'g1', text: '{' }] }));
  assert.equal(codes(result)[0], 'trust_authorMissing');
});

const modifiedFinding = (modified) => checkTrustSignals(makeData({ meta: { ...base.meta, modified } }))
  .findings.find((f) => f.code.startsWith('trust_modified'));

test('invalid date is found without age judgement', () => {
  const item = modifiedFinding('gestern');
  assert.equal(item.code, 'trust_modifiedFound');
  assert.deepEqual(item.params, ['gestern', 'article:modified_time']);
});

test('non-ISO date like dd.mm.yyyy is not judged by age', () => {
  assert.equal(modifiedFinding('01.10.2020').code, 'trust_modifiedFound');
});

test('ISO date with offset is judged by age', () => {
  const item = modifiedFinding('2025-01-01T10:00:00+02:00');
  assert.equal(item.code, 'trust_modifiedOld');
  assert.equal(item.level, 'hint');
});

test('future modification date is found, not old', () => {
  const item = modifiedFinding('2027-05-01');
  assert.equal(item.code, 'trust_modifiedFound');
  assert.equal(item.level, 'ok');
});

test('author given as @id reference is resolved in the graph', () => {
  const result = checkTrustSignals(makeData({
    jsonLd: [{ id: 'g1', text: JSON.stringify({ '@context': 'https://schema.org', '@graph': [
      { '@type': 'Article', author: { '@id': 'https://example.com/#erika' } },
      { '@type': 'Person', '@id': 'https://example.com/#erika', name: 'Erika Musterfrau' },
    ] }) }],
  }));
  assert.deepEqual(result.findings[0].params, ['Erika Musterfrau', 'JSON-LD']);
});

test('unresolvable @id reference falls back to the reference', () => {
  const result = checkTrustSignals(makeData({
    jsonLd: [{ id: 'g1', text: JSON.stringify({ '@type': 'Article', author: { '@id': 'https://example.com/#x' } }) }],
  }));
  assert.deepEqual(result.findings[0].params, ['https://example.com/#x', 'JSON-LD']);
});

test('time fallback uses the first time element with a datetime', () => {
  const result = checkTrustSignals(makeData({
    trust: { ...base.trust, times: [{ datetime: null, text: 'gestern' }, { datetime: '2026-03-04', text: '4. März' }] },
  }));
  assert.deepEqual(result.findings[1].params, ['2026-03-04', '<time>']);
});

test('JSON-LD wins over meta tags', () => {
  const result = checkTrustSignals(makeData({
    jsonLd: [{ id: 'g1', text: JSON.stringify({ '@type': 'Article', author: 'Erika Musterfrau', dateModified: '2026-10-01' }) }],
    meta: { ...base.meta, author: 'Max Mustermann', modified: '2026-09-01' },
  }));
  assert.deepEqual(result.findings[0].params, ['Erika Musterfrau', 'JSON-LD']);
  assert.deepEqual(result.findings[2].params, ['2026-10-01', 'JSON-LD']);
});
