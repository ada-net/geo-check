import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRobots, isAllowed, hasCloudflareManagedBlock } from '../../extension/lib/robots.js';

test('empty robots.txt allows everything', () => {
  const result = isAllowed(parseRobots(''), 'GPTBot', '/');
  assert.equal(result.allowed, true);
  assert.equal(result.groupType, 'none');
});

test('wildcard group applies when there is no specific group', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /intern/');
  assert.equal(isAllowed(groups, 'GPTBot', '/intern/seite').allowed, false);
  assert.equal(isAllowed(groups, 'GPTBot', '/blog').allowed, true);
});

test('specific group overrides the wildcard group', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /');
  assert.equal(isAllowed(groups, 'GPTBot', '/x').allowed, true);
  assert.equal(isAllowed(groups, 'ClaudeBot', '/x').allowed, false);
});

test('user agent matching is case-insensitive', () => {
  assert.equal(isAllowed(parseRobots('User-agent: gptbot\nDisallow: /'), 'GPTBot', '/').allowed, false);
});

test('several user agents share one group', () => {
  const groups = parseRobots('User-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /');
  assert.equal(isAllowed(groups, 'ClaudeBot', '/').allowed, false);
  assert.equal(isAllowed(groups, 'GPTBot', '/').allowed, false);
});

test('longest match wins and allow wins ties', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /shop\nAllow: /shop/produkte');
  assert.equal(isAllowed(groups, 'X', '/shop/produkte/1').allowed, true);
  assert.equal(isAllowed(groups, 'X', '/shop/kasse').allowed, false);
  const tie = parseRobots('User-agent: *\nDisallow: /a\nAllow: /a');
  assert.equal(isAllowed(tie, 'X', '/a').allowed, true);
});

test('supports * wildcard and $ end anchor', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /*.pdf$');
  assert.equal(isAllowed(groups, 'X', '/files/doc.pdf').allowed, false);
  assert.equal(isAllowed(groups, 'X', '/files/doc.pdf?x=1').allowed, true);
});

test('empty disallow allows everything and comments are ignored', () => {
  const groups = parseRobots('# Kommentar\nUser-agent: * # alle\nDisallow:');
  assert.equal(isAllowed(groups, 'X', '/').allowed, true);
});

test('reports the deciding rule', () => {
  const result = isAllowed(parseRobots('User-agent: GPTBot\nDisallow: /'), 'GPTBot', '/a');
  assert.deepEqual(result.rule, { type: 'disallow', pattern: '/' });
  assert.equal(result.groupType, 'specific');
});

test('detects the Cloudflare managed block', () => {
  assert.equal(hasCloudflareManagedBlock('# BEGIN Cloudflare Managed content\nUser-agent: GPTBot'), true);
  // Cloudflare writes "Managed content" in the BEGIN line and "Managed Content" in the END line.
  assert.equal(hasCloudflareManagedBlock('User-agent: GPTBot\nDisallow: /\n# END Cloudflare Managed Content'), true);
  assert.equal(hasCloudflareManagedBlock('User-agent: *'), false);
  assert.equal(hasCloudflareManagedBlock(null), false);
});

test('many wildcards do not cause catastrophic backtracking', () => {
  const groups = parseRobots(`User-agent: *\nDisallow: /${'*a'.repeat(20)}b`);
  const path = `/${'a'.repeat(39)}`;
  const start = performance.now();
  const result = isAllowed(groups, 'X', path);
  const elapsed = performance.now() - start;
  assert.equal(result.allowed, true);
  assert.ok(elapsed < 100, `took ${elapsed} ms`);
});

test('other keys between user-agent lines do not split the group', () => {
  const groups = parseRobots('User-agent: GPTBot\nCrawl-delay: 5\nUser-agent: CCBot\nDisallow: /');
  assert.equal(isAllowed(groups, 'GPTBot', '/').allowed, false);
  assert.equal(isAllowed(groups, 'CCBot', '/').allowed, false);
});

test('sitemap and unknown keys do not split the group', () => {
  const groups = parseRobots('User-agent: GPTBot\nSitemap: https://example.com/s.xml\nFoo: bar\nUser-agent: CCBot\nDisallow: /');
  assert.equal(isAllowed(groups, 'GPTBot', '/').allowed, false);
});

test('percent-encoding is normalised in pattern and path', () => {
  const umlaut = parseRobots('User-agent: *\nDisallow: /über');
  assert.equal(isAllowed(umlaut, 'X', '/%C3%BCber').allowed, false);
  assert.equal(isAllowed(umlaut, 'X', '/%c3%bcber').allowed, false);
  assert.equal(isAllowed(umlaut, 'X', '/über').allowed, false);
  const escaped = parseRobots('User-agent: *\nDisallow: /%3c');
  assert.equal(isAllowed(escaped, 'X', '/%3Cx').allowed, false);
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow: /%3C'), 'X', '/%3cx').allowed, false);
});

test('user agent value with version uses only the product token', () => {
  const groups = parseRobots('User-agent: GPTBot/1.0\nDisallow: /');
  assert.equal(isAllowed(groups, 'GPTBot', '/').allowed, false);
});

test('two groups for the same bot are merged', () => {
  const groups = parseRobots('User-agent: GPTBot\nDisallow: /a\n\nUser-agent: GPTBot\nDisallow: /b');
  assert.equal(isAllowed(groups, 'GPTBot', '/a').allowed, false);
  assert.equal(isAllowed(groups, 'GPTBot', '/b').allowed, false);
  assert.equal(isAllowed(groups, 'GPTBot', '/c').allowed, true);
});

test('rules before the first user-agent are ignored', () => {
  const groups = parseRobots('Disallow: /\nUser-agent: GPTBot\nDisallow: /intern');
  assert.equal(isAllowed(groups, 'GPTBot', '/').allowed, true);
  assert.equal(isAllowed(groups, 'X', '/').allowed, true);
});

test('$ in the middle of a pattern is literal', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /a$b');
  assert.equal(isAllowed(groups, 'X', '/a$b/c').allowed, false);
  assert.equal(isAllowed(groups, 'X', '/a').allowed, true);
});

test('longest match compares normalised pattern lengths', () => {
  // "/ü" normalises to "/%C3%BC" (7 chars), "/%C3%BCx" is 8 chars: the allow rule is longer.
  const groups = parseRobots('User-agent: *\nDisallow: /ü\nAllow: /%C3%BCx');
  const result = isAllowed(groups, 'X', '/%c3%bcx');
  assert.equal(result.allowed, true);
  assert.deepEqual(result.rule, { type: 'allow', pattern: '/%C3%BCx' });
});

test('/*$ matches every path', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /*$');
  assert.equal(isAllowed(groups, 'X', '/').allowed, false);
  assert.equal(isAllowed(groups, 'X', '/a/b?c=1').allowed, false);
  const anchored = parseRobots('User-agent: *\nDisallow: /a*$');
  assert.equal(isAllowed(anchored, 'X', '/b').allowed, true);
  assert.equal(isAllowed(anchored, 'X', '/abc').allowed, false);
});

test('reported rule keeps the original pattern', () => {
  const result = isAllowed(parseRobots('User-agent: *\nDisallow: /über'), 'X', '/%C3%BCber');
  assert.deepEqual(result.rule, { type: 'disallow', pattern: '/über' });
});

test('5000 rules with 50 wildcards each against a long path stay fast for all AI bots', async () => {
  const { AI_BOTS } = await import('../../extension/lib/ai-bots.js');
  const rule = `/${'a*'.repeat(50)}z`;
  const text = `User-agent: *\n${Array.from({ length: 5000 }, () => `Disallow: ${rule}`).join('\n')}`;
  const path = `/${'a'.repeat(1999)}`;
  const start = performance.now();
  const groups = parseRobots(text);
  for (const bot of AI_BOTS) assert.equal(isAllowed(groups, bot.token, path).allowed, true);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 2000, `took ${elapsed} ms`);
});
