import { finding, worstLevel } from './finding.js';
import { normalizeText, excerpt } from '../lib/text.js';

export function checkHeadings(data) {
  const headings = data.headings ?? [];
  const rawText = data.raw?.ok ? normalizeText(data.raw.bodyText) : null;
  const findings = [];
  const outline = [];

  const h1s = headings.filter((heading) => heading.level === 1);
  if (h1s.length === 0) findings.push(finding('problem', 'headings_noH1'));
  if (h1s.length > 1) {
    findings.push(finding('problem', 'headings_multipleH1', [h1s.length], { targetId: h1s[1].id }));
  }

  let previous = null;
  for (const heading of headings) {
    const text = normalizeText(heading.text);
    const label = `H${heading.level}`;
    const jsOnly = rawText !== null && text !== '' && !rawText.includes(text);
    const extra = { targetId: heading.id, excerpt: excerpt(heading.text) };

    outline.push({
      id: heading.id,
      level: heading.level,
      text: excerpt(heading.text, 120),
      visibility: heading.visibility,
      jsOnly,
    });

    if (text === '') findings.push(finding('problem', 'headings_empty', [label], extra));
    if (previous && heading.level > previous.level + 1) {
      findings.push(finding('problem', 'headings_jump', [`H${previous.level}`, label], extra));
    }
    if (heading.visibility === 'hidden' && text !== '') {
      findings.push(finding('problem', 'headings_hidden', [label], extra));
    }
    if (heading.visibility === 'collapsed' && text !== '') {
      findings.push(finding('hint', 'headings_collapsed', [label], extra));
    }
    if (jsOnly) findings.push(finding('hint', 'headings_jsOnly', [label], extra));
    previous = heading;
  }

  if (findings.length === 0) findings.push(finding('ok', 'headings_ok', [headings.length]));
  return { status: worstLevel(findings), findings, data: { outline } };
}
