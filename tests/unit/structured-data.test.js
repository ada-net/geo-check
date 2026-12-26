import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStructuredData } from '../../extension/checks/structured-data.js';
import { makeData, rawWith, codes } from './helpers.js';

const ld = (id, value) => ({ id, text: typeof value === 'string' ? value : JSON.stringify(value) });

test('no structured data is a hint', () => {
  const result = checkStructuredData(makeData());
  assert.deepEqual(codes(result), ['structured_none']);
  assert.equal(result.status, 'hint');
});

test('lists JSON-LD items with type, name and fields', () => {
  const block = ld('g1', { '@type': 'Article', headline: 'Titel', author: 'A' });
  const result = checkStructuredData(makeData({ jsonLd: [block], raw: rawWith({ jsonLd: [block.text] }) }));
  assert.deepEqual(codes(result), ['structured_item']);
  assert.deepEqual(result.findings[0].params, ['Article', 'Titel']);
  assert.equal(result.findings[0].targetId, undefined, 'a <script> has no visible location');
  assert.deepEqual(result.data.items[0].fields, ['headline', 'author']);
  assert.equal(result.status, 'ok');
});

test('invalid JSON-LD is a problem', () => {
  const block = ld('g1', '{ kaputt');
  const result = checkStructuredData(makeData({ jsonLd: [block], raw: rawWith({ jsonLd: [block.text] }) }));
  assert.deepEqual(codes(result), ['structured_invalid']);
  assert.equal(result.status, 'problem');
});

test('JSON-LD that only exists via JavaScript', () => {
  const block = ld('g1', { '@type': 'Organization', name: 'Beispiel GmbH' });
  const result = checkStructuredData(makeData({ jsonLd: [block], raw: rawWith({ jsonLd: [] }) }));
  assert.deepEqual(codes(result), ['structured_item', 'structured_jsOnly']);
  assert.equal(result.data.items[0].jsOnly, true);
  assert.equal(result.status, 'hint');
});

test('whitespace differences do not count as JavaScript-only', () => {
  const block = ld('g1', { '@type': 'Organization', name: 'Beispiel GmbH' });
  const rawText = '{\n  "@type": "Organization",\n  "name": "Beispiel GmbH"\n}';
  const result = checkStructuredData(makeData({ jsonLd: [block], raw: rawWith({ jsonLd: [rawText] }) }));
  assert.deepEqual(codes(result), ['structured_item']);
});

test('microdata items are listed', () => {
  const result = checkStructuredData(makeData({ microdata: [{ id: 'g5', type: 'https://schema.org/Product', name: 'Ding' }] }));
  assert.deepEqual(codes(result), ['structured_microdata']);
  assert.deepEqual(result.findings[0].params, ['Product', 'Ding']);
  assert.equal(result.findings[0].targetId, 'g5', 'microdata sits on a visible element');
});

test('microdata with several itemtypes lists all types', () => {
  const result = checkStructuredData(makeData({ microdata: [{ id: 'g5', type: 'https://schema.org/Product http://schema.org/IndividualProduct', name: 'Ding' }] }));
  assert.deepEqual(result.findings[0].params, ['Product, IndividualProduct', 'Ding']);
  assert.deepEqual(result.data.items[0].types, ['Product', 'IndividualProduct']);
});

test('empty name falls back to the headline', () => {
  const block = ld('g1', { '@type': 'Article', name: '', headline: 'Titel' });
  const result = checkStructuredData(makeData({ jsonLd: [block], raw: rawWith({ jsonLd: [block.text] }) }));
  assert.deepEqual(result.findings[0].params, ['Article', 'Titel']);
});

test('no JavaScript comparison when raw HTML is unavailable', () => {
  const block = ld('g1', { '@type': 'Organization', name: 'Beispiel GmbH' });
  const result = checkStructuredData(makeData({ jsonLd: [block], raw: rawWith({ ok: false, jsonLd: [] }) }));
  assert.deepEqual(codes(result), ['structured_item']);
  assert.equal(result.data.items[0].jsOnly, false);
});

test('valid and invalid blocks side by side', () => {
  const good = ld('g1', { '@type': 'Article', headline: 'Titel' });
  const bad = ld('g2', '{ kaputt');
  const result = checkStructuredData(makeData({ jsonLd: [good, bad], raw: rawWith({ jsonLd: [good.text, bad.text] }) }));
  assert.deepEqual(codes(result), ['structured_invalid', 'structured_item']);
  assert.equal(result.findings[0].targetId, undefined);
  assert.equal(result.findings[1].targetId, undefined);
  assert.equal(result.status, 'problem');
});

test('microdata without name shows a dash', () => {
  const result = checkStructuredData(makeData({ microdata: [{ id: 'g5', type: 'https://schema.org/Product', name: null }] }));
  assert.deepEqual(result.findings[0].params, ['Product', '–']);
});
