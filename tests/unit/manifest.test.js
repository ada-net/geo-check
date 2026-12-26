import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

test('manifest is MV3 with minimal permissions; AI hosts only as optional permissions', () => {
  const manifest = read('../../extension/manifest.json');
  assert.equal(manifest.manifest_version, 3);
  // activeTab: access only to the tab where the user clicked the icon. storage: settings. No install warning.
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'sidePanel', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  // Requested at runtime, one origin per configured AI provider.
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*', 'http://*/*']);
  assert.equal(manifest.options_page, 'options/options.html');
  assert.equal(manifest.side_panel.default_path, 'sidepanel/sidepanel.html');
  assert.equal(manifest.default_locale, 'en'); // unknown browser languages fall back to English
  assert.equal(manifest.minimum_chrome_version, '116');
});

test('extension name is translated in de and en', () => {
  for (const lang of ['de', 'en']) {
    const messages = read(`../../extension/_locales/${lang}/messages.json`);
    assert.ok(messages.extName.message);
    assert.ok(messages.extDescription.message);
  }
});
