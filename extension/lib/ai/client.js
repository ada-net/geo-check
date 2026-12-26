import { AiError, errorForStatus } from './errors.js';
import { PROVIDER_TYPES, baseUrlFor } from './providers.js';
import * as anthropic from './anthropic.js';
import * as openai from './openai-compatible.js';

const ADAPTERS = { anthropic, openai };
// Local and reasoning models are slow: five minutes before giving up.
export const TIMEOUT_MS = 300000;

// The answer text as JSON; models sometimes wrap it in a ```json fence.
export function parseJsonText(text) {
  const trimmed = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new AiError('badResponse');
  }
}

// fetch is a parameter so the tests run without network. Keys only travel in the request headers.
export function createAiClient({ fetch: fetchImpl = (...args) => globalThis.fetch(...args), timeoutMs = TIMEOUT_MS } = {}) {
  async function send(provider, { url, init }, signal) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    const onAbort = () => controller.abort();
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const failure = (fallback) => new AiError(timedOut ? 'timeout' : signal?.aborted ? 'cancelled' : fallback);
    try {
      let response;
      try {
        // No redirects: key and page text only go to the address the user allowed. No cookies: Chrome would
        // otherwise add those of the provider's website, e.g. of the user's login there.
        response = await fetchImpl(url, { ...init, redirect: 'error', credentials: 'omit', signal: controller.signal });
      } catch {
        throw failure('unreachable');
      }
      if (!response.ok) throw errorForStatus(response.status, provider.type);
      try {
        return await response.json();
      } catch {
        throw failure('badResponse');
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  function adapterFor(provider) {
    const type = PROVIDER_TYPES[provider?.type];
    if (!type) throw new AiError('server');
    return ADAPTERS[type.adapter];
  }

  return {
    async listModels(provider, key, { signal } = {}) {
      const adapter = adapterFor(provider);
      return adapter.parseModels(await send(provider, adapter.modelsRequest(baseUrlFor(provider), key), signal));
    },
    async completeJson(provider, key, { system, user, schema, signal } = {}) {
      const adapter = adapterFor(provider);
      if (!provider.model) throw new AiError('noModel');
      const request = adapter.completionRequest(baseUrlFor(provider), key, { model: provider.model, system, user, schema });
      return parseJsonText(adapter.parseCompletion(await send(provider, request, signal)));
    },
  };
}
