import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countSummary, summaryParts } from '../../extension/lib/summary.js';

const results = [
  { id: 'headings', status: 'problem', findings: [
    { level: 'problem', code: 'headings_jump' },
    { level: 'problem', code: 'headings_hidden' },
    { level: 'hint', code: 'headings_collapsed' },
  ] },
  { id: 'javascript', status: 'hint', findings: [{ level: 'hint', code: 'js_block' }, { level: 'hint', code: 'js_block' }] },
  { id: 'structured', status: 'ok', findings: [{ level: 'ok', code: 'structured_item' }] },
  { id: 'trust', status: 'ok', findings: [{ level: 'ok', code: 'trust_author' }] },
  { id: 'crawler', status: 'unavailable', findings: [] },
];

test('counts problem and hint findings and checks with status ok', () => {
  assert.deepEqual(countSummary(results), { problem: 2, hint: 3, ok: 2 });
});

test('plural keys carry the number, singular keys have their own text, zero counts are left out', () => {
  assert.deepEqual(summaryParts(results), [
    { level: 'problem', key: 'ui_sumProblems', params: ['2'] },
    { level: 'hint', key: 'ui_sumHints', params: ['3'] },
    { level: 'ok', key: 'ui_sumOk', params: ['2'] },
  ]);
  const single = [
    { id: 'headings', status: 'problem', findings: [{ level: 'problem', code: 'headings_jump' }] },
    { id: 'javascript', status: 'hint', findings: [{ level: 'hint', code: 'js_block' }] },
    { id: 'trust', status: 'ok', findings: [] },
  ];
  assert.deepEqual(summaryParts(single).map((part) => [part.key, part.params]), [
    ['ui_sumProblemsOne', []], ['ui_sumHintsOne', []], ['ui_sumOkOne', []],
  ]);
  assert.deepEqual(summaryParts([{ id: 'x', status: 'error', findings: [] }]), []);
});
