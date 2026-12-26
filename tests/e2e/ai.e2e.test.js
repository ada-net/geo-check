import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { startServer } from './server.js';
import { startFakeAi } from './fake-ai.js';
import { launchExtensionCopy } from './extension-copy.js';

// The tests in this file run in order and share one browser: the provider created in the first test
// is used by the side panel tests.
let pages;
let ai;
let browser;

before(async () => {
  pages = await startServer();
  ai = await startFakeAi();
  // Exactly the two local test servers (with port), nothing else.
  browser = await launchExtensionCopy({
    hostPermissions: [`${new URL(pages.url).origin}/*`, `${new URL(ai.url).origin}/*`],
  });
});

after(async () => {
  await browser?.context.close();
  if (browser) await rm(browser.work, { recursive: true, force: true });
  for (const server of [pages?.server, ai?.server]) {
    server?.closeAllConnections();
    server?.close();
  }
});

const message = (page, key, params) => page.evaluate(([k, p]) => chrome.i18n.getMessage(k, p), [key, params]);

test('settings: add an Ollama provider, test the connection, the key stays in the session', async () => {
  const page = await browser.context.newPage();
  page.on('dialog', (dialog) => dialog.accept());
  try {
    await page.goto(`chrome-extension://${browser.extensionId}/options/options.html`);
    await page.waitForSelector('#empty-providers:not([hidden])');
    await page.click('#add-provider');
    await page.selectOption('#f-type', 'claude');
    assert.equal(await page.isDisabled('#f-url'), true);
    assert.equal(await page.inputValue('#f-url'), 'https://api.anthropic.com/v1');
    await page.selectOption('#f-type', 'ollama');
    assert.equal(await page.isDisabled('#f-url'), false);
    await page.fill('#f-url', `${ai.url}/`);
    await page.fill('#f-name', 'Test-KI');
    await page.fill('#f-key', 'geheim-123');
    assert.equal(await page.locator('#f-remember').count(), 0);
    await page.click('#f-test');
    await page.waitForSelector('#f-test-result.ok');
    const models = await page.$$eval('#f-models option', (options) => options.map((option) => option.value));
    assert.deepEqual(models, ['broken-model', 'half-model', 'reject-model', 'slow-model', 'test-model']);
    assert.equal(ai.requests.at(-1).headers.authorization, 'Bearer geheim-123');
    await page.fill('#f-model', 'test-model');
    await page.click('#f-save');
    await page.waitForSelector('.provider:has-text("Test-KI")');

    const stored = await page.evaluate(async () => ({
      local: await chrome.storage.local.get(null),
      session: await chrome.storage.session.get(null),
    }));
    const [provider] = stored.local.aiProviders;
    assert.deepEqual(
      { type: provider.type, name: provider.name, baseUrl: provider.baseUrl, model: provider.model },
      { type: 'ollama', name: 'Test-KI', baseUrl: ai.url, model: 'test-model' },
    );
    assert.equal(stored.local.aiDefaultProvider, provider.id);
    assert.ok(!JSON.stringify(stored.local).includes('geheim-123'), 'the key is not stored permanently');
    assert.equal(stored.session[`aiKey:${provider.id}`], 'geheim-123');

    // Editing without typing a key keeps the stored key.
    await page.click('.provider button:has-text("' + (await message(page, 'ui_edit')) + '")');
    assert.equal(await page.getAttribute('#f-key', 'placeholder'), await message(page, 'ui_keyStored'));
    await page.click('#f-save');
    await page.waitForSelector('#provider-form', { state: 'hidden' });
    const session = await page.evaluate(() => chrome.storage.session.get(null));
    assert.equal(session[`aiKey:${provider.id}`], 'geheim-123');
  } finally {
    await page.close();
  }
});

test('settings: a provider of a cloud type needs a key', async () => {
  const page = await browser.context.newPage();
  try {
    await page.goto(`chrome-extension://${browser.extensionId}/options/options.html`);
    await page.click('#add-provider');
    await page.selectOption('#f-type', 'mistral');
    await page.fill('#f-model', 'irgendein-modell');
    // Chrome may show a permission prompt for api.mistral.ai in this copy; deny it automatically.
    await page.evaluate(() => { chrome.permissions.request = async () => false; });
    await page.click('#f-save');
    await page.waitForSelector('#f-message:not([hidden])');
    assert.equal(await page.textContent('#f-message'), await message(page, 'ui_keyRequired'));
    const { aiProviders } = await page.evaluate(() => chrome.storage.local.get('aiProviders'));
    assert.equal(aiProviders.length, 1);
  } finally {
    await page.close();
  }
});

// Opens a page and the side panel as a tab; the panel's "active tab" is that page. Hands both to fn.
async function withPanel(path, model, fn) {
  const url = `${pages.url}${path}`;
  const target = await browser.context.newPage();
  const panel = await browser.context.newPage();
  try {
    await target.goto(url);
    await panel.goto(`chrome-extension://${browser.extensionId}/sidepanel/sidepanel.html`);
    await panel.evaluate(async ([pageUrl, name]) => {
      const tab = (await chrome.tabs.query({})).find((candidate) => candidate.url === pageUrl);
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async (options) => (options?.active ? [tab] : query(options));
      const { aiProviders } = await chrome.storage.local.get('aiProviders');
      aiProviders[0].model = name;
      await chrome.storage.local.set({ aiProviders });
    }, [url, model]);
    await panel.click('#check-btn');
    await panel.waitForSelector('details[data-check="ai"]');
    await panel.click('details[data-check="ai"] > summary');
    await panel.waitForFunction((name) => document.querySelector('.ai-note')?.textContent.includes(name), model);
    await fn(panel, target);
  } finally {
    await target.close();
    await panel.close();
  }
}

const texts = (panel, selector) => panel.$$eval(selector, (nodes) => nodes.map((node) => node.textContent.replace(/\s+/g, ' ').trim()));
const finished = (panel) => panel.waitForFunction(() => !document.querySelector('.ai-run').disabled);

test('section check: problems with quote, missing information and suggestion', () => withPanel('/sections.html', 'test-model', async (panel) => {
  assert.equal(await panel.textContent('.ai-note'), await message(panel, 'ui_aiSendsTo', ['8', '2', 'Test-KI', 'test-model']));
  const before = ai.requests.length;
  await panel.click('.ai-run');
  await finished(panel);

  assert.deepEqual(await texts(panel, '.ai-summary .badge'), [
    await message(panel, 'ui_aiSummaryProblems', ['2']), await message(panel, 'ui_aiSummaryTips', ['1']), await message(panel, 'ui_aiSummaryOk', ['5']),
  ]);
  const cards = await texts(panel, '.ai-section.has-problems');
  assert.equal(cards.length, 2);
  assert.match(cards[0], /H2 ?Gut zu wissen/);
  assert.match(cards[0], /Wie oben erwähnt/);
  assert.match(cards[0], /H2 ?Für wen gilt das Angebot\?/);
  assert.match(cards[1], /Leistung, Zielgruppe/);
  assert.deepEqual(await texts(panel, '.ai-section .gap'), ['[Leistung]', '[Zielgruppe]']);
  assert.deepEqual(await texts(panel, '.ai-numbers'), [await message(panel, 'ui_aiUnknownNumbers', ['1987'])]);
  const lastPrompt = ai.requests.at(-1).body.messages.at(-1).content;
  assert.deepEqual(JSON.parse(lastPrompt.slice(lastPrompt.indexOf('{'))).names, ['Musterwerk']);
  const tips = await texts(panel, '.ai-section.has-tips');
  assert.equal(tips.length, 1);
  assert.ok(tips[0].includes(await message(panel, 'ui_aiTip', [await message(panel, 'ui_aiCheck_answerFirst')])));
  assert.equal((await texts(panel, '.ai-ok .ai-section')).length, 5);
  assert.equal(await panel.$('.ai-allgood'), null);

  const sent = ai.requests.slice(before).filter((request) => request.path === '/v1/chat/completions');
  assert.equal(sent.length, 2);
  const body = JSON.stringify(sent.map((request) => request.body));
  assert.ok(!body.includes('sections.html') && !body.includes('127.0.0.1'), 'the page address is not sent');
  assert.ok(!body.includes('Rabattcode') && !body.includes('Eingabe der Kundin'), 'hidden parts and input are not sent');
  assert.equal(sent[0].headers.authorization, 'Bearer geheim-123');
}));

test('section check: a click on the heading jumps to the section', () => withPanel('/sections.html', 'test-model', async (panel, target) => {
  await target.setViewportSize({ width: 800, height: 200 });
  await panel.click('.ai-run');
  await finished(panel);
  await panel.click('.ai-section.has-problems .ai-jump');
  await target.waitForFunction(() => window.scrollY > 0);
}));

test('section check: an unreadable packet is "not checked" and can be repeated', () => withPanel('/sections.html', 'half-model', async (panel) => {
  await panel.click('.ai-run');
  await finished(panel);
  assert.equal(await panel.textContent('.ai-error p'), await message(panel, 'ui_aiErr_badResponse'));
  assert.equal((await texts(panel, '.ai-unchecked .ai-section')).length, 2);
  assert.equal((await texts(panel, '.ai-section.has-problems')).length, 2);

  const before = ai.requests.length;
  await panel.click('.ai-retry');
  await finished(panel);
  assert.equal(ai.requests.length - before, 1);
}));

test('section check: errors are explained and nothing counts as ok', async () => {
  for (const [model, key] of [['reject-model', 'ui_aiErr_originRejected'], ['broken-model', 'ui_aiErr_badResponse']]) {
    await withPanel('/demo.html', model, async (panel) => {
      await panel.click('.ai-run');
      await panel.waitForSelector('.ai-error:not([hidden])');
      await finished(panel);
      // For Ollama the message names exactly this extension, not all extensions.
      const params = key === 'ui_aiErr_originRejected' ? [`chrome-extension://${browser.extensionId}`] : [];
      const shown = await panel.textContent('.ai-error p');
      assert.equal(shown, await message(panel, key, params));
      if (params.length) assert.ok(shown.includes(params[0]));
      assert.equal(await panel.$('.ai-ok'), null);
      assert.equal(await panel.$('.ai-allgood'), null);
    });
  }
});

test('section check: "all fine" only when everything was checked', () => withPanel('/demo.html', 'test-model', async (panel) => {
  await panel.click('.ai-run');
  await finished(panel);
  assert.equal(await panel.textContent('.ai-allgood'), await message(panel, 'ui_aiAllGood'));
}));

test('section check: a slow request can be cancelled', () => withPanel('/demo.html', 'slow-model', async (panel) => {
  await panel.click('.ai-run');
  await panel.waitForSelector('.ai-cancel:not([hidden])');
  assert.equal(await panel.isDisabled('.ai-run'), true);
  // The seconds count up, so a slow model does not look like a frozen panel.
  // A late timer may skip a second, so any count from 2 on is fine.
  const running = await Promise.all(['2', '3', '4', '5'].map((seconds) => message(panel, 'ui_aiRunning', ['1', '1', seconds])));
  await panel.waitForFunction((texts) => texts.includes(document.querySelector('.ai-run').textContent), running, { timeout: 5000 });
  await panel.click('.ai-cancel');
  await finished(panel);
  assert.equal(await panel.isHidden('.ai-cancel'), true);
  assert.equal(await panel.isHidden('.ai-error'), true);
}));

test('scripts running in web pages cannot read the storage, the extension pages can', async () => {
  const options = await browser.context.newPage();
  const site = await browser.context.newPage();
  try {
    await options.goto(`chrome-extension://${browser.extensionId}/options/options.html`);
    await options.evaluate(() => chrome.storage.local.set({ probe: 'geheim-456' }));
    await site.goto(`${pages.url}/sections.html`);
    const inPage = await options.evaluate(async (url) => {
      const tab = (await chrome.tabs.query({})).find((item) => item.url === url);
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: async () => {
          const read = (area) => chrome.storage[area].get(null).then(() => 'readable', () => 'denied');
          return [await read('local'), await read('session')];
        },
      });
      return result;
    }, site.url());
    assert.deepEqual(inPage, ['denied', 'denied']);
    assert.equal(await options.evaluate(async () => (await chrome.storage.local.get('probe')).probe), 'geheim-456');
  } finally {
    await options.evaluate(() => chrome.storage.local.remove('probe')).catch(() => {});
    await options.close();
    await site.close();
  }
});

test('settings: an entered key is never sent to another address and is deleted when the address changes', async () => {
  const page = await browser.context.newPage();
  const before = await page.goto(`chrome-extension://${browser.extensionId}/options/options.html`)
    .then(() => page.evaluate(() => chrome.storage.local.get(null)));
  try {
    await page.evaluate(async () => {
      await chrome.storage.local.set({
        aiProviders: [{ id: 'move', type: 'mistral', name: 'Umzug', baseUrl: 'https://api.mistral.ai/v1', model: 'test-model' }],
      });
      await chrome.storage.session.set({ 'aiKey:move': 'geheim-789' });
    });
    await page.reload();
    await page.click(`.provider button:has-text("${await message(page, 'ui_edit')}")`);
    const stored = await message(page, 'ui_keyStored');
    await page.waitForFunction((text) => document.querySelector('#f-key').placeholder === text, stored);
    await page.selectOption('#f-type', 'ollama');
    await page.fill('#f-url', ai.url);
    assert.equal(await page.getAttribute('#f-key', 'placeholder'), '');
    // Back at the old address the stored key counts again.
    await page.selectOption('#f-type', 'mistral');
    assert.equal(await page.getAttribute('#f-key', 'placeholder'), stored);

    await page.selectOption('#f-type', 'ollama');
    await page.fill('#f-url', ai.url);
    await page.click('#f-test');
    await page.waitForSelector('#f-test-result.ok');
    assert.equal(ai.requests.at(-1).path, '/v1/models');
    assert.equal(ai.requests.at(-1).headers.authorization, undefined);
    await page.evaluate(() => {
      globalThis.removed = [];
      chrome.permissions.remove = async ({ origins }) => { globalThis.removed.push(...origins); return true; };
    });
    await page.click('#f-save');
    await page.waitForSelector('#provider-form', { state: 'hidden' });
    // The permission for the address that is no longer used is given back.
    await page.waitForSelector('#list-message:not([hidden])');
    assert.deepEqual(await page.evaluate(() => globalThis.removed), ['https://api.mistral.ai/*']);
    const after = await page.evaluate(() => chrome.storage.local.get(null));
    assert.equal(after.aiProviders[0].baseUrl, ai.url);
    const session = await page.evaluate(() => chrome.storage.session.get(null));
    assert.equal(session['aiKey:move'], undefined);
  } finally {
    await page.evaluate(async (data) => {
      await chrome.storage.local.clear();
      await chrome.storage.local.set(data);
      await chrome.storage.session.remove('aiKey:move');
    }, before).catch(() => {});
    await page.close();
  }
});

test('settings: an unencrypted address on another device gets a warning, but is allowed', async () => {
  const page = await browser.context.newPage();
  try {
    await page.goto(`chrome-extension://${browser.extensionId}/options/options.html`);
    await page.click('#add-provider');
    await page.selectOption('#f-type', 'ollama');
    const warning = await message(page, 'ui_urlUnencrypted');
    assert.ok(warning);
    const hint = () => page.textContent('#f-url-hint');
    assert.equal(await hint(), '');
    await page.fill('#f-url', 'http://192.168.1.20:11434/v1');
    assert.equal(await hint(), warning);
    assert.equal(await page.isEnabled('#f-save'), true);
    await page.fill('#f-url', 'https://192.168.1.20:11434/v1');
    assert.equal(await hint(), '');
    await page.selectOption('#f-type', 'mistral');
    assert.equal(await hint(), await message(page, 'ui_urlFixed'));
  } finally {
    await page.close();
  }
});

test('a key stored by an older version is deleted when the extension starts', async () => {
  const page = await browser.context.newPage();
  try {
    await page.goto(`chrome-extension://${browser.extensionId}/options/options.html`);
    const before = await page.evaluate(() => chrome.storage.local.get('aiProviders'));
    await page.evaluate(() => chrome.storage.local.set({ 'aiKey:old': 'geheim-alt' }));
    // Stop the service worker; the next connection starts it again.
    const cdp = await browser.context.browser()?.newBrowserCDPSession() ?? await browser.context.newCDPSession(page);
    const { targetInfos } = await cdp.send('Target.getTargets');
    const worker = targetInfos.find(({ type, url }) => type === 'service_worker' && url.includes(browser.extensionId));
    if (worker) await cdp.send('Target.closeTarget', { targetId: worker.targetId });
    await page.evaluate(() => { chrome.runtime.connect({ name: 'wake' }); });
    // waitForFunction does not wait for async storage calls, so poll here.
    const stillThere = () => page.evaluate(async () => 'aiKey:old' in (await chrome.storage.local.get(null)));
    for (let i = 0; i < 30 && (await stillThere()); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(await stillThere(), false);
    assert.deepEqual(await page.evaluate(() => chrome.storage.local.get('aiProviders')), before);
  } finally {
    await page.evaluate(() => chrome.storage.local.remove('aiKey:old')).catch(() => {});
    await page.close();
  }
});
