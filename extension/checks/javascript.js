import { finding } from './finding.js';
import { normalizeText, excerpt } from '../lib/text.js';

const MIN_LENGTH = 20;
const MAX_BLOCK_FINDINGS = 100;

export function checkJavascript(data) {
  if (!data.raw?.ok) {
    const reason = data.raw?.error ?? `HTTP ${data.raw?.status ?? '?'}`;
    return { status: 'unavailable', findings: [finding('hint', 'js_unavailable', [reason])], data: null };
  }

  const rawText = normalizeText(data.raw.bodyText);
  let total = 0;
  let found = 0;
  const jsOnly = [];

  for (const block of data.blocks ?? []) {
    const text = normalizeText(block.text);
    if (text.length < MIN_LENGTH) continue;
    total += text.length;
    if (rawText.includes(text)) found += text.length;
    else jsOnly.push(block);
  }

  if (total === 0) {
    return { status: 'ok', findings: [finding('ok', 'js_noText')], data: { percent: null, jsOnlyCount: 0 } };
  }

  const percent = Math.floor((found / total) * 100);
  const level = percent >= 90 ? 'ok' : percent >= 50 ? 'hint' : 'problem';
  const findings = [finding(level, 'js_summary', [percent])];

  for (const block of jsOnly.slice(0, MAX_BLOCK_FINDINGS)) {
    findings.push(finding('hint', 'js_block', [], { targetId: block.id, excerpt: excerpt(block.text) }));
  }
  if (jsOnly.length > MAX_BLOCK_FINDINGS) {
    findings.push(finding('hint', 'js_moreBlocks', [jsOnly.length - MAX_BLOCK_FINDINGS]));
  }

  return { status: level, findings, data: { percent, jsOnlyCount: jsOnly.length } };
}
