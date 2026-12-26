export function makeData(overrides = {}) {
  return {
    url: 'https://example.com/blog/artikel',
    origin: 'https://example.com',
    path: '/blog/artikel',
    checkedAt: '2026-11-12T10:00:00.000Z',
    headings: [],
    blocks: [],
    raw: { ok: true, status: 200, error: null, bodyText: '', jsonLd: [], headers: {} },
    robots: { status: 404, text: null, error: null },
    meta: { robots: [], author: null, published: null, modified: null },
    jsonLd: [],
    microdata: [],
    trust: { relAuthor: null, itempropAuthor: null, byline: null, times: [], externalLinks: { count: 0, samples: [] } },
    ...overrides,
  };
}

export function rawWith(overrides) {
  return { ...makeData().raw, ...overrides };
}

export const codes = (result) => result.findings.map((item) => item.code);
