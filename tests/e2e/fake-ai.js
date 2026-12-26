import { createServer } from 'node:http';

// Simulates an OpenAI-compatible AI server (like Ollama) for the browser tests: no real provider, no costs.
// Behaviour by model name:
//   test-model    finds problems in two sections of test-pages/sections.html and a tip in one, all others are ok
//   half-model    like test-model, but answers with prose for the packet with section 6
//   slow-model    never answers (for timeout and cancel)
//   broken-model  answers with prose instead of JSON
//   reject-model  answers 403, like Ollama rejecting a foreign origin
const MODELS = ['test-model', 'half-model', 'slow-model', 'broken-model', 'reject-model'];
const ALL_OK = { standalone: 'ok', clear: 'ok', facts: 'ok', answerFirst: 'ok', heading: 'ok' };
const NO_SUGGESTION = { heading: { level: 1, text: '' }, text: '' };

function review({ index, text }) {
  if (text.includes('Wie oben erwähnt')) {
    return {
      index,
      checks: { ...ALL_OK, standalone: 'problem', heading: 'problem' },
      problems: [
        { check: 'standalone', quote: 'Wie oben erwähnt', why: 'Der Abschnitt verweist auf einen anderen.', missing: [] },
        { check: 'heading', quote: 'Gut zu wissen', why: 'Die Überschrift nennt kein Thema.', missing: ['Thema'] },
      ],
      suggestion: { heading: { level: 2, text: 'Für wen gilt das Angebot?' }, text: '' },
    };
  }
  if (text.includes('Lösungen für Ihren Erfolg')) {
    return {
      index,
      checks: { ...ALL_OK, clear: 'problem' },
      problems: [{ check: 'clear', quote: 'erstklassige Lösungen', why: 'Unklar, was angeboten wird.', missing: ['Leistung', 'Zielgruppe'] }],
      suggestion: { ...NO_SUGGESTION, text: 'Musterwerk bietet seit 1987 [Leistung] für [Zielgruppe].' },
    };
  }
  if (text.includes('Wer kennt es nicht')) {
    return {
      index,
      checks: { ...ALL_OK, answerFirst: 'tip' },
      problems: [{ check: 'answerFirst', quote: 'Wer kennt es nicht', why: 'Die Termine stehen erst am Ende.', missing: [] }],
      suggestion: NO_SUGGESTION,
    };
  }
  return { index, checks: ALL_OK, problems: [], suggestion: NO_SUGGESTION };
}

export function startFakeAi({ port = 0 } = {}) {
  const requests = [];
  const server = createServer(async (request, response) => {
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
      response.end(JSON.stringify(body));
    };
    const answer = (content) => send(200, { choices: [{ message: { content } }] });
    if (request.method === 'OPTIONS') {
      response.writeHead(204, {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'authorization, content-type',
        'access-control-allow-methods': 'GET, POST',
      });
      response.end();
      return;
    }
    const { pathname } = new URL(request.url, 'http://localhost');
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    requests.push({ method: request.method, path: pathname, headers: request.headers, body });

    if (request.method === 'GET' && pathname === '/v1/models') {
      send(200, { object: 'list', data: MODELS.map((id) => ({ id, object: 'model' })) });
      return;
    }
    if (request.method === 'POST' && pathname === '/v1/chat/completions') {
      if (body.model === 'slow-model') return;
      if (body.model === 'reject-model') { send(403, { error: 'origin not allowed' }); return; }
      const user = body.messages.find((message) => message.role === 'user').content;
      const { sections } = JSON.parse(user.slice(user.indexOf('{')));
      const broken = body.model === 'broken-model' || (body.model === 'half-model' && sections.some(({ index }) => index === 6));
      answer(broken ? 'Gerne! Hier sind meine Ideen.' : JSON.stringify({ sections: sections.map(review) }));
      return;
    }
    send(404, { error: 'not found' });
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({ server, requests, url: `http://127.0.0.1:${server.address().port}/v1` });
    });
  });
}
