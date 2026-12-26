export function parseJsonLdBlocks(blocks) {
  const items = [];
  const errors = [];
  for (const block of blocks) {
    let parsed;
    try {
      parsed = JSON.parse(block.text);
    } catch (error) {
      errors.push({ blockId: block.id, message: error.message });
      continue;
    }
    for (const node of flatten(parsed)) {
      items.push({ blockId: block.id, types: typesOf(node), node });
    }
  }
  return { items, errors };
}

function flatten(value) {
  if (Array.isArray(value)) return value.flatMap(flatten);
  if (value && typeof value === 'object') {
    const graph = value['@graph'];
    if (graph && typeof graph === 'object') return flatten(graph);
    return [value];
  }
  return [];
}

export function typesOf(node) {
  const type = node['@type'];
  const list = Array.isArray(type) ? type : type ? [type] : [];
  return list.map((item) => String(item).replace(/^(https?:\/\/schema\.org\/|schema:)/i, ''));
}

export function nameOf(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(nameOf).filter(Boolean).join(', ');
  if (typeof value === 'object') return nameOf(value.name ?? value['@value'] ?? value['@id']);
  return String(value);
}

const PROVIDER_TYPE = /^(Person|Corporation|ProfessionalService|\w*Organization|\w*Business)$/;
const NAMES_MAX = 3;
const NAME_LENGTH = 100;

// People and companies behind the page. Special businesses (Dentist, Restaurant …) are recognised by their contact data.
export function providerNames(blocks) {
  const names = parseJsonLdBlocks(blocks ?? []).items
    .filter(({ types, node }) => types.some((type) => PROVIDER_TYPE.test(type)) || node.telephone || node.address)
    .map(({ node }) => (node.name ? nameOf(node.name).replace(/\s+/g, ' ').trim() : ''))
    .filter((name) => name && name.length <= NAME_LENGTH);
  return [...new Set(names)].slice(0, NAMES_MAX);
}
