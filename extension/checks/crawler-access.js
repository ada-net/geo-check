import { finding, worstLevel } from './finding.js';
import { parseRobots, isAllowed, hasCloudflareManagedBlock } from '../lib/robots.js';
import { AI_BOTS } from '../lib/ai-bots.js';

const BLOCKING_DIRECTIVES = ['noindex', 'nosnippet', 'none'];
const VALUE_DIRECTIVES = ['max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after'];

// Splits "googlebot: nosnippet" into prefix and directive. Value directives
// such as "max-snippet: 0" have no bot prefix.
function splitPrefix(part) {
  const directive = part.trim().toLowerCase();
  const colon = directive.indexOf(':');
  if (colon !== -1) {
    const head = directive.slice(0, colon).trim();
    if (!VALUE_DIRECTIVES.includes(head)) return { prefix: head, directive: directive.slice(colon + 1).trim() };
  }
  return { prefix: null, directive };
}

function blockingOf(directive) {
  if (BLOCKING_DIRECTIVES.includes(directive)) return directive;
  if (/^max-snippet\s*:\s*0$/.test(directive)) return 'max-snippet:0';
  return null;
}

// Returns the blocking directives as they should be reported (bot prefix kept,
// e.g. "googlebot: nosnippet"). In the X-Robots-Tag header a bot prefix applies
// to all following directives until the next prefix (carryPrefix).
function blockingDirectives(value, { carryPrefix = false } = {}) {
  const found = [];
  let current = null;
  for (const part of String(value ?? '').split(',')) {
    const { prefix, directive } = splitPrefix(part);
    if (prefix) current = prefix;
    const blocking = blockingOf(directive);
    if (!blocking) continue;
    const effective = prefix ?? (carryPrefix ? current : null);
    found.push(effective ? `${effective}: ${blocking}` : blocking);
  }
  return [...new Set(found)];
}

// Excluded training and control bots are a hint, excluded search and user bots a problem.
// Table and findings both use this level, so they always agree.
const BLOCKED_FINDING = {
  control: ['hint', 'crawler_blockedControl'],
  training: ['hint', 'crawler_blockedTraining'],
};
const blockedFinding = (bot) => BLOCKED_FINDING[bot.purpose] ?? ['problem', 'crawler_blocked'];

export function checkCrawlerAccess(data) {
  const findings = [];
  const robots = data.robots ?? {};
  let bots = null;

  if (typeof robots.text === 'string') {
    const groups = parseRobots(robots.text);
    bots = AI_BOTS.map((bot) => {
      const result = isAllowed(groups, bot.token, data.path ?? '/');
      const level = result.allowed ? 'ok' : blockedFinding(bot)[0];
      return { ...bot, allowed: result.allowed, level, rule: result.rule ? `${result.rule.type}: ${result.rule.pattern}` : null };
    });
    for (const bot of bots.filter((b) => !b.allowed)) {
      findings.push(finding(bot.level, blockedFinding(bot)[1], [bot.token, bot.vendor, bot.rule]));
    }
    if (bots.every((bot) => bot.allowed)) findings.push(finding('ok', 'crawler_allAllowed'));
    if (hasCloudflareManagedBlock(robots.text)) findings.push(finding('hint', 'crawler_cloudflareManaged'));
  } else if (robots.status >= 500 || robots.status === 429) {
    findings.push(finding('problem', 'crawler_robotsServerError', [robots.status]));
  } else if (robots.status >= 400) {
    findings.push(finding('hint', 'crawler_noRobots', [robots.status]));
  } else {
    findings.push(finding('hint', 'crawler_robotsUnavailable', [robots.error ?? `HTTP ${robots.status ?? '?'}`]));
  }

  const headers = data.raw?.headers ?? {};
  // data.cloudflare drives the badge and the info box in the side panel; the finding stays for the CSV.
  const cloudflare = Boolean(/cloudflare/i.test(headers.server ?? '') || headers['cf-ray']);
  if (cloudflare) {
    findings.push(finding('hint', 'crawler_cloudflareDetected'));
  }

  const metaFound = blockingDirectives((data.meta?.robots ?? []).join(','));
  if (metaFound.length) findings.push(finding('problem', 'crawler_metaRobots', [metaFound.join(', ')]));
  const headerFound = blockingDirectives(headers['x-robots-tag'], { carryPrefix: true });
  if (headerFound.length) findings.push(finding('problem', 'crawler_xRobotsTag', [headerFound.join(', ')]));

  return { status: worstLevel(findings), findings, data: { bots, robotsStatus: robots.status ?? null, cloudflare } };
}
