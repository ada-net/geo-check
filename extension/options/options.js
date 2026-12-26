import { t, applyI18n } from '../sidepanel/i18n.js';
import { createSettings } from '../lib/settings.js';
import { createAiClient } from '../lib/ai/client.js';
import { PROVIDER_TYPES, baseUrlFor, normalizeBaseUrl, originPattern, preferredModel, isUnencrypted } from '../lib/ai/providers.js';
import { errorMessage } from '../lib/ai/errors.js';

document.documentElement.lang = t('ui_lang');
applyI18n();

const settings = createSettings();
const client = createAiClient();
const $ = (id) => document.getElementById(id);
const form = $('provider-form');
const fields = {
  type: $('f-type'), name: $('f-name'), url: $('f-url'), key: $('f-key'), model: $('f-model'),
};
// The provider being edited (null = new one) and the address its stored key belongs to (null = no key).
let editingId = null;
let keyAddress = null;

function el(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(label, onClick) {
  const element = el('button', label);
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}

function setStatus(node, text, kind = '') {
  node.textContent = text;
  node.className = `${node.id === 'f-test-result' ? 'status-line' : 'message'} ${kind}`.trim();
  if (node.id !== 'f-test-result') node.hidden = !text;
}

for (const [id, type] of Object.entries(PROVIDER_TYPES)) {
  const option = el('option', t(type.labelKey));
  option.value = id;
  fields.type.append(option);
}

// Cloud providers have a fixed address; only "Ollama / own server" can be edited.
function applyType() {
  const type = PROVIDER_TYPES[fields.type.value];
  fields.url.value = type.baseUrl;
  fields.url.disabled = !type.editableUrl;
  $('f-key-hint').textContent = type.needsKey ? '' : t('ui_keyOptional');
  showAddressInfo();
}

const formAddress = () => {
  const type = PROVIDER_TYPES[fields.type.value];
  return type.editableUrl ? normalizeBaseUrl(fields.url.value) : type.baseUrl;
};

// A stored key only counts for the address it was entered for: never send it to another server.
const storedKeyFits = (address) => keyAddress !== null && address === keyAddress;

// Everything that depends on the address: the warning below it and the note about a stored key.
function showAddressInfo() {
  const hint = $('f-url-hint');
  const warn = isUnencrypted(formAddress());
  hint.textContent = warn ? t('ui_urlUnencrypted') : PROVIDER_TYPES[fields.type.value].editableUrl ? '' : t('ui_urlFixed');
  hint.classList.toggle('warn', warn);
  fields.key.placeholder = storedKeyFits(formAddress()) ? t('ui_keyStored') : '';
}

async function renderList() {
  const providers = await settings.listProviders();
  const defaultId = await settings.getDefaultId();
  $('empty-providers').hidden = providers.length > 0;
  $('provider-list').replaceChildren(...providers.map((provider) => {
    const row = el('div', undefined, 'provider');
    row.dataset.id = provider.id;
    const info = el('div', undefined, 'info');
    const name = el('div', undefined, 'name');
    name.append(el('span', provider.name));
    if (provider.id === defaultId) name.append(el('span', t('ui_default'), 'badge level-ok'));
    const typeLabel = t(PROVIDER_TYPES[provider.type]?.labelKey ?? 'ui_type_ollama');
    info.append(name, el('div', `${typeLabel} · ${provider.model || '–'} · ${baseUrlFor(provider)}`, 'sub'));
    const actions = el('div', undefined, 'actions');
    actions.append(button(t('ui_edit'), () => openForm(provider)));
    if (provider.id !== defaultId) {
      actions.append(button(t('ui_makeDefault'), async () => { await settings.setDefault(provider.id); await renderList(); }));
    }
    actions.append(button(t('ui_delete'), () => removeProvider(provider)));
    row.append(info, actions);
    return row;
  }));
}

async function openForm(provider = null) {
  const hasKey = Boolean(provider && (await settings.getKey(provider.id)));
  editingId = provider?.id ?? null;
  keyAddress = hasKey ? normalizeBaseUrl(baseUrlFor(provider)) : null;
  $('form-title').textContent = t(provider ? 'ui_providerEdit' : 'ui_providerNew');
  fields.type.value = provider?.type ?? 'claude';
  applyType();
  if (provider) fields.url.value = baseUrlFor(provider);
  fields.name.value = provider?.name ?? '';
  fields.model.value = provider?.model ?? '';
  fields.key.value = '';
  showAddressInfo();
  $('f-models').replaceChildren();
  setStatus($('f-test-result'), '');
  setStatus($('f-message'), '');
  form.hidden = false;
  fields.name.focus();
}

// The provider as it stands in the form (not saved yet). baseUrl is null when the address is invalid.
function formProvider() {
  const type = PROVIDER_TYPES[fields.type.value];
  return {
    id: editingId ?? undefined,
    type: fields.type.value,
    name: fields.name.value.trim() || t(type.labelKey),
    baseUrl: formAddress(),
    model: fields.model.value.trim(),
  };
}

// A typed key wins; an empty field keeps the stored key as long as the address stays the same.
async function formKey(provider) {
  return fields.key.value.trim() || (provider.id && storedKeyFits(provider.baseUrl) ? await settings.getKey(provider.id) : '');
}

// chrome.permissions.request needs the click: it is the first awaited call in the handlers.
async function testConnection() {
  const provider = formProvider();
  const result = $('f-test-result');
  if (!provider.baseUrl) { setStatus(result, t('ui_invalidUrl'), 'fail'); return; }
  const granted = await chrome.permissions.request({ origins: [originPattern(provider.baseUrl)] }).catch(() => false);
  if (!granted) { setStatus(result, t('ui_permissionDenied'), 'fail'); return; }
  setStatus(result, t('ui_testing'));
  try {
    const models = await client.listModels(provider, await formKey(provider));
    $('f-models').replaceChildren(...models.map((id) => { const option = el('option'); option.value = id; return option; }));
    if (!fields.model.value) fields.model.value = preferredModel(provider.type, models);
    setStatus(result, t('ui_testOk', [String(models.length)]), 'ok');
  } catch (error) {
    setStatus(result, errorMessage(t, error, provider), 'fail');
  }
}

async function save(event) {
  event.preventDefault();
  const provider = formProvider();
  const note = $('f-message');
  if (!provider.baseUrl) { setStatus(note, t('ui_invalidUrl'), 'fail'); return; }
  const granted = await chrome.permissions.request({ origins: [originPattern(provider.baseUrl)] }).catch(() => false);
  const key = await formKey(provider);
  if (PROVIDER_TYPES[provider.type].needsKey && !key) { setStatus(note, t('ui_keyRequired'), 'fail'); return; }
  if (!provider.model) { setStatus(note, t('ui_modelRequired'), 'fail'); return; }
  const before = provider.id ? await settings.getProvider(provider.id) : null;
  const saved = await settings.saveProvider(provider);
  await settings.setKey(saved.id, key);
  if (before) await releaseUnusedOrigin(before);
  editingId = null;
  form.hidden = true;
  await renderList();
  setStatus($('list-message'), granted ? t('ui_saved') : t('ui_permissionDenied'), granted ? 'ok' : 'fail');
}

// Gives back the host permission of a deleted or changed provider when no provider uses its origin any more.
async function releaseUnusedOrigin(provider) {
  const origin = originPattern(baseUrlFor(provider));
  const stillUsed = (await settings.listProviders()).some((other) => originPattern(baseUrlFor(other)) === origin);
  if (!stillUsed) await chrome.permissions.remove({ origins: [origin] }).catch(() => {});
}

async function removeProvider(provider) {
  if (!confirm(t('ui_confirmDelete', [provider.name]))) return;
  await settings.deleteProvider(provider.id);
  await releaseUnusedOrigin(provider);
  if (editingId === provider.id) { editingId = null; form.hidden = true; }
  await renderList();
}

fields.type.addEventListener('change', applyType);
fields.url.addEventListener('input', showAddressInfo);
$('add-provider').addEventListener('click', () => openForm());
$('f-test').addEventListener('click', testConnection);
$('f-cancel').addEventListener('click', () => { editingId = null; form.hidden = true; });
form.addEventListener('submit', save);
renderList();
