import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from './server.js';
import { NEEDS_ACTIVATION } from '../../extension/lib/inject-errors.js';

const EXTENSION = fileURLToPath(new URL('../../extension/', import.meta.url));

test('extension loads and the side panel renders translated', async () => {
  // Separate temporary profile in Playwright's own Chromium, never the user's Chrome.
  const profile = await mkdtemp(join(tmpdir(), 'geo-check-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  try {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(`chrome-extension://${extensionId}/sidepanel/sidepanel.html`);

    const label = await page.locator('#check-btn').textContent();
    assert.ok(label && label !== 'ui_checkPage', 'button text is not translated');
    assert.equal(await page.locator('#csv-btn').isDisabled(), true);

    // The bot table uses the level from the check: same icon as the findings, purpose column, note.
    const table = await page.evaluate(async () => {
      const { renderResults } = await import('./render.js');
      const { checkCrawlerAccess } = await import('../checks/crawler-access.js');
      const text = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: Perplexity-User\nDisallow: /';
      const result = checkCrawlerAccess({ path: '/', robots: { status: 200, text, error: null }, meta: {}, raw: {} });
      const box = document.createElement('div');
      renderResults(box, [{ id: 'crawler', ...result }], { t: (key, params) => chrome.i18n.getMessage(key, params), onFindingClick() {} });
      const row = (token) => [...box.querySelectorAll('tr')].find((tr) => tr.querySelector('td.bot')?.firstChild.textContent === token);
      const describe = (tr) => ({
        access: tr.querySelector('td.access').className,
        icon: tr.querySelector('td.access svg.icon').getAttribute('class'),
        hidden: tr.querySelector('td.access .icon').getAttribute('aria-hidden'),
        note: Boolean(tr.querySelector('td.access .note')),
        purpose: tr.querySelector('td.purpose').textContent,
      });
      return {
        headers: box.querySelectorAll('th').length,
        gpt: describe(row('GPTBot')),
        user: describe(row('Perplexity-User')),
        ok: describe(row('OAI-SearchBot')),
        explain: Boolean(box.querySelector('.bots .explain')?.textContent),
        emoji: /[\u2600-\u27BF\u{1F300}-\u{1FAFF}]/u.test(box.textContent),
        infobox: Boolean(box.querySelector('.infobox')),
      };
    });
    assert.equal(table.headers, 3);
    assert.deepEqual(table.gpt, { access: 'access level-hint', icon: 'icon icon-hint', hidden: 'true', note: false, purpose: 'Training' });
    assert.equal(table.user.access, 'access level-problem');
    assert.equal(table.user.icon, 'icon icon-problem');
    assert.equal(table.user.note, true);
    assert.equal(table.ok.icon, 'icon icon-ok');
    assert.equal(table.explain, true);
    assert.equal(table.emoji, false);
    assert.equal(table.infobox, false);

    // Behind Cloudflare: an info box above the bot table replaces the finding in the list.
    const cloudflare = await page.evaluate(async () => {
      const { renderResults } = await import('./render.js');
      const { checkCrawlerAccess } = await import('../checks/crawler-access.js');
      const result = checkCrawlerAccess({
        path: '/', robots: { status: 200, text: 'User-agent: *\nAllow: /', error: null }, meta: {},
        raw: { ok: true, headers: { server: 'cloudflare' } },
      });
      const box = document.createElement('div');
      renderResults(box, [{ id: 'crawler', ...result }], { t: (key, params) => chrome.i18n.getMessage(key, params), onFindingClick() {} });
      const info = box.querySelector('.bots > .infobox');
      return {
        data: result.data.cloudflare,
        finding: result.findings.some((item) => item.code === 'crawler_cloudflareDetected'),
        infoFirst: info === box.querySelector('.bots').firstElementChild,
        text: info?.textContent,
        listed: [...box.querySelectorAll('.finding')].some((row) => row.textContent.includes(chrome.i18n.getMessage('crawler_cloudflareDetected'))),
        expected: chrome.i18n.getMessage('ui_cloudflareInfo'),
      };
    });
    assert.equal(cloudflare.data, true);
    assert.equal(cloudflare.finding, true);
    assert.equal(cloudflare.infoFirst, true);
    assert.equal(cloudflare.text, cloudflare.expected);
    assert.equal(cloudflare.listed, false);

    // Summary badges: plural and singular keys.
    const summary = await page.evaluate(async () => {
      const { renderSummary } = await import('./render.js');
      const t = (key, params) => chrome.i18n.getMessage(key, params);
      const box = document.createElement('div');
      renderSummary(box, [
        { id: 'headings', status: 'problem', findings: [{ level: 'problem' }, { level: 'problem' }, { level: 'hint' }] },
        { id: 'trust', status: 'ok', findings: [{ level: 'ok' }] },
      ], t);
      return {
        badges: [...box.children].map((badge) => [badge.className, badge.textContent]),
        expected: [t('ui_sumProblems', ['2']), t('ui_sumHintsOne'), t('ui_sumOkOne')],
        hidden: box.hidden,
      };
    });
    assert.deepEqual(summary.badges.map(([className]) => className), ['badge level-problem', 'badge level-hint', 'badge level-ok']);
    assert.deepEqual(summary.badges.map(([, text]) => text), summary.expected);
    assert.equal(summary.hidden, false);

    // The start screen shows three steps; the switch is a real checkbox with role="switch".
    const start = await page.evaluate(() => ({
      steps: [...document.querySelectorAll('#intro li')].map((li) => li.textContent.length > 0),
      role: document.getElementById('marks-toggle').getAttribute('role'),
      type: document.getElementById('marks-toggle').type,
      hint: !document.getElementById('access-hint').hidden,
    }));
    assert.deepEqual(start, { steps: [true, true, true], role: 'switch', type: 'checkbox', hint: true });

    // Loading state: while the injection is pending, the main button says "Checking …" and is locked.
    const busy = await page.evaluate(async () => {
      let release;
      const pending = new Promise((resolve) => { release = resolve; });
      const original = { query: chrome.tabs.query, execute: chrome.scripting.executeScript };
      chrome.tabs.query = async () => [{ id: 4242, url: 'https://example.com/' }];
      chrome.scripting.executeScript = async () => { await pending; throw new Error('Cannot access contents of the page'); };
      const button = document.getElementById('check-btn');
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const during = {
        disabled: button.disabled, busy: button.classList.contains('busy'), aria: button.getAttribute('aria-busy'),
        label: button.querySelector('.btn-label').textContent,
        spinner: getComputedStyle(button.querySelector('.spinner')).display,
      };
      release();
      await new Promise((resolve) => setTimeout(resolve, 20));
      const after = { disabled: button.disabled, busy: button.classList.contains('busy'), label: button.querySelector('.btn-label').textContent };
      chrome.tabs.query = original.query;
      chrome.scripting.executeScript = original.execute;
      return { during, after, checking: chrome.i18n.getMessage('ui_checkingButton'), idle: chrome.i18n.getMessage('ui_checkPage') };
    });
    assert.deepEqual(busy.during, { disabled: true, busy: true, aria: 'true', label: busy.checking, spinner: 'block' });
    assert.deepEqual(busy.after, { disabled: false, busy: false, label: busy.idle });

    // All sections start closed; opening one by click focuses its marks (JavaScript: no headings).
    const focus = await page.evaluate(async () => {
      const { renderResults } = await import('./render.js');
      const { marksFor } = await import('../lib/marks.js');
      const t = (key, params) => chrome.i18n.getMessage(key, params);
      const results = [
        { id: 'headings', status: 'problem', findings: [
          { level: 'problem', code: 'headings_jump', params: ['H1', 'H3'], targetId: 'h1' },
          { level: 'hint', code: 'headings_jsOnly', params: ['H2'], targetId: 'h2' },
        ] },
        { id: 'javascript', status: 'hint', findings: [
          { level: 'hint', code: 'js_summary', params: [60] },
          { level: 'hint', code: 'js_block', params: [], targetId: 'b1' },
        ] },
      ];
      const calls = [];
      let state = null;
      const box = document.createElement('div');
      document.body.append(box);
      renderResults(box, results, { t, onFindingClick() {}, onSectionToggle(id, open) {
        calls.push([id, open]);
        if (open) state = id; else if (state === id) state = null;
      } });
      const openAtStart = [...box.querySelectorAll('details')].filter((section) => section.open).length;
      const summary = box.querySelectorAll('summary')[1];
      summary.click();
      const opened = box.querySelectorAll('details')[1].open;
      const marks = marksFor(results, t, { focus: state, showAll: false });
      const legend = box.querySelector('.legend-js')?.textContent;
      summary.click();
      const afterClose = marksFor(results, t, { focus: state, showAll: false });
      box.remove();
      return { calls, openAtStart, opened, marks, legend, afterClose };
    });
    assert.equal(focus.openAtStart, 0);
    assert.deepEqual(focus.calls, [['javascript', true], ['javascript', false]]);
    assert.equal(focus.opened, true);
    assert.deepEqual(focus.marks.map((mark) => [mark.id, mark.kind]), [['b1', 'js']]);
    assert.ok(focus.marks.every((mark) => mark.label && mark.label !== 'ui_markJsOnly'));
    assert.ok(focus.legend);
    assert.deepEqual(focus.afterClose, []);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});

test('without a click on the icon Chrome refuses the injection with a recognizable message', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'geo-check-'));
  const { server, url } = await startServer();
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  try {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker');
    const extensionId = new URL(worker.url()).host;
    const target = await context.newPage();
    await target.goto(`${url}/headings.html`);
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${extensionId}/sidepanel/sidepanel.html`);
    // Without activeTab or a host permission the URL of the tab is hidden and scripting is refused.
    const outcome = await panel.evaluate(async () => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((candidate) => !candidate.url);
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => 1 });
        return { refused: false };
      } catch (error) {
        return { refused: true, message: error.message };
      }
    });
    assert.equal(outcome.refused, true);
    assert.match(outcome.message, NEEDS_ACTIVATION);
  } finally {
    await context.close();
    server.closeAllConnections();
    server.close();
    await rm(profile, { recursive: true, force: true });
  }
});
