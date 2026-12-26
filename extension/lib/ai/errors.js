import { baseUrlFor } from './providers.js';

// One error type for everything that can go wrong with an AI request. "code" is one of the keys of
// ERROR_KEYS or "cancelled" (the user stopped the request: no message).
export class AiError extends Error {
  constructor(code, { status = null } = {}) {
    super(code);
    this.name = 'AiError';
    this.code = code;
    this.status = status;
  }
}

// Literal message keys (the locale test finds them here).
export const ERROR_KEYS = {
  noPermission: 'ui_aiErr_noPermission',
  noKey: 'ui_aiErr_noKey',
  badKey: 'ui_aiErr_badKey',
  originRejected: 'ui_aiErr_originRejected',
  limit: 'ui_aiErr_limit',
  unreachable: 'ui_aiErr_unreachable',
  timeout: 'ui_aiErr_timeout',
  badResponse: 'ui_aiErr_badResponse',
  server: 'ui_aiErr_server',
  noModel: 'ui_aiErr_noModel',
};

// Ollama answers 403 when the request comes from an origin it does not allow (OLLAMA_ORIGINS);
// a proxy in front of it answers 401 for a wrong key. Cloud providers use 401/403 for bad keys.
export function errorForStatus(status, providerType) {
  if (status === 401) return new AiError('badKey', { status });
  if (status === 403) return new AiError(providerType === 'ollama' ? 'originRejected' : 'badKey', { status });
  if (status === 402 || status === 429) return new AiError('limit', { status });
  return new AiError('server', { status });
}

// The text for the user. Keys never appear in it.
export function errorMessage(t, error, provider) {
  const code = ERROR_KEYS[error?.code] ? error.code : 'server';
  // Functions, so only the needed value is computed (an incomplete address must not break other messages).
  const params = {
    noPermission: () => [new URL(baseUrlFor(provider)).origin],
    // Only this extension: "chrome-extension://*" would open Ollama to every installed extension.
    originRejected: () => [`chrome-extension://${globalThis.chrome?.runtime?.id ?? ''}`],
    unreachable: () => [provider.name],
    server: () => [String(error?.status ?? '–')],
  }[code]?.() ?? [];
  return t(ERROR_KEYS[code], params);
}
