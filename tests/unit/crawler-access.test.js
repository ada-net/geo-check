import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCrawlerAccess } from '../../extension/checks/crawler-access.js';
import { AI_BOTS } from '../../extension/lib/ai-bots.js';
import { makeData, rawWith, codes } from './helpers.js';

const robots = (text, status = 200) => ({ status, text, error: null });
const allowAll = robots('User-agent: *\nAllow: /');

test('all bots allowed', () => {
  const result = checkCrawlerAccess(makeData({ robots: allowAll }));
  assert.deepEqual(codes(result), ['crawler_allAllowed']);
  assert.equal(result.status, 'ok');
  assert.equal(result.data.bots.length, AI_BOTS.length);
});

test('blocked bot is a problem and names the rule', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots('User-agent: OAI-SearchBot\nDisallow: /') }));
  const item = result.findings.find((f) => f.code === 'crawler_blocked');
  assert.deepEqual(item.params, ['OAI-SearchBot', 'OpenAI', 'disallow: /']);
  assert.equal(item.level, 'problem');
  assert.equal(result.status, 'problem');
});

test('blocked user bot is a problem', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots('User-agent: ChatGPT-User\nDisallow: /') }));
  assert.deepEqual(codes(result), ['crawler_blocked']);
  assert.equal(result.status, 'problem');
});

test('blocked training bot is only a hint', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots('User-agent: GPTBot\nDisallow: /') }));
  assert.deepEqual(codes(result), ['crawler_blockedTraining']);
  assert.deepEqual(result.findings[0].params, ['GPTBot', 'OpenAI', 'disallow: /']);
  assert.equal(result.findings[0].level, 'hint');
  assert.equal(result.status, 'hint');
});

test('Amazon bots have the right purposes', () => {
  const purpose = (token) => AI_BOTS.find((bot) => bot.token === token)?.purpose;
  assert.equal(purpose('Amazonbot'), 'training');
  assert.equal(purpose('Amzn-SearchBot'), 'search');
  assert.equal(purpose('Amzn-User'), 'user');
  assert.ok(AI_BOTS.filter((bot) => bot.token.startsWith('Amzn')).every((bot) => bot.vendor === 'Amazon'));
});

test('blocking Google-Extended is only a hint', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots('User-agent: Google-Extended\nDisallow: /') }));
  assert.deepEqual(codes(result), ['crawler_blockedControl']);
  assert.equal(result.status, 'hint');
});

test('uses the path of the checked page', () => {
  const result = checkCrawlerAccess(makeData({ path: '/intern/x', robots: robots('User-agent: *\nDisallow: /intern/') }));
  assert.equal(result.data.bots.every((bot) => !bot.allowed), true);
});

test('detects the Cloudflare managed block', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots('# BEGIN Cloudflare Managed content\nUser-agent: *\nAllow: /') }));
  assert.ok(codes(result).includes('crawler_cloudflareManaged'));
});

test('missing robots.txt', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots(null, 404) }));
  assert.deepEqual(codes(result), ['crawler_noRobots']);
  assert.deepEqual(result.findings[0].params, ['404']);
  assert.equal(result.data.bots, null);
});

test('robots.txt server error counts as full block', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots(null, 503) }));
  assert.deepEqual(codes(result), ['crawler_robotsServerError']);
  assert.equal(result.status, 'problem');
});

test('robots.txt network error', () => {
  const result = checkCrawlerAccess(makeData({ robots: { status: null, text: null, error: 'reason:timeout' } }));
  assert.deepEqual(codes(result), ['crawler_robotsUnavailable']);
  assert.deepEqual(result.findings[0].params, ['reason:timeout']);
});

test('detects Cloudflare from response headers', () => {
  const result = checkCrawlerAccess(makeData({ robots: allowAll, raw: rawWith({ headers: { 'cf-ray': 'abc-ZRH' } }) }));
  assert.ok(codes(result).includes('crawler_cloudflareDetected'));
  const viaServer = checkCrawlerAccess(makeData({ robots: allowAll, raw: rawWith({ headers: { server: 'cloudflare' } }) }));
  assert.ok(codes(viaServer).includes('crawler_cloudflareDetected'));
  assert.equal(result.data.cloudflare, true);
  assert.equal(viaServer.data.cloudflare, true);
  const plain = checkCrawlerAccess(makeData({ robots: allowAll, raw: rawWith({ headers: { server: 'nginx' } }) }));
  assert.equal(plain.data.cloudflare, false);
  assert.ok(!codes(plain).includes('crawler_cloudflareDetected'));
});

test('meta robots and X-Robots-Tag directives', () => {
  const result = checkCrawlerAccess(makeData({
    robots: allowAll,
    meta: { ...makeData().meta, robots: ['noindex, follow'] },
    raw: rawWith({ headers: { 'x-robots-tag': 'googlebot: nosnippet, max-snippet:50' } }),
  }));
  assert.deepEqual(result.findings.find((f) => f.code === 'crawler_metaRobots').params, ['noindex']);
  assert.deepEqual(result.findings.find((f) => f.code === 'crawler_xRobotsTag').params, ['googlebot: nosnippet']);
  assert.equal(result.status, 'problem');
});

const directivesOf = (meta, header) => {
  const result = checkCrawlerAccess(makeData({
    robots: allowAll,
    meta: { ...makeData().meta, robots: meta },
    raw: rawWith({ headers: header ? { 'x-robots-tag': header } : {} }),
  }));
  return {
    meta: result.findings.find((f) => f.code === 'crawler_metaRobots')?.params ?? null,
    header: result.findings.find((f) => f.code === 'crawler_xRobotsTag')?.params ?? null,
  };
};

test('max-snippet:0 counts as blocking', () => {
  assert.deepEqual(directivesOf(['max-snippet:0']).meta, ['max-snippet:0']);
  assert.deepEqual(directivesOf(['max-snippet : 0']).meta, ['max-snippet:0']);
  assert.deepEqual(directivesOf([], 'googlebot: max-snippet: 0').header, ['googlebot: max-snippet:0']);
  assert.equal(directivesOf(['max-snippet:10']).meta, null);
  assert.equal(directivesOf(['max-snippet:-1']).meta, null);
});

test('none directive is blocking', () => {
  assert.deepEqual(directivesOf(['none']).meta, ['none']);
});

test('unavailable_after is not blocking', () => {
  assert.equal(directivesOf([], 'unavailable_after: 25 Jun 2010 15:00:00 PST').header, null);
});

test('duplicate noindex in meta is reported once', () => {
  assert.deepEqual(directivesOf(['noindex', 'NOINDEX, follow']).meta, ['noindex']);
});

test('robots.txt status 429 counts as server error', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots(null, 429) }));
  assert.deepEqual(codes(result), ['crawler_robotsServerError']);
  assert.deepEqual(result.findings[0].params, ['429']);
  assert.equal(result.status, 'problem');
});

test('robots.txt status 403 counts as missing', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots(null, 403) }));
  assert.deepEqual(codes(result), ['crawler_noRobots']);
  assert.equal(result.status, 'hint');
});

test('empty robots.txt allows all bots', () => {
  const result = checkCrawlerAccess(makeData({ robots: robots('') }));
  assert.deepEqual(codes(result), ['crawler_allAllowed']);
  assert.equal(result.data.bots.every((bot) => bot.allowed), true);
});

test('X-Robots-Tag bot prefix applies to following directives until the next prefix', () => {
  assert.deepEqual(directivesOf([], 'googlebot: nosnippet, noindex').header, ['googlebot: nosnippet, googlebot: noindex']);
  assert.deepEqual(directivesOf([], 'googlebot: nosnippet, otherbot: noindex, none').header,
    ['googlebot: nosnippet, otherbot: noindex, otherbot: none']);
  assert.deepEqual(directivesOf([], 'googlebot: max-snippet: 0, noindex').header,
    ['googlebot: max-snippet:0, googlebot: noindex']);
  assert.equal(directivesOf([], 'googlebot: unavailable_after: 25 Jun 2010 15:00:00 PST, follow').header, null);
});

test('meta robots values do not carry a prefix over to the next directive', () => {
  assert.deepEqual(directivesOf(['googlebot: nosnippet, noindex']).meta, ['googlebot: nosnippet, noindex']);
});

test('every bot carries a level that matches its finding', () => {
  const text = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: Google-Extended\nDisallow: /\n\nUser-agent: OAI-SearchBot\nDisallow: /';
  const result = checkCrawlerAccess(makeData({ robots: robots(text) }));
  const level = (token) => result.data.bots.find((bot) => bot.token === token).level;
  assert.equal(level('GPTBot'), 'hint');
  assert.equal(level('Google-Extended'), 'hint');
  assert.equal(level('OAI-SearchBot'), 'problem');
  assert.equal(level('ClaudeBot'), 'ok');
  for (const bot of result.data.bots.filter((b) => !b.allowed)) {
    assert.equal(result.findings.find((f) => f.params?.[0] === bot.token).level, bot.level, bot.token);
  }
  assert.ok(result.data.bots.filter((b) => b.allowed).every((b) => b.level === 'ok'));
});

test('blocked user and search bots are problems, also the new ones', () => {
  for (const token of ['Applebot', 'DuckAssistBot', 'meta-externalfetcher', 'MistralAI-User']) {
    const result = checkCrawlerAccess(makeData({ robots: robots(`User-agent: ${token}\nDisallow: /`) }));
    assert.deepEqual(codes(result), ['crawler_blocked'], token);
  }
});

test('bot list is consistent and documents robots.txt behaviour', () => {
  const tokens = AI_BOTS.map((bot) => bot.token.toLowerCase());
  assert.equal(new Set(tokens).size, tokens.length);
  for (const bot of AI_BOTS) {
    assert.ok(['training', 'search', 'user', 'control'].includes(bot.purpose), bot.token);
    assert.ok([true, false, 'partial', undefined].includes(bot.respectsRobots), bot.token);
  }
  const respects = (token) => AI_BOTS.find((bot) => bot.token === token)?.respectsRobots;
  assert.equal(respects('ChatGPT-User'), 'partial');
  assert.equal(respects('Perplexity-User'), false);
  assert.equal(respects('Amzn-User'), 'partial');
  assert.equal(respects('meta-externalfetcher'), 'partial');
  assert.equal(respects('ClaudeBot'), true);
});

test('detects the real Cloudflare managed block and keeps the site owner rules', () => {
  const text = [
    '# BEGIN Cloudflare Managed content', '', 'User-Agent: *', 'Content-signal: search=yes, ai-train=no, use=reference', 'Allow: /', '',
    'User-agent: GPTBot', 'Disallow: /', '', 'User-agent: Google-Extended', 'Disallow: /', '',
    '# END Cloudflare Managed Content', '', 'User-agent: PerplexityBot', 'Disallow: /',
  ].join('\n');
  const result = checkCrawlerAccess(makeData({ robots: robots(text) }));
  const level = (token) => result.data.bots.find((bot) => bot.token === token).level;
  assert.ok(codes(result).includes('crawler_cloudflareManaged'));
  assert.equal(level('GPTBot'), 'hint');
  assert.equal(level('Google-Extended'), 'hint');
  assert.equal(level('PerplexityBot'), 'problem');
  assert.equal(level('OAI-SearchBot'), 'ok');
});
