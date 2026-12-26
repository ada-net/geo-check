import { runChecks } from '../checks/index.js';
import { buildCsvRows, toCsv, csvFileName } from '../lib/csv.js';
import { buildMarks, marksFor } from '../lib/marks.js';
import { RESTRICTED_ERROR, NEEDS_ACTIVATION } from '../lib/inject-errors.js';
import { changedBeyondFragment } from '../lib/url.js';
import { t, applyI18n } from './i18n.js';
import { renderResults, renderSummary } from './render.js';
import { createSettings, PROVIDERS_KEY, DEFAULT_KEY } from '../lib/settings.js';
import { createAiClient } from '../lib/ai/client.js';
import { createAiSections } from './ai-sections.js';
import { providerNames } from '../lib/jsonld.js';

const $ = (id) => document.getElementById(id);
const ui = {
  checkBtn: $('check-btn'),
  recheckBtn: $('recheck-btn'),
  csvBtn: $('csv-btn'),
  settingsBtn: $('settings-btn'),
  marksToggle: $('marks-toggle'),
  checkedUrl: $('checked-url'),
  summary: $('summary'),
  intro: $('intro'),
  stale: $('stale'),
  message: $('message'),
  results: $('results'),
};

// { tabId, url, checkedAt, results, navigated }
let current = null;
// The check whose section the user opened last; its marks are shown even with the switch off.
let focus = null;
// Synchronous guard against double clicks; set before the first await.
let checking = false;
// The side panel only follows tab switches in its own window.
let ownWindowId = null;
// The AI section check: a card of its own below the checks without AI.
const settings = createSettings();
const aiClient = createAiClient();
let aiSections = null;

// The language of the texts actually shown (Chrome falls back to default_locale for other UI languages).
document.documentElement.lang = t('ui_lang');
applyI18n();
chrome.windows.getCurrent().then((win) => { ownWindowId = win.id; }).catch(() => {});

// Long-lived port: when the side panel closes, the service worker clears the marks in the checked tab.
// The worker may be stopped while idle, which closes the port; reconnect and tell it the tab again.
let port = null;
function connectPort() {
  port = chrome.runtime.connect({ name: 'sidepanel' });
  port.onDisconnect.addListener(() => setTimeout(connectPort, 100));
  if (current) port.postMessage({ tabId: current.tabId });
}
connectPort();

function showMessage(text) {
  ui.message.textContent = text;
  ui.message.hidden = !text;
}

// While checking, the main button shows "Checking …" with a spinner; the status line
// announces the same to screen readers but stays visually hidden to avoid saying it twice.
function setBusy(busy) {
  ui.checkBtn.disabled = busy;
  ui.recheckBtn.disabled = busy;
  ui.checkBtn.classList.toggle('busy', busy);
  ui.checkBtn.setAttribute('aria-busy', String(busy));
  ui.checkBtn.querySelector('.btn-label').textContent = t(busy ? 'ui_checkingButton' : 'ui_checkPage');
  ui.message.classList.toggle('sr-only', busy);
  if (busy) showMessage(t('ui_checking'));
}

// Domain in bold, the path below it in muted type.
function showCheckedUrl(url, { cloudflare = false } = {}) {
  let domain = url;
  let path = '';
  try {
    const parsed = new URL(url);
    domain = parsed.host;
    path = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    try { path = decodeURI(path); } catch { /* keep the encoded path */ }
  } catch { /* not a URL: show it as it is */ }
  ui.checkedUrl.querySelector('.domain').textContent = domain;
  ui.checkedUrl.querySelector('.path').textContent = path;
  ui.checkedUrl.querySelector('.cf-badge').hidden = !cloudflare;
  ui.checkedUrl.title = url;
  ui.checkedUrl.hidden = false;
}

function setStale(stale) {
  ui.stale.hidden = !stale;
}

async function inTab(func, args = []) {
  const [injection] = await chrome.scripting.executeScript({ target: { tabId: current.tabId }, func, args });
  return injection?.result;
}

function clearMarksIn(tabId) {
  chrome.scripting
    .executeScript({ target: { tabId }, func: () => globalThis.__geoHighlight?.clear() })
    .catch(() => {});
}

async function runCheck() {
  if (checking) return;
  checking = true;
  let tab = null;
  try {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    // Without the activeTab release the URL is hidden (undefined); then the injection decides.
    if (!tab?.id || (tab.url && !/^https?:/.test(tab.url))) {
      showMessage(t('ui_restricted'));
      return;
    }

    setBusy(true);
    await collectIn(tab);
  } catch (error) {
    showMessage(failureMessage(error, tab));
  } finally {
    checking = false;
    setBusy(false);
  }
}

class InjectionError extends Error {}

// Runs executeScript; any refusal by Chrome becomes an InjectionError.
async function inject(options) {
  try {
    return await chrome.scripting.executeScript(options);
  } catch (error) {
    throw new InjectionError(String(error?.message ?? error));
  }
}

function failureMessage(error, tab) {
  const message = String(error?.message ?? error);
  if (!(error instanceof InjectionError)) return t('ui_checkFailed', [message]);
  if (RESTRICTED_ERROR.test(message)) return t('ui_restricted');
  // Known URL = the tab is released, so the refusal is a real restriction (e.g. the PDF viewer).
  if (!tab?.url && NEEDS_ACTIVATION.test(message)) return t('ui_needsActivation');
  return t('ui_restricted');
}

async function collectIn(tab) {
  await inject({ target: { tabId: tab.id }, files: ['content/collector.js', 'content/highlight.js'] });
  const [{ result: data }] = await inject({
    target: { tabId: tab.id },
    func: () => globalThis.__geoCollect(),
  });
  // PDF, images, JSON, plain text: nothing to check. Keep the previous results untouched.
  if (!data || data.unsupported) {
    showMessage(t('ui_restricted'));
    return;
  }
  // A token in the tab's isolated world: a real navigation creates a new world and the token is gone.
  await inject({
    target: { tabId: tab.id },
    func: (token) => { globalThis.__geoToken = token; },
    args: [data.checkedAt],
  });
  const results = runChecks(data);
  if (current && current.tabId !== tab.id) clearMarksIn(current.tabId);
  current = { tabId: tab.id, url: data.url, checkedAt: data.checkedAt, results, navigated: false };
  port?.postMessage({ tabId: tab.id });

  showMessage('');
  const cloudflare = results.some((result) => result.data?.cloudflare === true);
  showCheckedUrl(data.url, { cloudflare });
  setStale(false);
  focus = null;
  ui.intro.hidden = true;
  renderSummary(ui.summary, results, t);
  renderResults(ui.results, results, { t, onFindingClick: scrollToFinding, onSectionToggle: focusSection });
  mountAiSections({ title: data.title, lang: data.lang, names: providerNames(data.jsonLd), sections: data.sections });
  ui.csvBtn.disabled = false;
  await updateMarks();
}

// A new check starts the AI card fresh and stops a request that is still running.
function mountAiSections(page) {
  aiSections?.cancel();
  aiSections = null;
  if (!page.sections?.length) return;
  aiSections = createAiSections({ t, settings, client: aiClient, page, onJump: scrollToFinding });
  ui.results.append(aiSections.element);
}

async function updateMarks() {
  if (!current || current.navigated) return;
  const marks = marksFor(current.results, t, { focus, showAll: ui.marksToggle.checked });
  await inTab((items) => {
    if (items.length) globalThis.__geoHighlight.show(items);
    else globalThis.__geoHighlight.clear();
  }, [marks]).catch(() => {});
}

// Opening a section focuses its marks; closing the focused one returns to the switch.
function focusSection(checkId, open) {
  if (open) focus = checkId;
  else if (focus === checkId) focus = null;
  else return;
  updateMarks();
}

async function scrollToFinding(targetId) {
  if (!current) return;
  if (current.navigated) {
    showMessage(t('ui_noLocation'));
    return;
  }
  // A closed tab cannot be activated: mark the results as outdated.
  const tabExists = await chrome.tabs.update(current.tabId, { active: true }).then(() => true, () => false);
  if (!tabExists) {
    current.navigated = true;
    setStale(true);
    showMessage(t('ui_noLocation'));
    return;
  }
  // The mark's full text appears in a bubble at the spot, even when the marks are switched off.
  const mark = buildMarks(current.results, t).find((item) => item.id === targetId) ?? null;
  const found = await inTab(
    (id, shown) => globalThis.__geoHighlight?.scrollTo(id, shown) ?? false,
    [targetId, mark],
  ).catch(() => null);
  showMessage(found === false ? t('ui_noLocation') : '');
}

function exportCsv() {
  if (!current) return;
  const rows = buildCsvRows({ url: current.url, checkedAt: current.checkedAt, results: current.results, t, ai: aiSections?.csvData() ?? null });
  const csv = toCsv(rows);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = csvFileName(current.url, current.checkedAt);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

ui.checkBtn.addEventListener('click', runCheck);
ui.recheckBtn.addEventListener('click', runCheck);
ui.marksToggle.addEventListener('change', updateMarks);
ui.csvBtn.addEventListener('click', exportCsv);
ui.settingsBtn.addEventListener('click', () => chrome.runtime.openOptionsPage());
// Providers added or changed in the settings appear in the open panel right away.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (PROVIDERS_KEY in changes || DEFAULT_KEY in changes)) aiSections?.refresh();
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  if (!current || (ownWindowId !== null && windowId !== ownWindowId)) return;
  setStale(current.navigated || tabId !== current.tabId);
});

// Is the checked document still the one in the tab? Only our token in its isolated world can tell.
async function stillSameDocument(checked) {
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: checked.tabId },
      func: () => globalThis.__geoToken ?? null,
    });
    return injection?.result === checked.checkedAt;
  } catch {
    return false;
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (!current || tabId !== current.tabId) return;
  current.navigated = true;
  setStale(true);
});

// The toolbar icon was clicked (this releases the tab via activeTab): check right away.
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'granted') runCheck();
});

chrome.tabs.onUpdated.addListener(async (tabId, info) => {
  if (!current || current.navigated || tabId !== current.tabId) return;
  // pushState navigation keeps the document (and our token), so a changed address is decisive.
  // A change of the #fragment alone is not a new page.
  if (info.url && changedBeyondFragment(current.url, info.url)) {
    current.navigated = true;
    setStale(true);
    return;
  }
  // 'loading' can arrive before a reload commits, so 'complete' is probed as well.
  if (!info.url && info.status !== 'loading' && info.status !== 'complete') return;
  const checked = current;
  if (await stillSameDocument(checked)) return;
  if (current !== checked) return;
  current.navigated = true;
  setStale(true);
});
