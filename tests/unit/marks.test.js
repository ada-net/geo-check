import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMarks, marksFor } from '../../extension/lib/marks.js';

const t = (key) => key;

test('one mark per element with the worst level and joined labels', () => {
  const results = [
    { id: 'headings', findings: [
      { level: 'problem', code: 'headings_jump', params: [], targetId: 'g2' },
      { level: 'hint', code: 'headings_jsOnly', params: [], targetId: 'g2' },
      { level: 'ok', code: 'headings_ok', params: [] },
    ] },
    { id: 'javascript', findings: [{ level: 'hint', code: 'js_block', params: [], targetId: 'g7' }] },
  ];
  assert.deepEqual(buildMarks(results, t), [
    { id: 'g2', level: 'problem', kind: 'js', short: 'JS', label: 'headings_jump · ui_markJsOnly' },
    { id: 'g7', level: 'hint', kind: 'js', short: 'JS', label: 'ui_markJsOnly' },
  ]);
});

test('ok findings are not marked', () => {
  const results = [{ id: 'structured', findings: [{ level: 'ok', code: 'structured_item', params: [], targetId: 'g1' }] }];
  assert.deepEqual(buildMarks(results, t), []);
});

test('a later problem upgrades an earlier hint on the same element', () => {
  const results = [
    { id: 'javascript', findings: [{ level: 'hint', code: 'js_block', params: [], targetId: 'g3' }] },
    { id: 'headings', findings: [{ level: 'problem', code: 'headings_jump', params: [], targetId: 'g3' }] },
  ];
  assert.deepEqual(buildMarks(results, t), [{ id: 'g3', level: 'problem', kind: 'js', short: 'JS', label: 'ui_markJsOnly · headings_jump' }]);
});

test('identical labels are listed once per element', () => {
  const results = [{ id: 'headings', findings: [
    { level: 'hint', code: 'headings_hidden', params: [], targetId: 'g1' },
    { level: 'hint', code: 'headings_hidden', params: [], targetId: 'g1' },
  ] }];
  assert.deepEqual(buildMarks(results, t), [{ id: 'g1', level: 'hint', kind: 'frame', short: 'i', label: 'headings_hidden' }]);
});

test('joined label is capped at 120 characters', () => {
  const findings = Array.from({ length: 10 }, (_, i) => ({ level: 'hint', code: `code_number_${i}_${'x'.repeat(10)}`, params: [], targetId: 'g1' }));
  const [mark] = buildMarks([{ id: 'x', findings }], t);
  assert.equal(mark.label.length, 120);
  assert.ok(mark.label.endsWith('…'));
});

const mixed = [
  { id: 'headings', findings: [
    { level: 'problem', code: 'headings_jump', params: [], targetId: 'h1' },
    { level: 'hint', code: 'headings_jsOnly', params: [], targetId: 'h2' },
  ] },
  { id: 'javascript', findings: [
    { level: 'hint', code: 'js_summary', params: [] },
    { level: 'hint', code: 'js_block', params: [], targetId: 'b1' },
  ] },
  { id: 'structured', findings: [
    { level: 'hint', code: 'structured_jsOnly', params: [] },
    { level: 'hint', code: 'structured_microdata', params: [], targetId: 'm1' },
  ] },
];

test('other findings are frames, JavaScript-only findings get the js kind', () => {
  assert.deepEqual(buildMarks(mixed, t), [
    { id: 'h1', level: 'problem', kind: 'frame', short: '!', label: 'headings_jump' },
    { id: 'h2', level: 'hint', kind: 'js', short: 'JS', label: 'ui_markJsOnly' },
    { id: 'b1', level: 'hint', kind: 'js', short: 'JS', label: 'ui_markJsOnly' },
    { id: 'm1', level: 'hint', kind: 'frame', short: 'i', label: 'structured_microdata' },
  ]);
});

test('the check filter keeps only the marks of that check', () => {
  assert.deepEqual(buildMarks(mixed, t, { checkId: 'headings' }).map((mark) => mark.id), ['h1', 'h2']);
  assert.deepEqual(buildMarks(mixed, t, { checkId: 'structured' }).map((mark) => mark.id), ['m1']);
  assert.deepEqual(buildMarks(mixed, t, { checkId: 'crawler' }), []);
});

test('focus on JavaScript shows only JavaScript marks, no headings', () => {
  assert.deepEqual(buildMarks(mixed, t, { checkId: 'javascript' }), [
    { id: 'b1', level: 'hint', kind: 'js', short: 'JS', label: 'ui_markJsOnly' },
  ]);
});

test('focus on headings frames every heading: findings in their level, the others as ok, all with their level tag', () => {
  const results = [
    { id: 'headings', findings: [
      { level: 'problem', code: 'headings_jump', params: ['H2', 'H4'], targetId: 'h3' },
      { level: 'hint', code: 'headings_jsOnly', params: ['H2'], targetId: 'h4' },
    ], data: { outline: [
      { id: 'h1', level: 1, text: 'Titel' },
      { id: 'h2', level: 2, text: 'Abschnitt' },
      { id: 'h3', level: 4, text: 'Zu tief' },
      { id: 'h4', level: 2, text: 'Nachgeladen' },
    ] } },
    { id: 'javascript', findings: [{ level: 'hint', code: 'js_block', params: [], targetId: 'b1' }] },
  ];
  const byId = Object.fromEntries(buildMarks(results, t, { checkId: 'headings' }).map((mark) => [mark.id, mark]));
  assert.deepEqual(Object.keys(byId).sort(), ['h1', 'h2', 'h3', 'h4']);
  assert.deepEqual(byId.h1, { id: 'h1', level: 'ok', kind: 'frame', short: 'H1', label: 'Titel' });
  assert.deepEqual(byId.h2, { id: 'h2', level: 'ok', kind: 'frame', short: 'H2', label: 'Abschnitt' });
  assert.deepEqual(byId.h3, { id: 'h3', level: 'problem', kind: 'frame', short: 'H4', label: 'headings_jump' });
  assert.deepEqual(byId.h4, { id: 'h4', level: 'hint', kind: 'frame', short: 'H2', label: 'headings_jsOnly' });
});

test('marksFor: an open section wins over the switch, otherwise the switch decides', () => {
  assert.deepEqual(marksFor(mixed, t, { focus: null, showAll: false }), []);
  assert.equal(marksFor(mixed, t, { focus: null, showAll: true }).length, 4);
  assert.deepEqual(marksFor(mixed, t, { focus: 'headings', showAll: false }).map((mark) => mark.id), ['h1', 'h2']);
  assert.deepEqual(marksFor(mixed, t, { focus: 'headings', showAll: true }).map((mark) => mark.id), ['h1', 'h2']);
});

test('short tag: heading level for headings, JS for JavaScript-only text, ! and i otherwise', () => {
  const results = [
    { id: 'headings', findings: [
      { level: 'problem', code: 'headings_jump', params: ['H2', 'H4'], targetId: 'a' },
      { level: 'problem', code: 'headings_multipleH1', params: ['2'], targetId: 'b' },
      { level: 'hint', code: 'headings_jsOnly', params: ['H3'], targetId: 'c' },
    ] },
    { id: 'javascript', findings: [{ level: 'hint', code: 'js_block', params: [], targetId: 'd' }] },
    { id: 'structured', findings: [{ level: 'hint', code: 'structured_microdata', params: [], targetId: 'e' }] },
    { id: 'trust', findings: [{ level: 'problem', code: 'trust_something', params: [], targetId: 'f' }] },
  ];
  assert.deepEqual(buildMarks(results, t).map((mark) => [mark.id, mark.short]), [
    ['a', 'H4'], ['b', 'H1'], ['c', 'JS'], ['d', 'JS'], ['e', 'i'], ['f', '!'],
  ]);
});

test('short tag keeps the heading level when a later finding on the same element has none', () => {
  const results = [
    { id: 'headings', findings: [{ level: 'hint', code: 'headings_collapsed', params: ['H2'], targetId: 'x' }] },
    { id: 'structured', findings: [{ level: 'problem', code: 'structured_microdata', params: [], targetId: 'x' }] },
  ];
  assert.equal(buildMarks(results, t)[0].short, 'H2');
});
