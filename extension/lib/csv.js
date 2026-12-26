import { excerpt } from './text.js';
import { worstLevel } from '../checks/finding.js';
import { SECTION_CHECKS, CHECK_TITLES } from './ai/section-checks.js';

const BOM = '\uFEFF';

export function escapeCell(value) {
  let text = String(value ?? '');
  if (/^(\s*[=+\-@]|[\t\r])/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(rows) {
  return `${BOM}${rows.map((row) => row.map(escapeCell).join(';')).join('\r\n')}\r\n`;
}

// ai: { sections, results } of the AI section check, or null when it did not run.
export function buildCsvRows({ url, checkedAt, results, t, ai = null }) {
  const rows = [[t('csv_url'), t('csv_date'), t('csv_check'), t('csv_level'), t('csv_description'), t('csv_excerpt')]];
  for (const result of results) {
    for (const item of result.findings) {
      rows.push([
        url,
        checkedAt,
        t(`check_${result.id}`),
        t(`level_${item.level}`),
        t(item.code, item.params),
        excerpt(item.excerpt ?? '', 200),
      ]);
    }
  }
  return [...rows, ...outlineRows(results, t), ...sectionRows(ai, t)];
}

const VISIBILITY_KEYS = { visible: 'csv_visVisible', hidden: 'csv_visHidden', collapsed: 'csv_visCollapsed' };

const headingLabel = ({ level, text }) => (level === null ? '' : `H${level} ${text}`);

// The AI section check: one row per problem and per point the AI did not answer properly.
function sectionRows(ai, t) {
  if (!ai?.results.size) return [];
  const rows = [
    [],
    [t('ui_aiTitle')],
    [
      t('csv_number'), t('csv_heading'), t('csv_aiCheck'), t('csv_status'), t('csv_aiQuote'), t('csv_aiWhy'), t('csv_aiMissing'),
      t('csv_aiSuggestHeading'), t('csv_aiSuggestText'),
    ],
  ];
  ai.sections.forEach(({ level, heading }, index) => {
    const result = ai.results.get(index);
    if (!result) return;
    const start = [index + 1, headingLabel({ level, text: heading })];
    const { suggestion } = result;
    for (const { check, level: weight, quote, why, missing } of result.problems) {
      rows.push([
        ...start, t(CHECK_TITLES[check]), t(weight === 'tip' ? 'csv_aiTip' : 'level_problem'), quote, why, missing.join(', '),
        suggestion?.heading ? headingLabel(suggestion.heading) : '', suggestion?.text ?? '',
      ]);
    }
    for (const check of SECTION_CHECKS) {
      if (result.checks[check] === 'unchecked') rows.push([...start, t(CHECK_TITLES[check]), t('csv_aiUnchecked'), '', '', '', '', '']);
    }
  });
  return rows;
}

// All headings in page order, each with the worst level and the texts of its headings findings.
function outlineRows(results, t) {
  const headings = results.find((result) => result.id === 'headings');
  const outline = headings?.data?.outline;
  if (!outline?.length) return [];
  const rows = [
    [],
    [t('csv_outlineTitle')],
    [
      t('csv_number'), t('csv_headingLevel'), t('csv_heading'), t('csv_visibility'), t('csv_jsOnly'), t('csv_status'), t('csv_finding'),
    ],
  ];
  outline.forEach((heading, index) => {
    const own = headings.findings.filter((item) => item.targetId === heading.id);
    const visibilityKey = VISIBILITY_KEYS[heading.visibility];
    rows.push([
      index + 1,
      `H${heading.level}`,
      heading.text ?? '',
      visibilityKey ? t(visibilityKey) : heading.visibility ?? '',
      heading.jsOnly ? t('csv_yes') : t('csv_no'),
      t(`level_${worstLevel(own)}`),
      own.map((item) => t(item.code, item.params)).join(' · '),
    ]);
  });
  return rows;
}

export function csvFileName(url, checkedAt) {
  const host = new URL(url).hostname.replace(/[^a-z0-9.-]/gi, '_') || 'page';
  const date = new Date(checkedAt);
  const pad = (number) => String(number).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `geo-check_${host}_${day}.csv`;
}
