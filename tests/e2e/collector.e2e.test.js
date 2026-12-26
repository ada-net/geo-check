import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from './server.js';
import { runChecks } from '../../extension/checks/index.js';

const COLLECTOR = fileURLToPath(new URL('../../extension/content/collector.js', import.meta.url));
let browser;
let server;
let baseUrl;

before(async () => {
  ({ server, url: baseUrl } = await startServer());
  // Playwright's own Chromium with a temporary profile, never the installed Google Chrome.
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.closeAllConnections();
  server?.close();
});

// Opens a page, injects the collector and hands the page to fn; always closes the page.
async function withCollector(path, fn, { base = baseUrl, timeoutMs } = {}) {
  const page = await browser.newPage();
  try {
    await page.goto(base + path);
    // Test-only override so timeout tests do not wait the full 10 seconds.
    if (timeoutMs) await page.evaluate((ms) => { globalThis.__geoCollectTimeoutMs = ms; }, timeoutMs);
    await page.addScriptTag({ path: COLLECTOR });
    return await fn(page);
  } finally {
    await page.close();
  }
}

async function collect(path, options) {
  const data = await withCollector(path, (page) => page.evaluate(() => globalThis.__geoCollect()), options);
  const results = Object.fromEntries(runChecks(data).map((result) => [result.id, result]));
  return { data, results };
}

const count = (result, code) => result.findings.filter((f) => f.code === code).length;

test('headings page: hierarchy, hidden, collapsed and JavaScript-only headings', async () => {
  const { data, results } = await collect('/headings.html');
  const headings = results.headings;
  assert.equal(count(headings, 'headings_multipleH1'), 1);
  assert.equal(count(headings, 'headings_jump'), 1);
  assert.equal(count(headings, 'headings_empty'), 1);
  assert.equal(count(headings, 'headings_hidden'), 2);
  assert.equal(count(headings, 'headings_collapsed'), 2);
  assert.equal(count(headings, 'headings_jsOnly'), 1);
  assert.ok(data.headings.every((h) => /^g\d+$/.test(h.id)));
});

test('javascript page: two blocks only via JavaScript, noscript fallback is not a false positive', async () => {
  const { results } = await collect('/javascript.html');
  const js = results.javascript;
  assert.notEqual(js.status, 'ok');
  const blocks = js.findings.filter((f) => f.code === 'js_block');
  assert.equal(blocks.length, 2);
  assert.ok(blocks[0].excerpt.includes('per JavaScript erzeugt'));
  assert.ok(blocks.every((f) => !f.excerpt.includes('<img')));
});

test('crawler access: robots.txt, Cloudflare and noindex', async () => {
  const { results } = await collect('/noindex.html');
  const crawler = results.crawler;
  // test-pages/robots.txt: the real Cloudflare block (6 training bots, 2 control entries)
  // plus PerplexityBot excluded by the site owner.
  assert.equal(count(crawler, 'crawler_blockedTraining'), 6);
  assert.equal(count(crawler, 'crawler_blockedControl'), 2);
  assert.equal(count(crawler, 'crawler_blocked'), 1);
  const level = (token) => crawler.data.bots.find((bot) => bot.token === token).level;
  assert.equal(level('GPTBot'), 'hint');
  assert.equal(level('PerplexityBot'), 'problem');
  assert.equal(level('OAI-SearchBot'), 'ok');
  assert.equal(count(crawler, 'crawler_cloudflareManaged'), 1);
  assert.equal(count(crawler, 'crawler_cloudflareDetected'), 1);
  assert.equal(count(crawler, 'crawler_metaRobots'), 1);
  assert.equal(count(crawler, 'crawler_xRobotsTag'), 1);
});

test('structured data and trust signals', async () => {
  const { results } = await collect('/structured-data.html');
  const structured = results.structured;
  assert.equal(count(structured, 'structured_invalid'), 1);
  assert.equal(count(structured, 'structured_item'), 2);
  assert.equal(count(structured, 'structured_jsOnly'), 1);
  assert.equal(count(structured, 'structured_microdata'), 1);
  const trust = results.trust;
  assert.deepEqual(trust.findings.map((f) => f.code), ['trust_authorFound', 'trust_publishedFound', 'trust_modifiedOld', 'trust_sourcesFound']);
});

test('missing trust signals', async () => {
  const { results } = await collect('/trust-missing.html');
  assert.deepEqual(results.trust.findings.map((f) => f.code),
    ['trust_authorMissing', 'trust_publishedMissing', 'trust_modifiedMissing', 'trust_sourcesMissing']);
  assert.deepEqual(results.structured.findings.map((f) => f.code), ['structured_none']);
});

const FAST = { timeoutMs: 500 };

test('raw fetch times out while reading a body that never finishes', { timeout: 5000 }, async () => {
  const { data } = await collect('/slow-page.html', FAST);
  assert.equal(data.raw.ok, false);
  assert.equal(data.raw.error, 'reason:timeout');
});

test('raw fetch that is redirected elsewhere is reported', async () => {
  const { data } = await collect('/redirect-me.html');
  assert.equal(data.raw.ok, false);
  assert.match(data.raw.error, /^reason:redirect:.*\/trust-missing\.html$/);
  assert.equal(data.raw.bodyText, '');
});

test('raw fetch that is not HTML is reported', async () => {
  const { data } = await collect('/json-raw.html');
  assert.equal(data.raw.ok, false);
  assert.equal(data.raw.error, 'reason:notHtml:application/json');
});

test('raw fetch larger than 10 MB is not read', { timeout: 5000 }, async () => {
  const { data } = await collect('/huge-raw.html', FAST);
  assert.equal(data.raw.ok, false);
  assert.equal(data.raw.error, 'reason:tooLarge');
});

test('robots.txt with an HTML body counts as missing; slow robots.txt times out', { timeout: 10000 }, async () => {
  const html = await startServer({ robots: 'html' });
  const slow = await startServer({ robots: 'slow' });
  try {
    const { data } = await collect('/trust-missing.html', { base: html.url });
    assert.deepEqual(data.robots, { status: 404, text: null, error: null });
    const { data: slowData } = await collect('/trust-missing.html', { base: slow.url, ...FAST });
    assert.deepEqual(slowData.robots, { status: null, text: null, error: 'reason:timeout' });
  } finally {
    for (const { server: s } of [html, slow]) { s.closeAllConnections(); s.close(); }
  }
});

test('visibility: opacity 0 is visible, until-found is collapsed, far off-screen is hidden', async () => {
  const { data } = await collect('/visibility.html');
  const byText = Object.fromEntries(data.headings.map((h) => [h.text.trim(), h.visibility]));
  assert.equal(byText['Eingeblendet per Animation'], 'visible');
  assert.equal(byText['Heading in hidden until-found'], 'collapsed');
  assert.equal(byText['Weit links außerhalb'], 'hidden');
});

// Carousel slides are in the HTML and appear after a click or swipe: "collapsed" (hint), not "hidden" (problem),
// and independent of the window width (the side panel makes the window narrower).
for (const width of [1280, 500]) {
  test(`visibility: carousel slides are collapsed, really hidden headings stay hidden (window ${width}px)`, async () => {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.goto(`${baseUrl}/carousel.html`);
      await page.addScriptTag({ path: COLLECTOR });
      const data = await page.evaluate(() => globalThis.__geoCollect());
      const byText = Object.fromEntries(data.headings.map((h) => [h.text.trim(), h.visibility]));
      assert.deepEqual(byText, {
        Karussells: 'visible',
        'Verschoben aktiv': 'visible',
        'Verschoben rechts': 'collapsed',
        'Verschoben weit rechts': 'collapsed',
        'Gestapelt aktiv': 'visible',
        'Gestapelt inaktiv': 'collapsed',
        'Wischen aktiv': 'visible',
        'Wischen rechts': 'collapsed',
        'Ebene aktiv': 'visible',
        'Ebene inaktiv': 'collapsed',
        'ARIA aktiv': 'visible',
        'ARIA inaktiv': 'collapsed',
        'Unten im Scrollbereich': 'visible',
        'Weit links außerhalb': 'hidden',
        'Wirklich versteckt': 'hidden',
        'Verstecktes Element ohne sichtbares Gegenstück': 'hidden',
      });
    } finally {
      await page.close();
    }
  });
}

test('the page is split into sections at its headings; title and language of the page', async () => {
  const { data } = await collect('/sections.html');
  assert.deepEqual(data.sections.map(({ level, heading }) => [level, heading]), [
    [null, ''],
    [1, 'Heizungswartung in Beispielstadt'],
    [2, 'Gut zu wissen'],
    [2, 'Unsere Leistungen'],
    [2, 'Wie oft muss eine Gasheizung gewartet werden?'],
    [2, 'Termine'],
    [4, 'Kosten der Wartung'],
    [2, 'Häufige Fragen'],
  ]);
  assert.equal(data.sections[0].text, 'Musterwerk ist ein Heizungsbetrieb in Beispielstadt.');
  assert.equal(data.sections[6].text, 'Leistung | Preis\nWartung Gasheizung | 149 Euro');
  // Collapsed text counts, permanently hidden text and form input do not.
  assert.equal(data.sections[7].text, 'Was passiert bei der Wartung?\nMusterwerk reinigt den Brenner und misst die Abgaswerte.\nRufen Sie uns an.');
  const all = JSON.stringify(data.sections);
  for (const text of ['Kopfzeile', 'Startseite', 'Rabattcode', 'Interner', 'Unsichtbarer', 'Eingabe', 'Werbung', 'Impressum', 'Fußzeile']) {
    assert.ok(!all.includes(text), text);
  }
  assert.ok(data.sections.every(({ id }) => /^g\d+$/.test(id)));
  assert.equal(data.title, 'Heizungswartung in Beispielstadt – Musterwerk');
  assert.equal(data.lang, 'de');
});

test('layout does not turn into text fragments: labels stay, decoration and overlays go, links are marked', async () => {
  const { data } = await collect('/sections-layout.html');
  assert.deepEqual(data.sections.map(({ heading, text }) => [heading, text]), [
    ['Fahrradkurse in Musterstadt', 'Beispielrad bietet Kurse an. <link>Mehr zu den Kursen</link>\n<link>Kurs buchen</link>'],
    ['Grundkurs', 'Für wen: alle ab 12 Jahren\nzwei Stunden auf dem Übungsplatz'],
    ['Das bringst du mit', '- Helm\n- Fahrrad\ngern auch geliehen\n<button>Liste drucken</button>\nZugeklappter Zusatz\n<button>Mehr</button>\nBeispielrad verleiht auch Räder.'],
  ]);
});

test('text added by JavaScript belongs to its section', async () => {
  const { data } = await collect('/demo.html');
  assert.match(data.sections.find(({ heading }) => heading === 'Common questions').text, /^How long does sourdough keep/);
});

test('byline only matches whole author/byline tokens on visible elements', async () => {
  const { data } = await collect('/trust-details.html');
  assert.equal(data.trust.byline, 'Von Erika Musterfrau');
});

test('external links are deduplicated, skip share buttons and prefer main', async () => {
  const { data } = await collect('/trust-details.html');
  assert.deepEqual(data.trust.externalLinks, {
    count: 2,
    samples: ['https://example.org/quelle', 'https://www.example.com/studie'],
  });
});

test('microdata name belongs to the item itself, not to a nested item', async () => {
  const { data } = await collect('/microdata.html');
  assert.deepEqual(data.microdata.map(({ type, name }) => ({ type, name })), [
    { type: 'https://schema.org/Product', name: 'Beispielprodukt' },
    { type: 'https://schema.org/Article', name: 'Beispielartikel' },
  ]);
});

test('a second run gives the same ids and the page gets no marker attributes', async () => {
  await withCollector('/headings.html', async (page) => {
    const idsOf = (data) => [
      ...data.headings, ...data.blocks, ...data.jsonLd, ...data.microdata, ...data.sections,
    ].map((item) => item.id);
    const first = idsOf(await page.evaluate(() => globalThis.__geoCollect()));
    const second = idsOf(await page.evaluate(() => globalThis.__geoCollect()));
    assert.deepEqual(second, first);
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-geo-id]').length), 0);
    const mapped = await page.evaluate(() => [...globalThis.__geoElements.keys()]);
    assert.deepEqual(mapped.sort(), [...new Set(second)].sort());
  });
});

test('non-HTML documents are reported as unsupported', async () => {
  const data = await withCollector('/robots.txt', (page) => page.evaluate(() => globalThis.__geoCollect()));
  assert.deepEqual(data, { unsupported: true });
});

test('collecting again clears old marks first', async () => {
  await withCollector('/headings.html', async (page) => {
    const hosts = await page.evaluate(async () => {
      const calls = [];
      globalThis.__geoHighlight = { clear: () => calls.push('clear') };
      await globalThis.__geoCollect();
      return calls;
    });
    assert.deepEqual(hosts, ['clear']);
  });
});
