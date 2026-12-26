import { AiError } from './errors.js';

// Request format of OpenAI, also spoken by Mistral, Gemini (OpenAI-compatible endpoint) and Ollama.
const headersFor = (key) => ({
  'content-type': 'application/json',
  ...(key ? { authorization: `Bearer ${key}` } : {}),
});

export function modelsRequest(baseUrl, key) {
  return { url: `${baseUrl}/models`, init: { method: 'GET', headers: headersFor(key) } };
}

export function parseModels(body) {
  const list = Array.isArray(body?.data) ? body.data : [];
  return list.map((entry) => entry?.id).filter((id) => typeof id === 'string' && id).sort();
}

// Mistral Large 4 always reasons, by default at the highest level: minutes per request.
const isMistralLarge = (baseUrl, model) => baseUrl.startsWith('https://api.mistral.ai/') && /^mistral-large-(latest|4)/.test(model);

// The schema goes into the system text as well: not every compatible server enforces a JSON schema.
export function completionRequest(baseUrl, key, { model, system, user, schema }) {
  return {
    url: `${baseUrl}/chat/completions`,
    init: {
      method: 'POST',
      headers: headersFor(key),
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: `${system}\n\nJSON schema of the answer:\n${JSON.stringify(schema)}` },
          { role: 'user', content: user },
        ],
        response_format: { type: 'json_object' },
        ...(isMistralLarge(baseUrl, model) ? { reasoning_effort: 'low' } : {}),
      }),
    },
  };
}

export function parseCompletion(body) {
  const content = body?.choices?.[0]?.message?.content;
  // Reasoning models (e.g. Mistral Large) answer with a list of parts: their thoughts and the text.
  const text = Array.isArray(content)
    ? content.filter((part) => part?.type === 'text' && typeof part.text === 'string').map((part) => part.text).join('')
    : content;
  if (typeof text !== 'string' || !text.trim()) throw new AiError('badResponse');
  return text;
}
