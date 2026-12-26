import { parseReason } from '../lib/reason.js';

// Load problems from the collector arrive as codes ("reason:timeout"); translate them here.
function resolve(param) {
  const reason = parseReason(param);
  return reason ? t(reason.key, reason.args) : String(param);
}

export function t(key, params = []) {
  const text = chrome.i18n.getMessage(key, params.map(resolve));
  return text || key;
}

export function applyI18n(root = document) {
  for (const element of root.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n);
  }
}
