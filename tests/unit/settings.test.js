import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSettings, PROVIDERS_KEY, DEFAULT_KEY, keyName } from '../../extension/lib/settings.js';

// Same promise API as chrome.storage.local / chrome.storage.session.
function fakeArea() {
  const data = {};
  return {
    data,
    async get(keys) {
      if (keys === null) return structuredClone(data);
      return Object.fromEntries([].concat(keys).filter((key) => key in data).map((key) => [key, structuredClone(data[key])]));
    },
    async set(items) { Object.assign(data, structuredClone(items)); },
    async remove(keys) { for (const key of [].concat(keys)) delete data[key]; },
  };
}

function setup() {
  const local = fakeArea();
  const session = fakeArea();
  let counter = 0;
  const settings = createSettings({ local, session, newId: () => `id${++counter}` });
  return { local, session, settings };
}

const ollama = { type: 'ollama', name: 'Lokal', baseUrl: 'http://127.0.0.1:8080/v1', model: 'llama' };

test('the first saved provider becomes the default; saving again keeps its id', async () => {
  const { local, settings } = setup();
  const first = await settings.saveProvider(ollama);
  const second = await settings.saveProvider({ ...ollama, name: 'Zweiter' });
  assert.equal(first.id, 'id1');
  assert.equal(await settings.getDefaultId(), 'id1');
  await settings.saveProvider({ ...first, model: 'mistral' });
  assert.deepEqual((await settings.listProviders()).map((p) => [p.id, p.model]), [['id1', 'mistral'], ['id2', 'llama']]);
  assert.equal((await settings.getProvider(second.id)).name, 'Zweiter');
  assert.equal(await settings.getProvider('fehlt'), null);
  assert.ok(PROVIDERS_KEY in local.data);
});

test('keys only ever go to the session storage, never to the disk', async () => {
  const { local, session, settings } = setup();
  const { id } = await settings.saveProvider(ollama);
  await settings.setKey(id, 'geheim-1');
  assert.equal(session.data[keyName(id)], 'geheim-1');
  assert.ok(!JSON.stringify(local.data).includes('geheim-1'));
  assert.equal(await settings.getKey(id), 'geheim-1');
  await settings.setKey(id, '');
  assert.equal(await settings.getKey(id), '');
  assert.equal(keyName(id) in session.data, false);
});

test('keys stored by older versions are deleted, providers and the current key stay', async () => {
  const { local, session, settings } = setup();
  const { id } = await settings.saveProvider(ollama);
  await settings.setKey(id, 'aktuell');
  await local.set({ [keyName(id)]: 'alt-1', [keyName('weg')]: 'alt-2' });
  await settings.removeStoredKeys();
  assert.deepEqual(Object.keys(local.data).sort(), [DEFAULT_KEY, PROVIDERS_KEY].sort());
  assert.equal((await settings.listProviders()).length, 1);
  assert.equal(session.data[keyName(id)], 'aktuell');
});

test('deleting removes the entry and its key everywhere and moves the default', async () => {
  const { local, session, settings } = setup();
  const first = await settings.saveProvider(ollama);
  const second = await settings.saveProvider({ ...ollama, name: 'Zweiter' });
  await settings.setKey(first.id, 'a');
  await settings.setKey(second.id, 'b');
  await settings.deleteProvider(first.id);
  assert.deepEqual((await settings.listProviders()).map((p) => p.id), [second.id]);
  assert.equal(session.data[keyName(first.id)], undefined);
  assert.equal(await settings.getDefaultId(), second.id);
  await settings.deleteProvider(second.id);
  assert.equal(session.data[keyName(second.id)], undefined);
  assert.equal(DEFAULT_KEY in local.data, false);
});
