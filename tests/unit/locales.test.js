import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKS } from '../../extension/checks/index.js';

const EXT = fileURLToPath(new URL('../../extension/', import.meta.url));
const load = (lang) => JSON.parse(readFileSync(join(EXT, '_locales', lang, 'messages.json'), 'utf8'));
const de = load('de');
const en = load('en');

function filesIn(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === '_locales') return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

function usedKeys() {
  const keys = new Set();
  for (const file of filesIn(EXT)) {
    if (!/\.(js|html|json)$/.test(file)) continue;
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\('([A-Za-z0-9_]+)'/g)) keys.add(match[1]);
    for (const match of source.matchAll(/data-i18n="([A-Za-z0-9_]+)"/g)) keys.add(match[1]);
    for (const match of source.matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) keys.add(match[1]);
    // String literals such as 'headings_jump' or 'ui_table_bot' that are passed to t() indirectly.
    for (const match of source.matchAll(/'((?:ui|check|level|csv|headings|js|crawler|structured|trust)_[A-Za-z0-9_]+)'/g)) keys.add(match[1]);
  }
  for (const { id } of CHECKS) keys.add(`check_${id}`);
  for (const level of ['ok', 'hint', 'problem', 'unavailable', 'error']) keys.add(`level_${level}`);
  for (const visibility of ['hidden', 'collapsed']) keys.add(`ui_vis_${visibility}`);
  return [...keys];
}

test('de and en contain the same keys', () => {
  assert.deepEqual(Object.keys(de).sort(), Object.keys(en).sort());
});

test('every key used in the code exists', () => {
  const missing = usedKeys().filter((key) => !de[key]);
  assert.deepEqual(missing, []);
});

test('no unused keys', () => {
  const used = new Set(usedKeys());
  assert.deepEqual(Object.keys(de).filter((key) => !used.has(key)), []);
});

test('messages are not empty and only use $1–$9 substitutions', () => {
  for (const messages of [de, en]) {
    for (const [key, value] of Object.entries(messages)) {
      assert.ok(value.message.trim(), key);
      assert.doesNotMatch(value.message, /\$(?![1-9])/, key);
    }
  }
});
