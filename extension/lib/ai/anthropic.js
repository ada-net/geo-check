import { AiError } from './errors.js';

// Claude Messages API, called directly from the extension (no SDK: it would need a build step).
// "anthropic-dangerous-direct-browser-access" is required for requests from a browser context.
const API_VERSION = '2026-10-21';

const headersFor = (key) => ({
  'content-type': 'application/json',
  'x-api-key': key,
  'anthropic-version': API_VERSION,
  'anthropic-dangerous-direct-browser-access': 'true',
});

export function modelsRequest(baseUrl, key) {
  return { url: `${baseUrl}/models?limit=100`, init: { method: 'GET', headers: headersFor(key) } };
}

export function parseModels(body) {
  const list = Array.isArray(body?.data) ? body.data : [];
  return list.map((entry) => entry?.id).filter((id) => typeof id === 'string' && id);
}

// No effort and no sampling parameters: older models from the list would reject them.
export function completionRequest(baseUrl, key, { model, system, user, schema }) {
  return {
    url: `${baseUrl}/messages`,
    init: {
      method: 'POST',
      headers: headersFor(key),
      body: JSON.stringify({
        model,
        max_tokens: 16000,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { format: { type: 'json_schema', schema } },
      }),
    },
  };
}

export function parseCompletion(body) {
  if (body?.stop_reason === 'refusal') throw new AiError('badResponse');
  const blocks = Array.isArray(body?.content) ? body.content : [];
  const text = blocks.filter((block) => block?.type === 'text').map((block) => block.text).join('');
  if (!text.trim()) throw new AiError('badResponse');
  return text;
}
