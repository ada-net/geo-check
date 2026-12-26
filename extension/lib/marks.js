import { excerpt } from './text.js';

const RANK = { ok: 0, hint: 1, problem: 2 };
// Findings that mean "this text only appears via JavaScript": drawn as a violet js mark, not a plain frame.
const JS_ONLY_CODES = new Set(['js_block', 'headings_jsOnly']);

const inFocus = (result, checkId) => !checkId || result.id === checkId;

// The short tag on the page: "JS" for JavaScript-only text, the heading level ("H4") for headings,
// otherwise "!" for a problem and "i" for a hint. The full label appears only at the selected mark.
function headingLevel(item) {
  if (item.code === 'headings_multipleH1') return 'H1';
  if (!item.code.startsWith('headings_')) return null;
  return [...item.params].reverse().find((param) => /^H[1-6]$/.test(param)) ?? null;
}

function shortFor({ level, jsOnly, heading }) {
  if (jsOnly) return 'JS';
  if (heading) return heading;
  return level === 'problem' ? '!' : 'i';
}

// checkId: the open section in the side panel. Its marks only; with "headings" every heading of the
// outline is framed (headings without a finding as "ok"), and JavaScript-only headings are shown as
// headings there, not as violet JavaScript text.
export function buildMarks(results, t, { checkId = null } = {}) {
  const byId = new Map();
  for (const result of results) {
    for (const item of result.findings) {
      if (!item.targetId || item.level === 'ok' || !inFocus(result, checkId)) continue;
      const jsOnly = checkId !== 'headings' && JS_ONLY_CODES.has(item.code);
      const label = jsOnly ? t('ui_markJsOnly') : excerpt(t(item.code, item.params), 80);
      const existing = byId.get(item.targetId);
      if (!existing) {
        byId.set(item.targetId, { id: item.targetId, level: item.level, jsOnly, heading: headingLevel(item), labels: [label] });
        continue;
      }
      existing.heading ??= headingLevel(item);
      if (RANK[item.level] > RANK[existing.level]) existing.level = item.level;
      if (jsOnly) existing.jsOnly = true;
      if (!existing.labels.includes(label)) existing.labels.push(label);
    }
  }
  if (checkId === 'headings') {
    const outline = results.find((result) => result.id === 'headings')?.data?.outline ?? [];
    for (const heading of outline) {
      if (byId.has(heading.id)) continue;
      byId.set(heading.id, {
        id: heading.id, level: 'ok', jsOnly: false, heading: `H${heading.level}`, labels: [excerpt(heading.text, 80)],
      });
    }
  }
  return [...byId.values()].map(({ id, level, jsOnly, heading, labels }) => ({
    id, level, kind: jsOnly ? 'js' : 'frame', short: shortFor({ level, jsOnly, heading }),
    label: excerpt(labels.join(' · '), 120),
  }));
}

// An open section in the side panel (focus) wins; otherwise the "show marks" switch decides.
export function marksFor(results, t, { focus = null, showAll = false } = {}) {
  if (focus) return buildMarks(results, t, { checkId: focus });
  return showAll ? buildMarks(results, t) : [];
}
