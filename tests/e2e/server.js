import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../test-pages/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Simulates a site behind Cloudflare so the Cloudflare hints can be tested.
const BASE_HEADERS = { server: 'cloudflare', 'cf-ray': '0000000000000000-ZRH' };

// Special routes for the collector's own fetch() of the page (the "raw" HTML).
// They only react to requests that are NOT a navigation: the browser sends
// "Sec-Fetch-Mode: navigate" when it opens a page, but "cors" (or "same-origin")
// for fetch(). So opening one of these pages always gives test-pages/raw-fetch.html,
// while the collector's fetch() of the same URL deterministically gets:
//   /slow-page.html     headers and a first chunk, then the body never finishes
//   /redirect-me.html   302 redirect to /trust-missing.html
//   /json-raw.html      a JSON document (content-type application/json)
//   /huge-raw.html      content-length of 20 MB, then the body never finishes
// Options:
//   robots: 'html'  /robots.txt answers with text/plain but an HTML body (single-page app)
//   robots: 'slow'  /robots.txt sends headers, then the body never finishes
const isNavigation = (request) => request.headers['sec-fetch-mode'] === 'navigate';

function hang(response, headers) {
  response.writeHead(200, headers);
  response.write('<!doctype html><html><body><p>Anfang');
  // The response is never ended; the client has to give up.
}

const FETCH_ROUTES = {
  '/slow-page.html': (response, headers) => hang(response, { ...headers, 'content-type': TYPES['.html'] }),
  '/redirect-me.html': (response, headers) => {
    response.writeHead(302, { ...headers, location: '/trust-missing.html' });
    response.end();
  },
  '/json-raw.html': (response, headers) => {
    response.writeHead(200, { ...headers, 'content-type': 'application/json; charset=utf-8' });
    response.end('{"beispiel": true}');
  },
  '/huge-raw.html': (response, headers) => hang(response, {
    ...headers, 'content-type': TYPES['.html'], 'content-length': String(20 * 1024 * 1024),
  }),
};

export function startServer({ port = 0, robots = null } = {}) {
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    let safePath = normalize(pathname === '/' ? '/index.html' : pathname);
    const headers = { ...BASE_HEADERS };
    if (pathname === '/noindex.html') headers['x-robots-tag'] = 'noindex';

    if (FETCH_ROUTES[pathname]) {
      if (!isNavigation(request)) {
        FETCH_ROUTES[pathname](response, headers);
        return;
      }
      safePath = '/raw-fetch.html';
    }
    if (pathname === '/robots.txt' && robots === 'html') {
      response.writeHead(200, { ...headers, 'content-type': TYPES['.txt'] });
      response.end('\n<!DOCTYPE html><html><body>App</body></html>');
      return;
    }
    if (pathname === '/robots.txt' && robots === 'slow') {
      hang(response, { ...headers, 'content-type': TYPES['.txt'] });
      return;
    }

    try {
      const body = await readFile(join(ROOT, safePath));
      response.writeHead(200, { ...headers, 'content-type': TYPES[extname(safePath)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404, { ...headers, 'content-type': 'text/plain; charset=utf-8' });
      response.end('not found');
    }
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await startServer({ port: Number(process.env.PORT) || 8080 });
  console.log(`Test-Seiten laufen auf ${url}`);
}
