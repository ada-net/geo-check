import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finding, worstLevel } from '../../extension/checks/finding.js';

test('finding builds an object with string params and extras', () => {
  assert.deepEqual(finding('hint', 'x_code', [3], { targetId: 'g1' }), {
    level: 'hint', code: 'x_code', params: ['3'], targetId: 'g1',
  });
});

test('finding rejects unknown levels', () => {
  assert.throws(() => finding('bad', 'x_code'));
});

test('worstLevel picks the most severe level', () => {
  assert.equal(worstLevel([]), 'ok');
  assert.equal(worstLevel([finding('ok', 'a_a'), finding('hint', 'b_b')]), 'hint');
  assert.equal(worstLevel([finding('problem', 'a_a'), finding('hint', 'b_b')]), 'problem');
});

test('extra cannot override level, code or params', () => {
  assert.deepEqual(finding('hint', 'x_code', [1], { level: 'ok', code: 'y_code', params: ['z'], targetId: 'g1' }), {
    level: 'hint', code: 'x_code', params: ['1'], targetId: 'g1',
  });
});
