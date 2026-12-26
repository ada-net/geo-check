// Draws marks over page elements in an isolated Shadow DOM layer.
// Classic script: exposes globalThis.__geoHighlight = { show, clear, scrollTo }.
// The layer is a fixed, full-viewport host; boxes use viewport coordinates and are
// re-positioned (once per frame) on scroll and resize, so they also stay aligned with
// elements in inner scroll containers and with position:fixed/sticky elements.
// Each mark is a fine frame a few pixels outside its element plus a small tag ("H4", "JS", "!", "i").
// The full text only appears in a bubble at the mark the user jumped to from the side panel.
(() => {
  if (globalThis.__geoHighlight) return;

  const HOST_ID = 'geo-check-overlay-host';
  const HOST_STYLE = 'all: initial; position: fixed; top: 0; left: 0; width: 100%; height: 100%; '
    + 'overflow: hidden; z-index: 2147483647; pointer-events: none;';
  // Same values as the CSS variables in sidepanel/sidepanel.css. "ok" marks are headings without a
  // finding (outline view): a quiet grey, so the coloured findings stand out.
  const COLORS = { problem: '#e5484d', hint: '#d97706', ok: '#80838d', focus: '#0b6bcb', js: '#8e4ec6' };
  const NO_BOX_TAGS = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TEMPLATE', 'NOSCRIPT', 'HEAD']);
  const PAD = 5; // px between the element and its frame
  const TAG_ROOM = 24; // px above the frame that the tag needs; otherwise it sits inside the frame
  const BUBBLE_GAP = 8;
  const STYLE = `
    :host { --ease: cubic-bezier(0.23, 1, 0.32, 1); }
    /* No fill: marks on large ancestors (e.g. the body for a hidden heading) would tint the whole page. */
    .box { position: absolute; box-sizing: border-box; border: 1.5px solid var(--c); border-radius: 6px;
           animation: geo-in 150ms var(--ease); }
    /* JavaScript-only text: a violet tint, a fine dashed line and a marker bar on the left edge. */
    .box.js { border-style: dashed; border-color: color-mix(in srgb, var(--c) 70%, transparent);
              background: color-mix(in srgb, var(--c) 6%, transparent); }
    .box.js::before { content: ''; position: absolute; left: -1.5px; top: -1.5px; bottom: -1.5px; width: 3px;
                      background: var(--c); border-radius: 6px 0 0 6px; }
    .tag { position: absolute; bottom: calc(100% + 4px); right: -1.5px; display: flex; align-items: center; gap: 5px;
           height: 18px; padding: 0 7px 0 6px; box-sizing: border-box; border-radius: 9px;
           font: 600 11px/1 system-ui, -apple-system, "Segoe UI", sans-serif; letter-spacing: 0.01em;
           font-variant-numeric: tabular-nums; white-space: nowrap; color: #1c2024;
           background: rgba(255, 255, 255, 0.9); -webkit-backdrop-filter: blur(6px); backdrop-filter: blur(6px);
           box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.14); }
    .tag::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--c); }
    .tag.inside { bottom: auto; top: 4px; right: 4px; }
    .tag.start { right: auto; left: -1.5px; }
    .box.active .tag { visibility: hidden; }
    .tag.start.inside { left: 4px; }
    .bubble { position: absolute; box-sizing: border-box; max-width: min(320px, calc(100vw - 16px)); padding: 8px 12px 8px 14px;
              border-radius: 8px; font: 12px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1c2024;
              background: #fff; overflow-wrap: anywhere;
              box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.08), 0 6px 20px rgba(0, 0, 0, 0.14), 0 1px 3px rgba(0, 0, 0, 0.08);
              animation: geo-bubble 180ms var(--ease); }
    .bubble::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
                      background: var(--c); border-radius: 8px 0 0 8px; }
    .flash { position: absolute; box-sizing: border-box; border: 2px solid ${COLORS.focus}; border-radius: 7px;
             opacity: 0; animation: geo-flash 900ms var(--ease) forwards; }
    @keyframes geo-in { from { opacity: 0; } }
    @keyframes geo-bubble { from { opacity: 0; transform: translateY(4px); } }
    @keyframes geo-flash { 0% { opacity: 0; transform: scale(1.03); } 15% { opacity: 1; transform: scale(1); }
                           70% { opacity: 1; } 100% { opacity: 0; } }
    @media (prefers-color-scheme: dark) {
      .tag { color: #edeef0; background: rgba(28, 29, 33, 0.9);
             box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.14), 0 1px 3px rgba(0, 0, 0, 0.4); }
      .bubble { color: #edeef0; background: #1c1d21;
                box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12), 0 6px 20px rgba(0, 0, 0, 0.45); }
    }
    @media (prefers-reduced-motion: reduce) {
      .bubble { animation: geo-in 150ms linear; }
      .flash { animation: none; opacity: 1; }
    }
  `;

  let entries = []; // { item, box } in the order of the marks
  let active = null; // { id, mark, bubble }: the mark the user jumped to
  let flash = null; // { node, box, timer }
  let frame = 0;
  let observer = null;
  let listening = false;

  function root() {
    let host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.cssText = HOST_STYLE;
      const shadow = host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = STYLE;
      shadow.append(style);
      document.documentElement.append(host);
    }
    return host.shadowRoot;
  }

  // The collector keeps the id -> element map in memory; the page carries no marker attributes.
  const elementFor = (id) => {
    const element = globalThis.__geoElements?.get(id);
    return element?.isConnected ? element : null;
  };

  const MIN_BOX = 4;
  const MAX_ANCESTOR_SHARE = 0.6;

  function findBox(element) {
    if (NO_BOX_TAGS.has(element.tagName) || element.closest('head')) return null;
    // Hidden elements fall back to the nearest visible ancestor (e.g. a closed accordion), but never
    // to body or a huge wrapper: that would draw page-wide frames. Tiny boxes (sr-only, 1x1 px) don't count.
    for (let node = element; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      const rect = node.getBoundingClientRect();
      if (rect.width < MIN_BOX || rect.height < MIN_BOX) continue;
      if (node !== element && rect.height > window.innerHeight * MAX_ANCESTOR_SHARE) return null;
      return { node, rect };
    }
    return null;
  }

  const rectFor = (id) => {
    const element = elementFor(id);
    return (element && findBox(element)?.rect) ?? null;
  };

  const colorFor = (mark) => (mark.kind === 'js' ? COLORS.js : COLORS[mark.level] ?? COLORS.hint);

  // The frame sits PAD pixels outside the element, so it never covers the element's own content.
  function position(box, rect, pad = PAD) {
    box.style.left = `${rect.left - pad}px`;
    box.style.top = `${rect.top - pad}px`;
    box.style.width = `${rect.width + 2 * pad}px`;
    box.style.height = `${rect.height + 2 * pad}px`;
  }

  function makeBox(item) {
    const box = document.createElement('div');
    box.className = item.kind === 'js' ? 'box js' : 'box';
    box.style.setProperty('--c', colorFor(item));
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = item.short || (item.level === 'problem' ? '!' : 'i');
    box.append(tag);
    return box;
  }

  // The tag goes above the top right corner; without room there (top of the viewport) it moves inside.
  // Tiny frames (e.g. visually hidden 1px elements) anchor the tag at their left edge instead.
  // Either way the tag stays at least 8px inside the viewport.
  function placeTag(box, rect) {
    const tag = box.firstElementChild;
    const start = rect.width + 2 * PAD < 48;
    tag.classList.toggle('inside', rect.top - PAD < TAG_ROOM);
    tag.classList.toggle('start', start);
    if (start) {
      const under = 8 - (rect.left - PAD);
      tag.style.marginLeft = under > 0 ? `${under}px` : '';
      tag.style.marginRight = '';
    } else {
      const overflow = rect.right + PAD + 8 - document.documentElement.clientWidth;
      tag.style.marginRight = overflow > 0 ? `${overflow}px` : '';
      tag.style.marginLeft = '';
    }
  }

  function makeBubble(mark) {
    const bubble = document.createElement('div');
    bubble.className = 'bubble';
    bubble.style.setProperty('--c', colorFor(mark));
    bubble.textContent = mark.label;
    return bubble;
  }

  // Above the frame's right end, where left-aligned text usually leaves room; below it when the
  // viewport top is too close. Always inside the viewport.
  function placeBubble(bubble, rect) {
    const viewWidth = document.documentElement.clientWidth;
    const viewHeight = window.innerHeight;
    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    const above = rect.top - PAD - BUBBLE_GAP - height;
    const below = rect.bottom + PAD + BUBBLE_GAP;
    let top = above >= 8 ? above : below;
    top = Math.min(Math.max(top, 8), viewHeight - height - 8);
    const left = Math.min(Math.max(rect.right + PAD - width, 8), viewWidth - width - 8);
    bubble.style.left = `${left}px`;
    bubble.style.top = `${top}px`;
  }

  function render() {
    if (!entries.length && !flash && !active) return;
    // Read phase: all layout reads first, so the browser lays out the page only once.
    const rects = entries.map((entry) => rectFor(entry.item.id));
    const flashRect = flash?.node.isConnected ? flash.node.getBoundingClientRect() : null;
    const activeRect = active ? rectFor(active.id) : null;

    // Write phase: boxes are created once and only moved afterwards, so they fade in only once.
    const shadow = root();
    const fragment = document.createDocumentFragment();
    entries.forEach((entry, index) => {
      const rect = rects[index];
      if (!rect) {
        if (entry.box) entry.box.hidden = true;
        return;
      }
      if (!entry.box) {
        entry.box = makeBox(entry.item);
        fragment.append(entry.box);
      }
      entry.box.hidden = false;
      // The bubble takes the place of the tag at the selected mark.
      entry.box.classList.toggle('active', active?.id === entry.item.id);
      position(entry.box, rect);
      placeTag(entry.box, rect);
    });
    // Boxes first, the flash ring and the bubble on top.
    shadow.insertBefore(fragment, shadow.querySelector('.flash, .bubble'));
    if (flash) {
      if (flashRect) position(flash.box, flashRect, PAD + 1);
      if (!flash.box.isConnected) shadow.append(flash.box);
    }
    if (active) {
      if (!active.bubble.isConnected) shadow.append(active.bubble);
      active.bubble.hidden = !activeRect;
      if (activeRect) placeBubble(active.bubble, activeRect);
    }
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); });
  }

  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    observer = new ResizeObserver(schedule);
    observer.observe(document.documentElement);
    if (document.body) observer.observe(document.body);
  }

  function unlisten() {
    if (!listening) return;
    listening = false;
    window.removeEventListener('scroll', schedule, { capture: true });
    window.removeEventListener('resize', schedule);
    observer?.disconnect();
    observer = null;
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function dropActive() {
    active?.bubble.remove();
    active = null;
  }

  function endFlash() {
    if (!flash) return;
    clearTimeout(flash.timer);
    flash.box.remove();
    flash = null;
    if (!entries.length && !active) clear();
  }

  // New marks replace the old ones and close the bubble.
  function show(marks) {
    for (const entry of entries) entry.box?.remove();
    entries = marks.map((item) => ({ item, box: null }));
    dropActive();
    render();
    listen();
  }

  function clear() {
    entries = [];
    active = null;
    if (flash) {
      clearTimeout(flash.timer);
      flash = null;
    }
    unlisten();
    document.getElementById(HOST_ID)?.remove();
  }

  // mark (optional): { label, level, kind } for the bubble when the element has no mark on the page.
  function scrollTo(id, mark = null) {
    const element = elementFor(id);
    const found = element && findBox(element);
    if (!found) return false;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    found.node.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    if (flash) {
      clearTimeout(flash.timer);
      flash.box.remove();
    }
    const box = document.createElement('div');
    box.className = 'flash';
    position(box, found.node.getBoundingClientRect(), PAD + 1);
    flash = { node: found.node, box, timer: setTimeout(endFlash, 950) };

    dropActive();
    const shown = entries.find((entry) => entry.item.id === id)?.item ?? mark;
    if (shown?.label) active = { id, mark: shown, bubble: makeBubble(shown) };
    root();
    render();
    listen();
    return true;
  }

  globalThis.__geoHighlight = { show, clear, scrollTo };
})();
