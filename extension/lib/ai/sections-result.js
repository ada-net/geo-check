import { AiError } from './errors.js';
import { SECTION_CHECKS } from './section-checks.js';
import { packetMaterial, isTruncated } from './sections-prompt.js';
import { excerpt, normalizeText } from '../text.js';

// Checks the AI answer strictly before anything is shown. What the AI did not answer properly is
// "unchecked", never "ok". Everything is shown later as plain text only.
const WHY_MAX = 300;
const QUOTE_MAX = 300;
const MISSING_MAX = 5;
const MISSING_LENGTH = 80;
const TEXT_MAX = 1200;
const HEADING_MAX = 200;

// The marks the collector puts around links and buttons (content/collector.js).
const withoutMarks = (value) => value.replace(/<\/?(?:link|button)>/g, '');
const line = (value) => (typeof value === 'string' ? withoutMarks(value).replace(/\s+/g, ' ').trim() : '');
// Models change quotation marks and add "…" when they copy a passage.
const comparable = (value) => normalizeText(withoutMarks(value)).replace(/(^|\s)- /g, '$1').replace(/[„“”"«»‚‘’']/g, "'").replace(/^(…|\.\.\.)\s*|\s*(…|\.\.\.)$/g, '');

// "The most important statement first" makes no sense for one or two sentences.
const isShort = (section) => (section.text.match(/[.!?…](?=\s|$)/g) ?? []).length <= 2;

// Points that do not apply, whatever the AI answers.
const isExcluded = (section, check) => (check === 'heading' && section.level === null)
  || (check === 'answerFirst' && section.text !== '' && isShort(section));

function mayBeNa(section, check) {
  if (check === 'heading') return false;
  return section.text === '' || check === 'facts' || check === 'answerFirst';
}

function parseProblem(problem, source) {
  const why = line(problem?.why);
  if (!SECTION_CHECKS.includes(problem?.check) || !why) return null;
  const quote = line(problem.quote);
  if (quote && !source.includes(comparable(quote))) return null;
  const missing = (Array.isArray(problem.missing) ? problem.missing : []).map(line).filter(Boolean);
  return {
    check: problem.check,
    quote: excerpt(quote, QUOTE_MAX),
    why: excerpt(why, WHY_MAX),
    missing: missing.slice(0, MISSING_MAX).map((item) => excerpt(item, MISSING_LENGTH)),
  };
}

const numbersIn = (text) => text.match(/\d+(?:[.,:]\d+)*/g) ?? [];

function parseSuggestion(suggestion, section, knownNumbers) {
  let text = typeof suggestion?.text === 'string' ? withoutMarks(suggestion.text).trim() : '';
  if ([...text].length > TEXT_MAX) text = '';
  const level = suggestion?.heading?.level;
  const headingText = line(suggestion?.heading?.text);
  const usable = section.level !== null && Number.isInteger(level) && level >= 1 && level <= 6
    && headingText !== '' && [...headingText].length <= HEADING_MAX
    && !(level === section.level && headingText === line(section.heading));
  const heading = usable ? { level, text: headingText } : null;
  if (!text && !heading) return null;
  // Gaps in brackets and the numbering of a list are no claims.
  const claims = `${heading?.text ?? ''}\n${text}`.replace(/\[[^\]]*\]/g, ' ').replace(/^\s*\d+[.)]\s/gm, ' ');
  const unknownNumbers = [...new Set(numbersIn(claims))].filter((number) => !knownNumbers.has(number));
  return { heading, text: text || null, unknownNumbers };
}

function parseSection(entry, section, knownNumbers) {
  const source = comparable(`${section.heading}\n${section.text}`);
  const problems = (Array.isArray(entry?.problems) ? entry.problems : [])
    .map((problem) => parseProblem(problem, source))
    .filter((problem) => problem && !isExcluded(section, problem.check));
  const checks = {};
  for (const check of SECTION_CHECKS) {
    const value = entry?.checks?.[check];
    if (problems.some((problem) => problem.check === check)) checks[check] = value === 'problem' ? 'problem' : 'tip';
    else if (isExcluded(section, check)) checks[check] = 'na';
    else if (value === 'ok' || (value === 'na' && mayBeNa(section, check))) checks[check] = value;
    else checks[check] = 'unchecked';
  }
  return {
    checks,
    problems: problems.map((problem) => ({ ...problem, level: checks[problem.check] })),
    suggestion: problems.length ? parseSuggestion(entry.suggestion, section, knownNumbers) : null,
    truncated: isTruncated(section),
  };
}

export function uncheckedResults(page, indices) {
  return new Map(indices.map((index) => [index, parseSection(null, page.sections[index], new Set())]));
}

// Map: section number -> result, for every section of the packet.
export function parseSectionsResult(answer, page, indices) {
  if (!Array.isArray(answer?.sections)) throw new AiError('badResponse');
  const results = uncheckedResults(page, indices);
  const knownNumbers = new Set(numbersIn(packetMaterial(page, indices)));
  const seen = new Set();
  let usable = false;
  for (const entry of answer.sections) {
    const index = entry?.index;
    if (!results.has(index) || seen.has(index)) continue;
    seen.add(index);
    const section = page.sections[index];
    const result = parseSection(entry, section, knownNumbers);
    results.set(index, result);
    usable ||= SECTION_CHECKS.some((check) => result.checks[check] !== 'unchecked' && !isExcluded(section, check));
  }
  if (!usable) throw new AiError('badResponse');
  return results;
}
