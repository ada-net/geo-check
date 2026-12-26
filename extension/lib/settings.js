// Provider entries and keys. Entries live in storage.local (this computer only, never synced). Keys only live in
// storage.session: memory only, gone when Chrome quits or the extension is reloaded. They never go to the disk.
export const PROVIDERS_KEY = 'aiProviders';
export const DEFAULT_KEY = 'aiDefaultProvider';
const KEY_PREFIX = 'aiKey:';
export const keyName = (id) => `${KEY_PREFIX}${id}`;

export function createSettings({
  local = chrome.storage.local,
  session = chrome.storage.session,
  newId = () => crypto.randomUUID(),
} = {}) {
  async function listProviders() {
    return (await local.get(PROVIDERS_KEY))[PROVIDERS_KEY] ?? [];
  }

  async function getProvider(id) {
    return (await listProviders()).find((provider) => provider.id === id) ?? null;
  }

  async function getDefaultId() {
    return (await local.get(DEFAULT_KEY))[DEFAULT_KEY] ?? null;
  }

  async function setDefault(id) {
    await local.set({ [DEFAULT_KEY]: id });
  }

  // provider: { id?, type, name, baseUrl, model }. Returns the stored entry (with id).
  async function saveProvider(provider) {
    const entry = {
      id: provider.id ?? newId(),
      type: provider.type,
      name: provider.name,
      baseUrl: provider.baseUrl,
      model: provider.model ?? '',
    };
    const list = await listProviders();
    const next = list.some((item) => item.id === entry.id)
      ? list.map((item) => (item.id === entry.id ? entry : item))
      : [...list, entry];
    await local.set({ [PROVIDERS_KEY]: next });
    if (!(await getDefaultId())) await setDefault(entry.id);
    return entry;
  }

  // An empty key removes it.
  async function setKey(id, key) {
    if (key) await session.set({ [keyName(id)]: key });
    else await session.remove(keyName(id));
  }

  async function getKey(id) {
    const name = keyName(id);
    return (await session.get(name))[name] ?? '';
  }

  // Up to version 0.3.0 keys could be stored permanently: delete what is left of them.
  async function removeStoredKeys() {
    const names = Object.keys(await local.get(null)).filter((name) => name.startsWith(KEY_PREFIX));
    if (names.length) await local.remove(names);
  }

  async function deleteProvider(id) {
    const next = (await listProviders()).filter((provider) => provider.id !== id);
    await local.set({ [PROVIDERS_KEY]: next });
    await setKey(id, '');
    if ((await getDefaultId()) !== id) return;
    if (next.length) await setDefault(next[0].id);
    else await local.remove(DEFAULT_KEY);
  }

  return { listProviders, getProvider, getDefaultId, setDefault, saveProvider, setKey, getKey, removeStoredKeys, deleteProvider };
}
