import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReason } from '../../extension/lib/reason.js';

test('parseReason splits code and detail', () => {
  assert.deepEqual(parseReason('reason:timeout'), { key: 'ui_reason_timeout', args: [] });
  assert.deepEqual(parseReason('reason:notHtml:application/json'), { key: 'ui_reason_notHtml', args: ['application/json'] });
  assert.deepEqual(parseReason('reason:redirect:https://example.com/x'), { key: 'ui_reason_redirect', args: ['https://example.com/x'] });
});

test('parseReason ignores everything else', () => {
  for (const value of ['Timeout', 'HTTP 404', 'reason:unknown', '']) assert.equal(parseReason(value), null, value);
});
