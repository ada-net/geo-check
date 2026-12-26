// Collects the data package (PageData) from the current page.
// Classic script: injected by the side panel via chrome.scripting, exposes globalThis.__geoCollect.
(() => {
  const BLOCK_SELECTOR = 'p, li, h1, h2, h3, h4, h5, h6, td, th, blockquote, dd, dt, figcaption';
  const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';
  // Not part of the page's own content, or typed in by the user.
  const NO_SECTION_SELECTOR = 'nav, [role="navigation"], svg, select, textarea, datalist, '
    + 'dialog, [role="dialog"], [role="alertdialog"], [contenteditable]:not([contenteditable="false"])';
  const FRAME_SELECTOR = 'header, footer, aside, [role="complementary"]';
  // Elements whose content is not readable page text. In the live DOM, <noscript> content is
  // raw markup text (e.g. "<img …>"), so it is removed on both sides (live and raw) to stay symmetric.
  const NON_TEXT_SELECTOR = 'script, style, noscript, template';
  const TIMEOUT_MS = 10000;
  const MAX_BYTES = 10 * 1024 * 1024;
  const HTML_TYPES = ['text/html', 'application/xhtml+xml'];
  // Share buttons are not sources. Matched on host (without "www.") and the start of the path.
  const SHARE_ENDPOINTS = [
    'facebook.com/sharer', 'twitter.com/intent', 'x.com/intent', 'linkedin.com/sharing',
    'linkedin.com/shareArticle', 'wa.me/', 'api.whatsapp.com/send', 'pinterest.com/pin/create',
    't.me/share', 'reddit.com/submit',
  ];
  const BYLINE_TOKEN = /(^|[\s_-])(author|byline)([\s_-]|$)/i;
  let counter = 0;
  // The page is never modified: ids live in memory of this (isolated) world.
  // globalThis.__geoElements maps id -> element for the highlighter.
  let idOf = new Map(); // element -> id

  function tag(element) {
    const existing = idOf.get(element);
    if (existing) return existing;
    counter += 1;
    const id = `g${counter}`;
    idOf.set(element, id);
    globalThis.__geoElements.set(id, element);
    return id;
  }

  function resetIds() {
    idOf = new Map();
    globalThis.__geoElements = new Map();
    counter = 0;
  }

  const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

  // Text content without script, style, noscript and template descendants.
  function textOf(element) {
    if (!element.querySelector(NON_TEXT_SELECTOR)) return element.textContent;
    const copy = element.cloneNode(true);
    for (const child of copy.querySelectorAll(NON_TEXT_SELECTOR)) child.remove();
    return copy.textContent;
  }

  function isRendered(element) {
    if (typeof element.checkVisibility === 'function'
      // No checkOpacity: fade-in animations keep headings at opacity 0 until scrolled, crawlers still read them.
      && !element.checkVisibility({ checkVisibilityCSS: true })) return false;
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const left = rect.left + window.scrollX;
    const top = rect.top + window.scrollY;
    const docWidth = document.documentElement.scrollWidth;
    const docHeight = document.documentElement.scrollHeight;
    return !(left + rect.width <= 0 || top + rect.height <= 0 || left >= docWidth || top >= docHeight);
  }

  const shownByCss = (element) => element.checkVisibility?.({ checkVisibilityCSS: true }) ?? true;

  // Carousel slides and swipe strips: the element lies left or right of an ancestor that clips or
  // scrolls sideways. Measured against that ancestor, not the window, so the result does not depend
  // on the window width. Vertical scroll areas are ordinary page content and stay "visible".
  function isOutsideSideways(element) {
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      if (getComputedStyle(node).overflowX === 'visible') continue;
      const box = node.getBoundingClientRect();
      if (rect.right <= box.left || rect.left >= box.right) return true;
    }
    return false;
  }

  // One of several panels of the same kind is shown, the others are switched off (slides, tabs).
  // "Same kind" = same tag and at least one shared class, whatever the class is called.
  function isInactivePanel(element) {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (shownByCss(node) || !node.classList.length) continue;
      const classes = [...node.classList];
      const twin = [...(node.parentElement?.children ?? [])].find((sibling) => sibling !== node
        && sibling.tagName === node.tagName
        && classes.some((name) => sibling.classList.contains(name))
        && shownByCss(sibling));
      if (twin) return true;
    }
    return false;
  }

  function isInCollapsedArea(element) {
    if (element.closest('details:not([open])') && !element.closest('summary')) return true;
    if (element.closest('[hidden="until-found"]')) return true;
    if (element.closest('[aria-roledescription="slide" i]')) return true;
    if (isOutsideSideways(element) || isInactivePanel(element)) return true;
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (!node.id) continue;
      const id = CSS.escape(node.id);
      const controller = document.querySelector(
        `[aria-controls~="${id}"][aria-expanded="false"], [aria-controls~="${id}"][aria-selected="false"]`,
      );
      if (controller) return true;
    }
    return false;
  }

  function visibilityOf(element) {
    if (isRendered(element) && !isOutsideSideways(element)) return 'visible';
    return isInCollapsedArea(element) ? 'collapsed' : 'hidden';
  }

  // Fetches url and passes the response to handle(response). Reading the body happens
  // inside handle, so the timeout also covers a body that never finishes.
  // globalThis.__geoCollectTimeoutMs is a test-only override.
  async function fetchWithTimeout(url, handle) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Number(globalThis.__geoCollectTimeoutMs) || TIMEOUT_MS);
    try {
      const response = await fetch(url, { credentials: 'include', cache: 'no-store', redirect: 'follow', signal: controller.signal });
      return await handle(response);
    } finally {
      clearTimeout(timer);
      controller.abort(); // Releases a body that was not read; no effect after a complete read.
    }
  }

  const errorText = (error) => (error?.name === 'AbortError' ? 'reason:timeout' : String(error?.message ?? error));

  // Reads the body as UTF-8 text; returns null if it is larger than MAX_BYTES.
  async function readText(response) {
    if (Number(response.headers.get('content-length')) > MAX_BYTES) return null;
    if (!response.body) return response.text();
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > MAX_BYTES) {
        reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
  }

  const mediaType = (response) => (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();

  function sameDocument(url) {
    const target = new URL(url);
    return target.origin === location.origin && target.pathname === location.pathname;
  }

  async function loadRaw() {
    try {
      return await fetchWithTimeout(location.href, async (response) => {
        const headers = {};
        response.headers.forEach((value, key) => { headers[key.toLowerCase()] = value; });
        const failed = (error) => ({ ok: false, status: response.status, error, bodyText: '', jsonLd: [], headers });
        if (response.redirected && !sameDocument(response.url)) return failed(`reason:redirect:${response.url}`);
        if (!response.ok) return failed(`HTTP ${response.status}`);
        const type = mediaType(response);
        if (type && !HTML_TYPES.includes(type)) return failed(`reason:notHtml:${type}`);
        const html = await readText(response);
        if (html === null) return failed('reason:tooLarge');
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const jsonLd = [...doc.querySelectorAll('script[type="application/ld+json"]')].map((s) => s.textContent);
        for (const element of doc.querySelectorAll(NON_TEXT_SELECTOR)) element.remove();
        return { ok: true, status: response.status, error: null, bodyText: doc.body?.textContent ?? '', jsonLd, headers };
      });
    } catch (error) {
      return { ok: false, status: null, error: errorText(error), bodyText: '', jsonLd: [], headers: {} };
    }
  }

  async function loadRobots() {
    // Single-page apps often answer every path with their HTML page: that counts as missing.
    const missing = { status: 404, text: null, error: null };
    try {
      return await fetchWithTimeout(new URL('/robots.txt', location.origin).href, async (response) => {
        if (!response.ok) return { status: response.status, text: null, error: null };
        if (mediaType(response) === 'text/html') return missing;
        const text = await readText(response);
        if (text === null) return { status: response.status, text: null, error: 'reason:tooLarge' };
        if (/^\s*<(!doctype|html)/i.test(text)) return missing;
        return { status: response.status, text, error: null };
      });
    } catch (error) {
      return { status: null, text: null, error: errorText(error) };
    }
  }

  const metaContent = (selector) => document.querySelector(selector)?.getAttribute('content')?.trim() || null;

  // The item's own name: the first itemprop "name" whose nearest itemscope is the item itself.
  function microdataName(item) {
    const own = [...item.querySelectorAll('[itemprop~="name"]')]
      .find((element) => element.parentElement?.closest('[itemscope]') === item);
    return clean(own ? (own.getAttribute('content') ?? own.textContent) : '');
  }

  function collectMicrodata() {
    return [...document.querySelectorAll('[itemscope][itemtype]')]
      .filter((element) => !element.hasAttribute('itemprop'))
      .map((element) => ({
        id: tag(element),
        type: element.getAttribute('itemtype').split(/\s+/)[0],
        name: microdataName(element),
      }));
  }

  function isShareLink(url) {
    const key = url.hostname.replace(/^www\./, '') + url.pathname;
    return SHARE_ENDPOINTS.some((endpoint) => key.startsWith(endpoint));
  }

  function collectTrust() {
    const relAuthor = document.querySelector('a[rel~="author"], link[rel~="author"]');
    const itemprop = document.querySelector('[itemprop~="author"]');
    let byline = null;
    const bylineCandidates = document.querySelectorAll(
      'body [class*="author" i], body [id*="author" i], body [class*="byline" i], body [id*="byline" i]',
    );
    for (const element of bylineCandidates) {
      // Whole tokens only ("post-author" yes, "authorization" no) and only visible elements.
      const tokens = `${typeof element.className === 'string' ? element.className : ''} ${element.id}`;
      if (!BYLINE_TOKEN.test(tokens) || element.checkVisibility?.() === false) continue;
      const text = clean(element.textContent);
      if (text && text.length <= 150) { byline = text; break; }
    }
    const times = [...document.querySelectorAll('time[datetime]')]
      .slice(0, 5)
      .map((time) => ({ datetime: time.getAttribute('datetime'), text: clean(time.textContent) }));

    const main = document.querySelector('main') ?? document.querySelector('[role="main"]')
      ?? document.querySelector('article') ?? document.body;
    const host = location.hostname.replace(/^www\./, '');
    const external = new Set();
    for (const link of main.querySelectorAll('a[href]')) {
      if (link.closest('header, nav, footer, aside')) continue;
      let url;
      try { url = new URL(link.href); } catch { continue; }
      if (!/^https?:$/.test(url.protocol)) continue;
      if (url.hostname.replace(/^www\./, '') === host || isShareLink(url)) continue;
      external.add(url.href);
    }

    return {
      relAuthor: relAuthor ? (clean(relAuthor.textContent) || relAuthor.getAttribute('href')) : null,
      itempropAuthor: itemprop ? (itemprop.getAttribute('content') || clean(itemprop.textContent)) : null,
      byline,
      times,
      externalLinks: { count: external.size, samples: [...external].slice(0, 10) },
    };
  }

  // Header, footer and side column of the page do not count, those inside the main content do.
  // Fixed layers are cookie banners, chat windows and "back to top" buttons, unless they hold the page itself.
  const isOutsideContent = (element) => element.matches(NO_SECTION_SELECTOR) || element.matches(NON_TEXT_SELECTOR)
    || (element.matches(FRAME_SELECTOR) && !element.closest('main, article'))
    || (getComputedStyle(element).position === 'fixed' && !element.querySelector('main, h1'));

  // Text for screen readers ("For whom:"), cut to a pixel by the usual technique: part of the content.
  function isScreenReaderText(element) {
    const style = getComputedStyle(element);
    if (style.position !== 'absolute' || style.overflowX === 'visible' || !shownByCss(element)) return false;
    const rect = element.getBoundingClientRect();
    return rect.width <= 2 && rect.height <= 2 && !element.closest('a[href^="#"]'); // not "skip to content"
  }

  // The page's own text, split at the headings (for the AI section check). Every text node counts, also
  // text directly in a <div>. Collapsed text is included, permanently hidden text is not.
  // Lines of a section are its text blocks; the cells of a table row share one line. Links and buttons are
  // marked as <link>…</link> and <button>…</button>, list items as "- …", so the AI can tell them from sentences.
  function collectSections() {
    const sections = [];
    const visibility = new Map();
    let current = null; // { element, level, heading, lines: [{ block, parts: [{ text, mark }] }] }

    const visibilityOnce = (element) => {
      if (!visibility.has(element)) visibility.set(element, visibilityOf(element));
      return visibility.get(element);
    };
    const blockOf = (element) => {
      let block = element;
      while (block !== document.body && (/^(inline|contents|ruby)/.test(getComputedStyle(block).display) || isScreenReaderText(block))) block = block.parentElement;
      return block;
    };
    const start = (element, level, heading) => {
      current = { element, level, heading, lines: [] };
      sections.push(current);
    };

    function addText(node) {
      const last = current?.lines.at(-1);
      const block = blockOf(node.parentElement);
      if (!node.data.trim()) {
        if (last?.block === block) last.parts.push({ text: ' ', mark: last.parts.at(-1).mark });
        return;
      }
      const shown = visibilityOnce(block);
      if (shown === 'hidden') return;
      if (shown === 'visible' && getComputedStyle(node.parentElement).visibility !== 'visible') return;
      if (!current) start(block, null, '');
      const part = { text: node.data, mark: node.parentElement.closest('a[href], button, [role="button"]') };
      if (last?.block === block) last.parts.push(part);
      else current.lines.push({ block, parts: [part] });
    }

    function walk(parent) {
      for (const node of parent.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) addText(node);
        if (node.nodeType !== Node.ELEMENT_NODE || isOutsideContent(node)) continue;
        // Decoration such as arrows and labels of a graphic. Closed panels carry aria-hidden too, but are not visible.
        if (node.matches('[aria-hidden="true"]') && visibilityOnce(node) === 'visible') continue;
        // "(opens in a new tab)" describes how a link works, not what the page says.
        if (node.closest('a[href]') && /^\s*\(/.test(node.textContent) && isScreenReaderText(node)) continue;
        if (node.matches(HEADING_SELECTOR)) {
          const heading = clean(textOf(node));
          if (heading && visibilityOnce(node) !== 'hidden') start(node, Number(node.tagName[1]), heading);
        } else if (node.tagName === 'BR') {
          const last = current?.lines.at(-1);
          if (last) last.parts.push({ text: ' ', mark: last.parts.at(-1).mark });
        } else {
          walk(node);
        }
      }
    }
    walk(document.body);

    function lineText({ parts }) {
      let text = '';
      parts.forEach(({ text: part, mark }, index) => {
        const name = mark?.tagName === 'A' ? 'link' : 'button';
        if (mark && parts[index - 1]?.mark !== mark) text += `<${name}>`;
        text += part;
        if (mark && parts[index + 1]?.mark !== mark) text += `</${name}>`;
      });
      return clean(text).replace(/(<(?:link|button)>) /g, '$1').replace(/ (<\/(?:link|button)>)/g, '$1');
    }

    // Only plain lists: an item with a heading of its own is a card.
    const listItemOf = (line) => {
      const item = line?.block.closest('li');
      return item && !item.querySelector(HEADING_SELECTOR) ? item : null;
    };

    return sections.map(({ element, level, heading, lines }) => ({
      id: tag(element),
      level,
      heading,
      text: lines.map((line, index) => {
        const previous = lines[index - 1];
        const row = line.block.closest('tr');
        const item = listItemOf(line);
        const start = index === 0 ? '' : row && row === previous.block.closest('tr') ? ' | ' : '\n';
        return `${start}${item && item !== listItemOf(previous) ? '- ' : ''}${lineText(line)}`;
      }).join(''),
    }));
  }

  async function collect() {
    // Only HTML pages can be checked; PDF, images, JSON and text are reported as unsupported.
    if (!HTML_TYPES.includes(document.contentType)) return { unsupported: true };
    // Old marks point to the old ids: remove them before the ids are handed out again.
    globalThis.__geoHighlight?.clear();
    resetIds();
    const [raw, robots] = await Promise.all([loadRaw(), loadRobots()]);

    // Read all visibilities (layout) first, then build the data: interleaving work with
    // layout reads would force a style recalculation for every heading.
    const headingElements = [...document.querySelectorAll(HEADING_SELECTOR)];
    const visibilities = headingElements.map(visibilityOf);
    const headings = headingElements.map((element, index) => ({
      id: tag(element),
      level: Number(element.tagName[1]),
      text: textOf(element),
      visibility: visibilities[index],
    }));

    const blocks = [...document.body.querySelectorAll(BLOCK_SELECTOR)]
      .filter((element) => !element.querySelector(BLOCK_SELECTOR))
      .map((element) => ({ id: tag(element), tag: element.tagName.toLowerCase(), text: textOf(element) }));

    const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((element) => ({ id: tag(element), text: element.textContent }));

    return {
      url: location.href,
      origin: location.origin,
      path: location.pathname + location.search,
      checkedAt: new Date().toISOString(),
      title: document.title,
      lang: document.documentElement.lang || '',
      headings,
      sections: collectSections(),
      blocks,
      raw,
      robots,
      meta: {
        robots: [...document.querySelectorAll('meta[name="robots" i]')].map((m) => m.getAttribute('content') ?? ''),
        author: metaContent('meta[name="author" i]'),
        published: metaContent('meta[property="article:published_time"]'),
        modified: metaContent('meta[property="article:modified_time"]'),
      },
      jsonLd,
      microdata: collectMicrodata(),
      trust: collectTrust(),
    };
  }

  globalThis.__geoCollect = collect;
})();
