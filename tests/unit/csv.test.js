import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeCell, toCsv, buildCsvRows, csvFileName } from '../../extension/lib/csv.js';

const t = (key, params = []) => (params.length ? `${key}(${params.join(',')})` : key);

test('escapeCell quotes and doubles quotes', () => {
  assert.equal(escapeCell('Sag "Hallo"'), '"Sag ""Hallo"""');
  assert.equal(escapeCell(null), '""');
});

test('escapeCell neutralises spreadsheet formulas', () => {
  assert.equal(escapeCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(escapeCell('@SUM'), '"\'@SUM"');
  assert.equal(escapeCell('+1'), '"\'+1"');
});

test('toCsv adds BOM, semicolons and CRLF', () => {
  assert.equal(toCsv([['a', 'b'], ['c;d', 'e']]), '\uFEFF"a";"b"\r\n"c;d";"e"\r\n');
});

test('buildCsvRows creates header and one row per finding', () => {
  const rows = buildCsvRows({
    url: 'https://example.com/',
    checkedAt: '2026-11-12T10:00:00.000Z',
    t,
    results: [{ id: 'headings', status: 'problem', findings: [
      { level: 'problem', code: 'headings_jump', params: ['H2', 'H4'], excerpt: 'Leistungen' },
      { level: 'ok', code: 'headings_ok', params: ['3'] },
    ] }],
  });
  assert.deepEqual(rows[0], ['csv_url', 'csv_date', 'csv_check', 'csv_level', 'csv_description', 'csv_excerpt']);
  assert.deepEqual(rows[1], ['https://example.com/', '2026-11-12T10:00:00.000Z', 'check_headings', 'level_problem', 'headings_jump(H2,H4)', 'Leistungen']);
  assert.deepEqual(rows[2][5], '');
  assert.equal(rows.length, 3);
});

// noon local time on 2026-11-12, so the expected date holds in every timezone
const localNoon = new Date(2026, 10, 12, 12).toISOString();

test('csvFileName uses host and date', () => {
  assert.equal(csvFileName('https://www.example.com/a?b=1', localNoon), 'geo-check_www.example.com_2026-11-12.csv');
});

test('csvFileName uses the local date of the check', () => {
  // 00:30 local time is the previous day in UTC for every timezone east of UTC
  const checkedAt = new Date(2026, 10, 12, 0, 30).toISOString();
  assert.equal(csvFileName('https://example.com/', checkedAt), 'geo-check_example.com_2026-11-12.csv');
  const lateAt = new Date(2026, 10, 12, 23, 30).toISOString();
  assert.equal(csvFileName('https://example.com/', lateAt), 'geo-check_example.com_2026-11-12.csv');
});

test('csvFileName without host uses page', () => {
  assert.equal(csvFileName('file:///tmp/test.html', localNoon), 'geo-check_page_2026-11-12.csv');
});

test('escapeCell neutralises minus, tab and carriage return', () => {
  assert.equal(escapeCell('-1'), '"\'-1"');
  assert.equal(escapeCell('\tx'), '"\'\tx"');
  assert.equal(escapeCell('\rx'), '"\'\rx"');
});

test('escapeCell neutralises formulas after leading whitespace', () => {
  assert.equal(escapeCell(' =1'), '"\' =1"');
  assert.equal(escapeCell('  @SUM'), '"\'  @SUM"');
  assert.equal(escapeCell(' a'), '" a"');
});

test('escapeCell keeps newlines inside a quoted cell', () => {
  assert.equal(escapeCell('a\nb'), '"a\nb"');
  assert.equal(toCsv([['a\nb']]), '\uFEFF"a\nb"\r\n');
});

const outlineResults = () => [
  { id: 'headings', status: 'problem', findings: [
    { level: 'problem', code: 'headings_jump', params: ['H1', 'H3'], targetId: 'g2', excerpt: 'Preise' },
    { level: 'hint', code: 'headings_jsOnly', params: ['H3'], targetId: 'g2', excerpt: 'Preise' },
    { level: 'hint', code: 'headings_collapsed', params: ['H2'], targetId: 'g3', excerpt: 'FAQ' },
    { level: 'problem', code: 'headings_empty', params: ['H2'], targetId: 'g4' },
  ], data: { outline: [
    { id: 'g1', level: 1, text: 'Willkommen', visibility: 'visible', jsOnly: false },
    { id: 'g2', level: 3, text: 'Preise', visibility: 'visible', jsOnly: true },
    { id: 'g3', level: 2, text: 'FAQ', visibility: 'collapsed', jsOnly: false },
    { id: 'g4', level: 2, text: '', visibility: 'hidden', jsOnly: false },
  ] } },
  { id: 'javascript', status: 'hint', findings: [{ level: 'hint', code: 'js_block', params: [], targetId: 'g2' }] },
];

const buildOutline = (results) => buildCsvRows({ url: 'https://example.com/', checkedAt: '2026-11-12T10:00:00.000Z', t, results });

test('buildCsvRows appends all headings in page order after the findings', () => {
  const rows = buildOutline(outlineResults());
  // header + 4 heading findings + 1 js finding, then blank row, title, header, 4 headings
  assert.equal(rows.length, 6 + 3 + 4);
  assert.deepEqual(rows[6], []);
  assert.deepEqual(rows[7], ['csv_outlineTitle']);
  assert.deepEqual(rows[8], ['csv_number', 'csv_headingLevel', 'csv_heading', 'csv_visibility', 'csv_jsOnly', 'csv_status', 'csv_finding']);
  assert.deepEqual(rows.slice(9).map((row) => [row[0], row[1], row[2]]), [
    [1, 'H1', 'Willkommen'], [2, 'H3', 'Preise'], [3, 'H2', 'FAQ'], [4, 'H2', ''],
  ]);
});

test('heading rows carry visibility, JavaScript, worst level and joined findings', () => {
  const rows = buildOutline(outlineResults()).slice(9);
  assert.deepEqual(rows[0].slice(3, 7), ['csv_visVisible', 'csv_no', 'level_ok', '']);
  // js_block from the javascript check does not count; only headings findings for this heading.
  assert.deepEqual(rows[1].slice(3, 7), ['csv_visVisible', 'csv_yes', 'level_problem', 'headings_jump(H1,H3) · headings_jsOnly(H3)']);
  assert.deepEqual(rows[2].slice(3, 7), ['csv_visCollapsed', 'csv_no', 'level_hint', 'headings_collapsed(H2)']);
  assert.deepEqual(rows[3].slice(3, 7), ['csv_visHidden', 'csv_no', 'level_problem', 'headings_empty(H2)']);
});

test('without an outline the headings section is left out', () => {
  const results = [{ id: 'headings', status: 'error', findings: [{ level: 'problem', code: 'check_error', params: ['x'] }], data: null }];
  assert.equal(buildOutline(results).length, 2);
  assert.equal(buildOutline([]).length, 1);
});

test('heading texts are protected against formulas in the CSV', () => {
  const results = outlineResults();
  results[0].data.outline[0].text = '=HYPERLINK("x")';
  const csv = toCsv(buildOutline(results));
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
});

test('the AI section check gets one row per problem and per unchecked point', () => {
  const ok = { standalone: 'ok', clear: 'ok', facts: 'ok', answerFirst: 'ok', heading: 'ok' };
  const ai = {
    sections: [{ level: null, heading: '' }, { level: 2, heading: 'Preise' }, { level: 2, heading: 'Gut' }, { level: 2, heading: 'Offen' }],
    results: new Map([
      [0, { checks: { ...ok, heading: 'na', facts: 'unchecked' }, problems: [], suggestion: null }],
      [1, {
        checks: { ...ok, clear: 'problem' },
        problems: [
          { check: 'clear', level: 'problem', quote: 'Lösungen', why: 'Unklar.', missing: ['Ort', 'Preis'] },
          { check: 'heading', level: 'tip', quote: '', why: 'Allgemein.', missing: [] },
        ],
        suggestion: { heading: { level: 3, text: 'Was kostet es?' }, text: 'Kostet [Preis].', unknownNumbers: [] },
      }],
      [2, { checks: ok, problems: [], suggestion: null }],
    ]),
  };
  const rows = buildCsvRows({ url: 'https://example.com/', checkedAt: '2026-11-12T10:00:00.000Z', t, results: [], ai });
  assert.deepEqual(rows.slice(1), [
    [],
    ['ui_aiTitle'],
    ['csv_number', 'csv_heading', 'csv_aiCheck', 'csv_status', 'csv_aiQuote', 'csv_aiWhy', 'csv_aiMissing', 'csv_aiSuggestHeading', 'csv_aiSuggestText'],
    [1, '', 'ui_aiCheck_facts', 'csv_aiUnchecked', '', '', '', '', ''],
    [2, 'H2 Preise', 'ui_aiCheck_clear', 'level_problem', 'Lösungen', 'Unklar.', 'Ort, Preis', 'H3 Was kostet es?', 'Kostet [Preis].'],
    [2, 'H2 Preise', 'ui_aiCheck_heading', 'csv_aiTip', '', 'Allgemein.', '', 'H3 Was kostet es?', 'Kostet [Preis].'],
  ]);
  assert.equal(buildCsvRows({ url: 'https://example.com/', checkedAt: '', t, results: [], ai: { sections: [], results: new Map() } }).length, 1);
});
