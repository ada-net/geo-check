// robots.txt parsing and matching following RFC 9309.

export function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;

  for (const rawLine of String(text ?? '').split(/\r\n|\r|\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      // Only the product token counts, e.g. "GPTBot/1.0" -> "gptbot".
      const token = value.match(/^[a-z_*-]+/i)?.[0];
      if (token) current.agents.push(token.toLowerCase());
      lastWasAgent = true;
      continue;
    }

    // Only rule lines end a run of user-agent lines; other keys
    // (crawl-delay, sitemap, unknown) are skipped without splitting the group.
    if (key !== 'allow' && key !== 'disallow') continue;
    lastWasAgent = false;
    if (current && value !== '') {
      current.rules.push(compileRule(key, value));
    }
  }
  return groups;
}

// RFC 9309 §2.2.2: compare in a normalised form. Existing %xx escapes are
// uppercased, non-ASCII characters are percent-encoded as UTF-8.
const encoder = new TextEncoder();

function normalizeEncoding(value) {
  let out = '';
  for (const char of String(value).replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase())) {
    if (char.codePointAt(0) < 0x80) {
      out += char;
    } else {
      for (const byte of encoder.encode(char)) out += `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
    }
  }
  return out;
}

// A pattern is compiled once: normalised, split at "*" into literal segments,
// with a trailing "$" turned into an end anchor ("$" elsewhere is literal).
function compileRule(type, pattern) {
  const normalized = normalizeEncoding(pattern);
  const anchored = normalized.endsWith('$');
  const body = anchored ? normalized.slice(0, -1) : normalized;
  return { type, pattern, length: normalized.length, segments: body.split('*'), anchored };
}

// After a "*" every later position is reachable, so only the smallest
// reachable position matters: each segment is matched at its leftmost
// occurrence. Cost is linear in the path length per segment.
function matches(path, { segments, anchored }) {
  const first = segments[0];
  if (!path.startsWith(first)) return false;
  if (segments.length === 1) return !anchored || path.length === first.length;
  let position = first.length;
  for (let i = 1; i < segments.length - 1; i += 1) {
    const found = path.indexOf(segments[i], position);
    if (found === -1) return false;
    position = found + segments[i].length;
  }
  const last = segments[segments.length - 1];
  if (anchored) return path.endsWith(last) && path.length - last.length >= position;
  return path.indexOf(last, position) !== -1;
}

export function isAllowed(groups, userAgent, path) {
  const agent = userAgent.toLowerCase();
  let matched = groups.filter((group) => group.agents.includes(agent));
  let groupType = 'specific';
  if (matched.length === 0) {
    matched = groups.filter((group) => group.agents.includes('*'));
    groupType = matched.length > 0 ? 'wildcard' : 'none';
  }

  const target = normalizeEncoding(path);
  let best = null;
  let bestLength = -1;
  for (const group of matched) {
    for (const rule of group.rules) {
      if (!matches(target, rule)) continue;
      const longer = rule.length > bestLength;
      const tieAllow = best && rule.length === bestLength && rule.type === 'allow';
      if (longer || tieAllow) {
        best = rule;
        bestLength = rule.length;
      }
    }
  }
  return { allowed: !best || best.type === 'allow', rule: best && { type: best.type, pattern: best.pattern }, groupType };
}

export function hasCloudflareManagedBlock(text) {
  return /cloudflare managed/i.test(String(text ?? ''));
}
