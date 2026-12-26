// AI provider types. "adapter" picks the request format in lib/ai/client.js.
// Cloud providers have a fixed address; only "Ollama / own server" takes the address from the settings.
export const PROVIDER_TYPES = {
  claude: { labelKey: 'ui_type_claude', adapter: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', needsKey: true, editableUrl: false },
  openai: { labelKey: 'ui_type_openai', adapter: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true, editableUrl: false },
  gemini: { labelKey: 'ui_type_gemini', adapter: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, editableUrl: false },
  mistral: { labelKey: 'ui_type_mistral', adapter: 'openai', baseUrl: 'https://api.mistral.ai/v1', needsKey: true, editableUrl: false },
  ollama: { labelKey: 'ui_type_ollama', adapter: 'openai', baseUrl: 'http://localhost:11434/v1', needsKey: false, editableUrl: true },
};

export function baseUrlFor(provider) {
  const type = PROVIDER_TYPES[provider?.type];
  if (!type || type.editableUrl) return provider?.baseUrl ?? '';
  return type.baseUrl;
}

// http(s) only; no trailing slash, query or fragment. Returns null for anything else.
export function normalizeBaseUrl(value) {
  let url;
  try { url = new URL(String(value ?? '').trim()); } catch { return null; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

// http to another device: key and page text could be read on the network. This computer itself is fine.
export function isUnencrypted(baseUrl) {
  if (!baseUrl) return false;
  const { protocol, hostname } = new URL(baseUrl);
  return protocol === 'http:' && !/^((.+\.)?localhost|127(\.\d+){3}|\[::1\])$/.test(hostname);
}

// The host permission Chrome has to grant for this address (with port, e.g. "http://127.0.0.1:8080/*").
export function originPattern(baseUrl) {
  return `${new URL(baseUrl).origin}/*`;
}

// Model to pre-select after "Test connection": for Claude a Haiku model (small and cheap).
// Mistral's list also holds models for code, embeddings and OCR: better none than an unsuitable one.
export function preferredModel(type, models) {
  if (type === 'mistral') return models.find((id) => id === 'mistral-small-latest') ?? '';
  if (type === 'claude') return models.find((id) => id.includes('haiku')) ?? models[0] ?? '';
  return models[0] ?? '';
}
