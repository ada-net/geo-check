import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText, excerpt } from '../../extension/lib/text.js';

test('normalizeText collapses whitespace and lowercases', () => {
  assert.equal(normalizeText('  Hallo\n\t  WELT  '), 'hallo welt');
});

test('normalizeText handles null and undefined', () => {
  assert.equal(normalizeText(null), '');
  assert.equal(normalizeText(undefined), '');
});

test('excerpt collapses whitespace and shortens with ellipsis', () => {
  assert.equal(excerpt('  a   b ', 10), 'a b');
  assert.equal(excerpt('abcdef', 4), 'abc…');
  assert.equal(excerpt(null), '');
});

test('excerpt does not split surrogate pairs', () => {
  assert.equal(excerpt('ab😀cd', 4), 'ab😀…');
  assert.equal(excerpt('😀😀😀', 3), '😀😀😀');
  assert.equal(excerpt('😀😀😀😀', 3), '😀😀…');
});
