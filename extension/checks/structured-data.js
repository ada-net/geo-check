import { finding, worstLevel } from './finding.js';
import { parseJsonLdBlocks, nameOf } from '../lib/jsonld.js';

const squash = (value) => String(value ?? '').replace(/\s+/g, '');
const orDash = (value) => (value ? value : '–');

export function checkStructuredData(data) {
  const blocks = data.jsonLd ?? [];
  const findings = [];
  const items = [];
  const { items: parsed, errors } = parseJsonLdBlocks(blocks);

  const jsOnlyBlocks = new Set();
  if (data.raw?.ok) {
    const rawSet = new Set((data.raw.jsonLd ?? []).map(squash));
    for (const block of blocks) if (!rawSet.has(squash(block.text))) jsOnlyBlocks.add(block.id);
  }

  for (const error of errors) {
    findings.push(finding('problem', 'structured_invalid', [error.message]));
  }

  for (const item of parsed) {
    const entry = {
      source: 'json-ld',
      types: item.types,
      name: nameOf(item.node.name) || nameOf(item.node.headline),
      fields: Object.keys(item.node).filter((key) => !key.startsWith('@')).slice(0, 10),
      jsOnly: jsOnlyBlocks.has(item.blockId),
    };
    items.push(entry);
    findings.push(finding('ok', 'structured_item', [orDash(entry.types.join(', ')), orDash(entry.name)])); // No targetId: JSON-LD lives in a <script> without a visible location.
  }

  for (const blockId of jsOnlyBlocks) {
    findings.push(finding('hint', 'structured_jsOnly'));
  }

  for (const micro of data.microdata ?? []) {
    const types = String(micro.type ?? '').split(/\s+/).filter(Boolean)
      .map((type) => type.replace(/^(https?:\/\/schema\.org\/|schema:)/i, ''));
    items.push({ source: 'microdata', types, name: micro.name || '', fields: [], jsOnly: false });
    findings.push(finding('ok', 'structured_microdata', [orDash(types.join(', ')), orDash(micro.name)], { targetId: micro.id }));
  }

  if (items.length === 0 && errors.length === 0) findings.push(finding('hint', 'structured_none'));
  return { status: worstLevel(findings), findings, data: { items } };
}
