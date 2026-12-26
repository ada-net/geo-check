// Scans all tracked files and commit identities for personal data before publishing.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ALLOWED_EMAIL = /(@users\.noreply\.github\.com|^noreply@anthropic\.com|@example\.(com|org|net))$/i;
const PATTERNS = [
  { name: 'email address', regex: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, allow: ALLOWED_EMAIL },
  { name: 'local path', regex: /\/Users\/[^\s'"`]+|[A-Z]:\\Users\\[^\s'"`]+/g },
  { name: 'API key', regex: /\b(sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{30,}|ghp_[A-Za-z0-9]{30,})\b/g },
];
const SKIP = new Set(['package-lock.json', 'scripts/privacy-scan.js']);

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const hits = [];

// -z: file names come NUL-separated and unquoted, so umlauts and spaces are safe.
for (const file of git('ls-files', '-z').split('\0').filter(Boolean)) {
  if (SKIP.has(file)) continue;
  const text = readFileSync(file, 'utf8');
  for (const { name, regex, allow } of PATTERNS) {
    for (const match of text.matchAll(regex)) {
      if (allow && allow.test(match[0])) continue;
      hits.push(`${file}: ${name}: ${match[0]}`);
    }
  }
}

for (const email of new Set(git('log', '--format=%ae%n%ce').split('\n').filter(Boolean))) {
  if (!ALLOWED_EMAIL.test(email)) hits.push(`Git history: email that is not anonymous ${email}`);
}

if (hits.length) {
  console.error('Possible personal data found:\n' + hits.join('\n'));
  process.exit(1);
}
console.log('No personal data found.');
