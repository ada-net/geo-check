// The collector reports load problems as language-neutral codes ("reason:timeout",
// "reason:notHtml:<type>", "reason:redirect:<url>"); the side panel turns them into text.
const KEYS = {
  timeout: 'ui_reason_timeout',
  tooLarge: 'ui_reason_tooLarge',
  notHtml: 'ui_reason_notHtml',
  redirect: 'ui_reason_redirect',
};

export function parseReason(value) {
  const match = /^reason:([A-Za-z]+)(?::(.*))?$/s.exec(String(value ?? ''));
  if (!match || !KEYS[match[1]]) return null;
  return { key: KEYS[match[1]], args: match[2] === undefined ? [] : [match[2]] };
}
