// Takes the README screenshots with the invented demo page test-pages/demo.html.
// Runs in Playwright's own Chromium with a temporary profile, never in the user's Chrome.
//
//   node scripts/screenshots.js   →   docs/screenshots/*.png
//
// The real extension only uses activeTab (a click on the toolbar icon), which automation cannot do.
// So a temporary copy of the extension gets a host permission for the invented demo domain only.
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from '../tests/e2e/server.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = join(ROOT, 'docs', 'screenshots');
const HOST = 'example-bakery.example'; // .example is reserved for documentation (RFC 2606)
const DEMO = `http://${HOST}/demo.html`;
const HEIGHT = 760;
const PAGE_WIDTH = 960;
const PANEL_WIDTH = 400;

const work = await mkdtemp(join(tmpdir(), 'geo-shots-'));
const extension = join(work, 'extension');
await cp(join(ROOT, 'extension'), extension, { recursive: true });
const manifestPath = join(extension, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.host_permissions = [`http://${HOST}/*`];
// --lang is ignored on macOS, so the copy only keeps the English texts.
manifest.default_locale = 'en';
await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
await rm(join(extension, '_locales', 'de'), { recursive: true });

const { server, url } = await startServer();
const port = new URL(url).port;
const context = await chromium.launchPersistentContext(join(work, 'profile'), {
  channel: 'chromium',
  locale: 'en-US',
  deviceScaleFactor: 2,
  args: [
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    `--host-resolver-rules=MAP ${HOST} 127.0.0.1:${port}`,
    '--lang=en',
  ],
});

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  await mkdir(OUT, { recursive: true });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker');
  const extensionId = new URL(worker.url()).host;

  const page = await context.newPage();
  await page.setViewportSize({ width: PAGE_WIDTH, height: HEIGHT });
  await page.goto(DEMO);

  const panel = await context.newPage();
  await panel.setViewportSize({ width: PANEL_WIDTH, height: HEIGHT });
  await panel.goto(`chrome-extension://${extensionId}/sidepanel/sidepanel.html`);
  // In a real side panel the "active tab" is the page next to it; here the panel is a tab itself.
  await panel.evaluate(async (demo) => {
    const tab = (await chrome.tabs.query({})).find((candidate) => candidate.url === demo);
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (options) => (options?.active ? [tab] : query(options));
  }, DEMO);

  await panel.click('#check-btn');
  await panel.waitForSelector('#results details');
  await page.bringToFront();
  await pause(400);

  // 1) Overview: headings section opened (all headings framed), the jump to H4 jumped to (bubble on the page).
  await panel.locator('#results details summary', { hasText: 'Headings' }).click();
  await panel.locator('.check .finding.clickable', { hasText: 'H4' }).first().click();
  await page.bringToFront();
  await pause(600);
  await shoot('overview', page, panel);

  // 2) JavaScript visibility: open the section, its violet marks show on the page.
  await panel.evaluate(() => { document.querySelectorAll('#results details[open]').forEach((d) => { d.open = false; }); });
  await panel.locator('#results details summary', { hasText: 'JavaScript' }).click();
  await page.evaluate(() => document.getElementById('faq').scrollIntoView({ block: 'center' }));
  await page.bringToFront();
  await pause(600);
  await shoot('javascript', page, panel);

  // 3) AI crawlers in dark mode: bot table with the Cloudflare info box.
  await panel.emulateMedia({ colorScheme: 'dark' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await panel.evaluate(() => { document.querySelectorAll('#results details[open]').forEach((d) => { d.open = false; }); });
  await panel.locator('#results details summary', { hasText: 'Crawler' }).click();
  await panel.locator('#results details[open]').scrollIntoViewIfNeeded();
  await pause(300);
  await panel.screenshot({ path: join(OUT, 'crawler-dark.png') });
  console.log('docs/screenshots/crawler-dark.png');
} finally {
  await context.close();
  server.closeAllConnections();
  server.close();
  await rm(work, { recursive: true, force: true });
}

// Page and side panel next to each other, the way they appear in Chrome.
async function shoot(name, pageTab, panelTab) {
  const left = (await pageTab.screenshot()).toString('base64');
  const right = (await panelTab.screenshot()).toString('base64');
  const frame = await context.newPage();
  await frame.setViewportSize({ width: PAGE_WIDTH + PANEL_WIDTH + 1, height: HEIGHT });
  await frame.setContent(`<body style="margin:0;display:flex;background:#d0d0d0;gap:1px">
    <img src="data:image/png;base64,${left}" style="width:${PAGE_WIDTH}px;height:${HEIGHT}px">
    <img src="data:image/png;base64,${right}" style="width:${PANEL_WIDTH}px;height:${HEIGHT}px">
  </body>`);
  await frame.screenshot({ path: join(OUT, `${name}.png`) });
  await frame.close();
  console.log(`docs/screenshots/${name}.png`);
}
