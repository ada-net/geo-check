import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { startServer } from './server.js';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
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
  server?.close();
});

test('shows, scrolls to and clears marks without touching the page', async () => {
  const page = await browser.newPage();
  await page.goto(`${baseUrl}/headings.html`);
  await page.addScriptTag({ path: file('../../extension/content/collector.js') });
  await page.addScriptTag({ path: file('../../extension/content/highlight.js') });
  const data = await page.evaluate(() => globalThis.__geoCollect());
  const [first, , , , hidden] = data.headings;

  const boxCount = await page.evaluate((marks) => {
    globalThis.__geoHighlight.show(marks);
    return document.getElementById('geo-check-overlay-host').shadowRoot.querySelectorAll('.box').length;
  }, [
    { id: first.id, level: 'problem', label: 'Test-Markierung' },
    { id: hidden.id, level: 'hint', label: 'Versteckt' },
  ]);
  // A hidden heading directly in <body> has no visible place: no page-wide frame, no jump target.
  assert.equal(boxCount, 1);
  assert.equal(await page.evaluate((id) => globalThis.__geoHighlight.scrollTo(id), hidden.id), false);

  const scrolled = await page.evaluate((id) => globalThis.__geoHighlight.scrollTo(id), first.id);
  assert.equal(scrolled, true);

  const remaining = await page.evaluate(() => {
    globalThis.__geoHighlight.clear();
    return document.getElementById('geo-check-overlay-host');
  });
  assert.equal(remaining, null);

  const bodyStillIntact = await page.evaluate(() => document.querySelector('h1').textContent);
  assert.match(bodyStillIntact, /Testseite für Headings/);
  await page.close();
});

const nextFrames = (page) => page.evaluate(() => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 50)));
}));

async function openWithMarker(path) {
  const page = await browser.newPage();
  await page.goto(`${baseUrl}${path}`);
  await page.addScriptTag({ path: file('../../extension/content/collector.js') });
  await page.addScriptTag({ path: file('../../extension/content/highlight.js') });
  const data = await page.evaluate(() => globalThis.__geoCollect());
  return { page, data };
}

// The frame sits 5px outside the element (PAD in highlight.js).
const firstBoxTop = (page) => page.evaluate(() => {
  const box = document.getElementById('geo-check-overlay-host')?.shadowRoot.querySelector('.box');
  return box ? box.getBoundingClientRect().top + 5 : null;
});

test('marks follow their element after the layout shifts', async () => {
  const { page, data } = await openWithMarker('/headings.html');
  const [first] = data.headings;
  await page.evaluate((id) => globalThis.__geoHighlight.show([{ id, level: 'problem', label: 'H1' }]), first.id);
  const before = await firstBoxTop(page);
  const elementBefore = await page.evaluate(() => document.querySelector('h1').getBoundingClientRect().top);
  assert.ok(Math.abs(before - elementBefore) < 1, `box ${before} vs element ${elementBefore}`);

  await page.evaluate(() => {
    const block = document.createElement('div');
    block.style.height = '300px';
    document.body.prepend(block);
  });
  await nextFrames(page);
  const after = await firstBoxTop(page);
  const elementAfter = await page.evaluate(() => document.querySelector('h1').getBoundingClientRect().top);
  // The element moves by at least 300px (more if margins stop collapsing); the box moves with it.
  assert.ok(after - before >= 299, `box moved from ${before} to ${after}`);
  assert.ok(Math.abs(after - elementAfter) < 1, `box ${after} vs element ${elementAfter}`);

  // Scrolling keeps the box on the element, too.
  await page.evaluate(() => window.scrollTo(0, 120));
  await nextFrames(page);
  const scrolled = await firstBoxTop(page);
  const elementScrolled = await page.evaluate(() => document.querySelector('h1').getBoundingClientRect().top);
  assert.ok(Math.abs(scrolled - elementScrolled) < 1, `box ${scrolled} vs element ${elementScrolled}`);
  await page.close();
});

test('a JSON-LD script target gets no box and scrollTo returns false', async () => {
  const { page } = await openWithMarker('/headings.html');
  const result = await page.evaluate(() => {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.textContent = '{"@type":"Thing"}';
    globalThis.__geoElements.set('json-test', script);
    document.body.append(script);
    globalThis.__geoHighlight.show([{ id: 'json-test', level: 'hint', label: 'JSON-LD' }]);
    const host = document.getElementById('geo-check-overlay-host');
    return {
      boxes: host ? host.shadowRoot.querySelectorAll('.box').length : 0,
      scrolled: globalThis.__geoHighlight.scrollTo('json-test'),
    };
  });
  assert.deepEqual(result, { boxes: 0, scrolled: false });
  await page.close();
});

test('clear() removes the listeners: no host appears after scroll or resize', async () => {
  const { page, data } = await openWithMarker('/headings.html');
  const [first] = data.headings;
  await page.evaluate((id) => {
    const filler = document.createElement('div');
    filler.style.height = '3000px';
    document.body.append(filler);
    globalThis.__geoHighlight.show([{ id, level: 'problem', label: 'H1' }]);
    globalThis.__geoHighlight.clear();
  }, first.id);
  await page.evaluate(() => {
    window.scrollTo(0, 500);
    document.body.style.paddingTop = '50px';
  });
  await page.setViewportSize({ width: 900, height: 600 });
  await nextFrames(page);
  const host = await page.evaluate(() => document.getElementById('geo-check-overlay-host'));
  assert.equal(host, null);
  await page.close();
});

test('marks are fine frames outside the element with a short tag; js marks get a violet tint and bar', async () => {
  const { page, data } = await openWithMarker('/headings.html');
  const [first, second] = data.headings;
  const result = await page.evaluate(([jsId, frameId]) => {
    globalThis.__geoHighlight.show([
      { id: jsId, level: 'hint', kind: 'js', short: 'JS', label: 'Nur per JavaScript' },
      { id: frameId, level: 'problem', kind: 'frame', short: 'H2', label: 'Rahmen' },
    ]);
    const shadow = document.getElementById('geo-check-overlay-host').shadowRoot;
    const describe = (box) => {
      const style = getComputedStyle(box);
      return {
        className: box.className,
        background: style.backgroundColor,
        border: style.borderTopColor,
        borderStyle: style.borderTopStyle,
        borderWidth: style.borderTopWidth,
        radius: style.borderTopLeftRadius,
        pointerEvents: style.pointerEvents,
        tag: box.querySelector('.tag').textContent,
        bar: getComputedStyle(box, '::before').width,
      };
    };
    const [js, frame] = [...shadow.querySelectorAll('.box')].map(describe);
    // The frame lies outside the element, so it does not cover its content.
    const element = globalThis.__geoElements.get(frameId).getBoundingClientRect();
    const frameRect = shadow.querySelectorAll('.box')[1].getBoundingClientRect();
    const outside = frameRect.left < element.left && frameRect.top < element.top
      && frameRect.right > element.right && frameRect.bottom > element.bottom;
    // A click on the marked spot still reaches the page.
    const rect = globalThis.__geoElements.get(jsId).getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + 2, rect.top + 2);
    return {
      js, frame, outside, labels: shadow.querySelectorAll('.bubble').length,
      text: shadow.textContent.includes('Rahmen'),
      hitIsPage: hit !== document.getElementById('geo-check-overlay-host'),
    };
  }, [first.id, second.id]);
  assert.equal(result.js.className, 'box js');
  assert.equal(result.js.background, 'color(srgb 0.556863 0.305882 0.776471 / 0.06)');
  assert.equal(result.js.borderStyle, 'dashed');
  assert.equal(result.js.tag, 'JS');
  assert.equal(result.js.bar, '3px');
  assert.equal(result.js.pointerEvents, 'none');
  assert.equal(result.frame.className, 'box');
  assert.equal(result.frame.background, 'rgba(0, 0, 0, 0)');
  assert.equal(result.frame.border, 'rgb(229, 72, 77)');
  // 1.5px; Chromium rounds it down to 1px at a device pixel ratio of 1.
  assert.ok(['1px', '1.5px'].includes(result.frame.borderWidth), result.frame.borderWidth);
  assert.equal(result.frame.radius, '6px');
  assert.equal(result.frame.tag, 'H2');
  assert.equal(result.outside, true);
  // The full text is not shown on the page until the user jumps to a finding.
  assert.equal(result.labels, 0);
  assert.equal(result.text, false);
  assert.equal(result.hitIsPage, true);
  await page.close();
});

test('the jumped-to mark shows its full text in a bubble until another jump or new marks', async () => {
  const { page, data } = await openWithMarker('/headings.html');
  const [first, second, third] = data.headings;
  const result = await page.evaluate(async ([a, b, c]) => {
    const hl = globalThis.__geoHighlight;
    hl.show([
      { id: a, level: 'problem', kind: 'frame', short: 'H1', label: 'Erster Fund' },
      { id: b, level: 'hint', kind: 'frame', short: 'H2', label: 'Zweiter Fund' },
    ]);
    const shadow = document.getElementById('geo-check-overlay-host').shadowRoot;
    const bubbles = () => [...shadow.querySelectorAll('.bubble')].map((bubble) => bubble.textContent);
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    hl.scrollTo(a);
    await wait(50);
    const afterFirst = bubbles();
    const activeTagHidden = getComputedStyle(shadow.querySelector('.box.active .tag')).visibility;
    hl.scrollTo(b);
    await wait(1100); // longer than the flash ring
    const afterSecond = bubbles();
    const flashGone = shadow.querySelectorAll('.flash').length === 0;
    // An element without a mark on the page gets its text from the side panel.
    hl.scrollTo(c, { level: 'hint', kind: 'js', label: 'Aus der Seitenleiste' });
    await wait(50);
    const withoutMark = bubbles();
    hl.show([{ id: a, level: 'problem', kind: 'frame', short: 'H1', label: 'Erster Fund' }]);
    const afterShow = bubbles();
    return { afterFirst, activeTagHidden, afterSecond, flashGone, withoutMark, afterShow };
  }, [first.id, second.id, third.id]);
  assert.deepEqual(result.afterFirst, ['Erster Fund']);
  assert.equal(result.activeTagHidden, 'hidden');
  assert.deepEqual(result.afterSecond, ['Zweiter Fund']);
  assert.equal(result.flashGone, true);
  assert.deepEqual(result.withoutMark, ['Aus der Seitenleiste']);
  assert.deepEqual(result.afterShow, []);
  await page.close();
});

test('marks are not rebuilt on scroll, so they fade in only once', async () => {
  const { page, data } = await openWithMarker('/headings.html');
  const [first] = data.headings;
  const same = await page.evaluate(async (id) => {
    const filler = document.createElement('div');
    filler.style.height = '3000px';
    document.body.append(filler);
    globalThis.__geoHighlight.show([{ id, level: 'problem', kind: 'frame', short: 'H1', label: 'H1' }]);
    const shadow = document.getElementById('geo-check-overlay-host').shadowRoot;
    const before = shadow.querySelector('.box');
    window.scrollTo(0, 40);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return shadow.querySelector('.box') === before && shadow.querySelectorAll('.box').length === 1;
  }, first.id);
  assert.equal(same, true);
  await page.close();
});
