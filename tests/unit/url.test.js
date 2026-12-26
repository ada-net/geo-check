import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedBeyondFragment } from '../../extension/lib/url.js';

test('changedBeyondFragment ignores hash-only changes', () => {
  assert.equal(changedBeyondFragment('https://example.com/a#x', 'https://example.com/a#y'), false);
  assert.equal(changedBeyondFragment('https://example.com/a', 'https://example.com/a#y'), false);
  assert.equal(changedBeyondFragment('https://example.com/a', 'https://example.com/b'), true);
  assert.equal(changedBeyondFragment('https://example.com/a?x=1', 'https://example.com/a?x=2'), true);
});
