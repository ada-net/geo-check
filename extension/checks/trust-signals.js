import { finding, worstLevel } from './finding.js';
import { parseJsonLdBlocks, nameOf } from '../lib/jsonld.js';

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;
// Date.parse misreads local formats such as 01.10.2025, so only ISO-like values get an age.
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

function firstFound(candidates) {
  for (const [value, source] of candidates) {
    if (value && String(value).trim()) return { value: String(value).trim(), source };
  }
  return null;
}

export function checkTrustSignals(data) {
  const { items } = parseJsonLdBlocks(data.jsonLd ?? []);
  // Resolves { '@id': ref } (common in @graph) to the node with that @id.
  const resolve = (value) => {
    if (Array.isArray(value)) return value.map(resolve);
    if (value && typeof value === 'object' && value['@id'] && value.name == null) {
      const target = items.find((item) => item.node !== value && item.node['@id'] === value['@id']);
      if (target) return target.node;
    }
    return value;
  };
  const fromJsonLd = (key) => {
    for (const item of items) {
      const value = nameOf(resolve(item.node[key]));
      if (value) return value;
    }
    return null;
  };
  const meta = data.meta ?? {};
  const trust = data.trust ?? {};
  const findings = [];

  const author = firstFound([
    [fromJsonLd('author'), 'JSON-LD'],
    [meta.author, 'meta author'],
    [trust.relAuthor, 'rel=author'],
    [trust.itempropAuthor, 'itemprop=author'],
    [trust.byline, 'byline'],
  ]);
  findings.push(author
    ? finding('ok', 'trust_authorFound', [author.value, author.source])
    : finding('hint', 'trust_authorMissing'));

  const published = firstFound([
    [fromJsonLd('datePublished'), 'JSON-LD'],
    [meta.published, 'article:published_time'],
    [trust.times?.find((time) => time.datetime)?.datetime, '<time>'],
  ]);
  findings.push(published
    ? finding('ok', 'trust_publishedFound', [published.value, published.source])
    : finding('hint', 'trust_publishedMissing'));

  const modified = firstFound([
    [fromJsonLd('dateModified'), 'JSON-LD'],
    [meta.modified, 'article:modified_time'],
  ]);
  if (!modified) {
    findings.push(finding('hint', 'trust_modifiedMissing'));
  } else {
    const age = ISO_DATE.test(modified.value) ? Date.parse(data.checkedAt) - Date.parse(modified.value) : NaN;
    const old = Number.isFinite(age) && age > ONE_YEAR_MS;
    findings.push(finding(old ? 'hint' : 'ok', old ? 'trust_modifiedOld' : 'trust_modifiedFound',
      [modified.value, modified.source]));
  }

  const count = trust.externalLinks?.count ?? 0;
  findings.push(count > 0
    ? finding('ok', 'trust_sourcesFound', [count])
    : finding('hint', 'trust_sourcesMissing'));

  return { status: worstLevel(findings), findings, data: null };
}
