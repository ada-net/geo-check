import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSectionsResult, uncheckedResults } from '../../extension/lib/ai/sections-result.js';

const page = {
  title: 'Heizung', lang: 'de',
  sections: [
    { id: 'g1', level: null, heading: '', text: 'Vorspann.' },
    { id: 'g2', level: 2, heading: 'Gut zu wissen', text: 'Wir bieten „erstklassige“  Lösungen.\nEine Wartung kostet 149 Euro. Wir kommen gern.' },
    { id: 'g3', level: 2, heading: 'Leer', text: '' },
  ],
};
const allOk = { standalone: 'ok', clear: 'ok', facts: 'ok', answerFirst: 'ok', heading: 'ok' };
const none = { heading: { level: 2, text: '' }, text: '' };
const problem = { check: 'clear', quote: 'Wir bieten "erstklassige" Lösungen', why: 'Unklar, was gemeint ist.', missing: ['Leistung'] };
const entry = (overrides = {}) => ({ index: 1, checks: allOk, problems: [], suggestion: none, ...overrides });
const parse = (...sections) => parseSectionsResult({ sections }, page, [1]).get(1);

test('a section without problems is ok', () => {
  assert.deepEqual(parse(entry()), { checks: allOk, problems: [], suggestion: null, truncated: false });
});

test('a problem keeps quote, reason, missing information and suggestion', () => {
  const result = parse(entry({
    checks: { ...allOk, clear: 'problem' },
    problems: [problem],
    suggestion: { heading: { level: 2, text: 'Was die Wartung kostet' }, text: '[Firma] wartet Heizungen für 149 Euro.' },
  }));
  assert.equal(result.checks.clear, 'problem');
  assert.deepEqual(result.problems, [{ ...problem, level: 'problem' }]);
  assert.deepEqual(result.suggestion, {
    heading: { level: 2, text: 'Was die Wartung kostet' }, text: '[Firma] wartet Heizungen für 149 Euro.', unknownNumbers: [],
  });
});

test('a tip is milder than a problem; an entry without a clear status counts as a tip', () => {
  const levelFor = (clear) => {
    const { checks, problems } = parse(entry({ checks: { ...allOk, clear }, problems: [problem] }));
    return [checks.clear, problems[0].level];
  };
  assert.deepEqual(levelFor('tip'), ['tip', 'tip']);
  assert.deepEqual(levelFor('problem'), ['problem', 'problem']);
  assert.deepEqual(levelFor('ok'), ['tip', 'tip']);
  assert.equal(parse(entry({ checks: { ...allOk, clear: 'tip' } })).checks.clear, 'unchecked');
});

test('missing, invalid or unfounded answers are "unchecked", never "ok"', () => {
  assert.equal(parse(entry({ checks: { ...allOk, facts: undefined } })).checks.facts, 'unchecked');
  assert.equal(parse(entry({ checks: { ...allOk, facts: 'super' } })).checks.facts, 'unchecked');
  assert.equal(parse(entry({ checks: { ...allOk, clear: 'problem' } })).checks.clear, 'unchecked');
  assert.equal(parse(entry({ checks: { ...allOk, clear: 'problem' }, problems: [{ ...problem, why: ' ' }] })).checks.clear, 'unchecked');
  assert.equal(parse(entry({ checks: { ...allOk, clear: 'na' } })).checks.clear, 'unchecked');
});

test('a quote that is not on the page makes the check "unchecked"; an empty quote is allowed', () => {
  const checks = { ...allOk, clear: 'problem' };
  const wrong = parse(entry({ checks, problems: [{ ...problem, quote: 'Steht hier nicht' }] }));
  assert.equal(wrong.checks.clear, 'unchecked');
  assert.deepEqual(wrong.problems, []);
  assert.equal(parse(entry({ checks, problems: [{ ...problem, quote: '' }] })).checks.clear, 'problem');
  assert.equal(parse(entry({ checks, problems: [{ ...problem, quote: 'gut zu wissen' }] })).checks.clear, 'problem');
  assert.equal(parse(entry({ checks, problems: [{ ...problem, quote: 'Eine Wartung kostet…' }] })).checks.clear, 'problem');
});

test('marks for links, buttons and list items do not get in the way of quotes and suggestions', () => {
  const marked = { ...page, sections: [{ id: 'g1', level: 2, heading: 'Kurse', text: 'Wir helfen. <link>Mehr dazu</link>\n- Helm\n- Rad' }] };
  const check = (quote) => parseSectionsResult({ sections: [entry({
    index: 0, checks: { ...allOk, clear: 'problem' }, problems: [{ ...problem, quote }],
    suggestion: { ...none, text: 'Beispielrad hilft. <link>Mehr dazu</link>' },
  })] }, marked, [0]).get(0);
  for (const quote of ['Wir helfen. Mehr dazu', 'Wir helfen. <link>Mehr dazu</link>', 'Mehr dazu Helm Rad', '- Helm - Rad']) {
    const result = check(quote);
    assert.equal(result.checks.clear, 'problem', quote);
    assert.doesNotMatch(result.problems[0].quote, /[<>]/);
    assert.equal(result.suggestion.text, 'Beispielrad hilft. Mehr dazu');
  }
});

test('numbers in the suggestion that are not in the material are reported', () => {
  const withText = (text) => parse(entry({ checks: { ...allOk, clear: 'problem' }, problems: [problem], suggestion: { ...none, text } })).suggestion.unknownNumbers;
  assert.deepEqual(withText('Seit 1987 für 149 Euro, 4,9 Sterne.'), ['1987', '4,9']);
  assert.deepEqual(withText('1. Termin wählen\n2. [Preis ab 50 Euro]'), []);
});

test('unusable suggestions are dropped, long reasons shortened', () => {
  const base = { checks: { ...allOk, clear: 'problem' }, problems: [{ ...problem, why: 'x'.repeat(400), missing: ['a', '', 3, 'b', 'c', 'd', 'e', 'f'] }] };
  const result = parse(entry({ ...base, suggestion: { heading: { level: 9, text: 'Neu' }, text: 'y'.repeat(1300) } }));
  assert.equal(result.suggestion, null);
  assert.equal([...result.problems[0].why].length, 300);
  assert.deepEqual(result.problems[0].missing, ['a', 'b', 'c', 'd', 'e']);
  assert.equal(parse(entry({ ...base, suggestion: { heading: { level: 2, text: 'Gut zu wissen' }, text: '' } })).suggestion, null);
});

test('"answer first" does not apply to one or two sentences', () => {
  const late = { check: 'answerFirst', quote: '', why: 'Kommt zu spät.', missing: [] };
  const checks = { ...allOk, answerFirst: 'problem' };
  const withText = (text) => parseSectionsResult(
    { sections: [entry({ index: 0, checks, problems: [late] })] },
    { ...page, sections: [{ id: 'g1', level: 2, heading: 'Termine', text }] }, [0],
  ).get(0);
  const short = withText('Erstens. Zweitens.');
  assert.equal(short.checks.answerFirst, 'na');
  assert.deepEqual(short.problems, []);
  assert.equal(withText('Erstens. Zweitens. Drittens.').checks.answerFirst, 'problem');
});

test('sections without heading or text allow "na"', () => {
  const na = { standalone: 'na', clear: 'na', facts: 'na', answerFirst: 'na', heading: 'ok' };
  const results = parseSectionsResult({ sections: [entry({ index: 0, checks: { ...allOk, heading: undefined } }), entry({ index: 2, checks: na })] }, page, [0, 2]);
  assert.equal(results.get(0).checks.heading, 'na');
  assert.deepEqual(results.get(2).checks, na);
});

test('the first of double entries counts, foreign ones are ignored, missing ones are unchecked', () => {
  const results = parseSectionsResult({ sections: [entry(), entry({ checks: {} }), entry({ index: 7 })] }, page, [1, 2]);
  assert.deepEqual([...results.keys()], [1, 2]);
  assert.equal(results.get(1).checks.clear, 'ok');
  assert.equal(results.get(2).checks.heading, 'unchecked');
});

test('an answer without anything usable is a bad response', () => {
  const bad = (answer) => assert.throws(() => parseSectionsResult(answer, page, [1]), (error) => error.code === 'badResponse');
  bad(null);
  bad({ sections: 'x' });
  bad({ sections: [] });
  bad({ sections: [null, { index: 1 }] });
});

test('uncheckedResults marks every check, except the heading of a section without one', () => {
  const results = uncheckedResults(page, [0, 1]);
  assert.equal(results.get(0).checks.heading, 'na');
  assert.ok(Object.values(results.get(1).checks).every((value) => value === 'unchecked'));
});
