import { summaryParts } from '../lib/summary.js';

const SVG = 'http://www.w3.org/2000/svg';

// Icons differ in shape, not only in colour; the level is also spelled out in the text next to them.
// Each icon is a filled shape (class "shape", in the level colour) plus a glyph (class "glyph").
const ICONS = {
  ok: [['circle', { cx: 8, cy: 8, r: 7, class: 'shape' }], ['path', { d: 'M5 8.2l2 2 4-4.2', class: 'glyph' }]],
  hint: [
    ['path', { d: 'M8 1.6l6.6 11.6a.9.9 0 0 1-.8 1.3H2.2a.9.9 0 0 1-.8-1.3z', class: 'shape' }],
    ['path', { d: 'M8 6v3.4', class: 'glyph' }],
    ['circle', { cx: 8, cy: 11.9, r: 0.9, class: 'dot' }],
  ],
  problem: [['circle', { cx: 8, cy: 8, r: 7, class: 'shape' }], ['path', { d: 'M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6', class: 'glyph' }]],
  unavailable: [['circle', { cx: 8, cy: 8, r: 6.25, class: 'ring' }]],
  info: [
    ['circle', { cx: 8, cy: 8, r: 7, class: 'shape' }],
    ['path', { d: 'M8 7.4v3.8', class: 'glyph' }],
    ['circle', { cx: 8, cy: 4.9, r: 0.9, class: 'dot' }],
  ],
  error: [
    ['path', { d: 'M5.1 1h5.8L15 5.1v5.8L10.9 15H5.1L1 10.9V5.1z', class: 'shape' }],
    ['path', { d: 'M4.8 8h6.4', class: 'glyph' }],
  ],
};

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function svg(viewBox, className, parts) {
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('viewBox', viewBox);
  root.setAttribute('class', className);
  root.setAttribute('aria-hidden', 'true');
  root.setAttribute('focusable', 'false');
  for (const [tag, attributes] of parts) {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
    root.append(node);
  }
  return root;
}

export function icon(level) {
  return svg('0 0 16 16', `icon icon-${level}`, ICONS[level] ?? ICONS.unavailable);
}

export const chevron = () => svg('0 0 16 16', 'chevron', [['path', { d: 'M6 3.5L10.5 8 6 12.5' }]]);

function renderOutline(outline, t) {
  const box = el('div', undefined, 'outline');
  box.append(el('h3', t('ui_outline')));
  for (const heading of outline) {
    const row = el('div', undefined, `outline-row vis-${heading.visibility}`);
    row.style.paddingLeft = `${(heading.level - 1) * 12}px`;
    row.append(el('span', `H${heading.level}`, 'lvl'), el('span', heading.text || '∅', 'text'));
    if (heading.visibility !== 'visible') row.append(el('span', t(`ui_vis_${heading.visibility}`), 'tag'));
    if (heading.jsOnly) row.append(el('span', t('ui_jsOnlyTag'), 'tag tag-js'));
    box.append(row);
  }
  return box;
}

const PURPOSE_KEYS = {
  training: 'ui_purpose_training', search: 'ui_purpose_search', user: 'ui_purpose_user', control: 'ui_purpose_control',
};

// Three columns fit the narrow side panel: the vendor sits in small type under the bot name.
// The access cell uses the same level and icon as the findings (bot.level comes from the check).
function renderBotTable(bots, t, { cloudflare = false } = {}) {
  const box = el('div', undefined, 'bots');
  // Behind Cloudflare a firewall may block bots regardless of robots.txt: say so right above the table.
  if (cloudflare) {
    const info = el('div', undefined, 'infobox');
    info.append(icon('info'), el('p', t('ui_cloudflareInfo')));
    box.append(info);
  }
  const table = el('table');
  const head = el('tr');
  for (const key of ['ui_table_bot', 'ui_table_purpose', 'ui_table_access']) head.append(el('th', t(key)));
  table.append(head);
  for (const bot of bots) {
    const row = el('tr');
    const name = el('td', bot.token, 'bot');
    name.append(el('span', bot.vendor, 'vendor'));
    const access = el('td', undefined, `access level-${bot.level}`);
    const state = el('span', undefined, 'state');
    state.append(icon(bot.level), el('span', bot.allowed ? t('ui_botAllowed') : t('ui_botBlocked')));
    access.append(state);
    if (!bot.allowed && (bot.respectsRobots === false || bot.respectsRobots === 'partial')) {
      access.append(el('span', t('ui_botNotAlwaysRespects'), 'note'));
    }
    row.append(name, el('td', t(PURPOSE_KEYS[bot.purpose]), 'purpose'), access);
    table.append(row);
  }
  box.append(table, el('p', t('ui_robotsIsRequest'), 'explain'));
  return box;
}

function renderExtra(result, t) {
  if (result.id === 'headings' && result.data?.outline?.length) return renderOutline(result.data.outline, t);
  if (result.id === 'javascript') {
    const box = el('div', undefined, 'extra');
    const legend = el('p', undefined, 'legend-js');
    const swatch = el('span', undefined, 'swatch-js');
    swatch.setAttribute('aria-hidden', 'true');
    legend.append(swatch, el('span', t('ui_jsLegend')));
    box.append(el('p', t('ui_jsExplanation'), 'explain'), legend);
    return box;
  }
  if (result.id === 'crawler' && result.data?.bots) {
    return renderBotTable(result.data.bots, t, { cloudflare: result.data.cloudflare === true });
  }
  return null;
}

// "3 problems · 5 hints · 2 checks OK" as small coloured badges (counting: see lib/summary.js).
export function renderSummary(container, results, t) {
  const parts = summaryParts(results);
  container.replaceChildren(...parts.map(({ level, key, params }) => el('span', t(key, params), `badge level-${level}`)));
  container.hidden = parts.length === 0;
}

function renderFinding(item, t, onFindingClick) {
  const entry = el('li', undefined, `finding level-${item.level}`);
  const body = el('div', undefined, 'body');
  body.append(el('span', t(item.code, item.params), 'msg'));
  const meta = el('div', undefined, 'meta');
  if (item.excerpt) meta.append(el('q', item.excerpt, 'excerpt'));
  if (item.targetId) {
    // "Go to spot →" sits next to the excerpt, or at the end of the message when there is none,
    // so it never needs a line of its own.
    const goTo = el('span', t('ui_goTo'), 'goto');
    goTo.setAttribute('aria-hidden', 'true');
    (item.excerpt ? meta : body).append(goTo);
    entry.classList.add('clickable');
    entry.tabIndex = 0;
    entry.setAttribute('role', 'button');
    entry.addEventListener('click', () => onFindingClick(item.targetId));
    entry.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault(); // Space would otherwise scroll the panel.
      onFindingClick(item.targetId);
    });
  }
  if (meta.childElementCount) body.append(meta);
  entry.append(icon(item.level), body);
  return entry;
}

// onSectionToggle(checkId, open) reports a click on the summary (also Enter/Space, which Chrome turns
// into a click). All sections start closed: the first click on a section always opens it and shows
// its marks on the page; the badges on the closed sections already show where the problems are.
export function renderResults(container, results, { t, onFindingClick, onSectionToggle = () => {} }) {
  container.replaceChildren();
  for (const result of results) {
    const section = el('details', undefined, `check status-${result.status}`);
    section.dataset.check = result.id;

    const summary = el('summary');
    const counted = result.findings.filter((item) => item.level !== 'ok').length;
    const levelText = t(`level_${result.status}`);
    const dot = el('span', undefined, 'dot');
    dot.setAttribute('aria-hidden', 'true');
    summary.append(
      dot,
      el('span', t(`check_${result.id}`), 'name'),
      el('span', counted ? `${counted} · ${levelText}` : levelText, `count badge level-${result.status}`),
      chevron(),
    );
    // The click runs before the details element toggles, so the new state is the opposite of the current one.
    summary.addEventListener('click', () => onSectionToggle(result.id, !section.open));
    section.append(summary);

    const content = el('div', undefined, 'content');
    const extra = renderExtra(result, t);
    if (extra) content.append(extra);
    const list = el('ul', undefined, 'findings');
    for (const item of result.findings) {
      // The Cloudflare info box above the bot table replaces this finding in the list (the CSV keeps it).
      if (item.code === 'crawler_cloudflareDetected' && result.data?.cloudflare && result.data?.bots) continue;
      list.append(renderFinding(item, t, onFindingClick));
    }
    content.append(list);
    section.append(content);
    container.append(section);
  }
}
