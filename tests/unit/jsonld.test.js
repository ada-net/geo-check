import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJsonLdBlocks, typesOf, nameOf, providerNames } from '../../extension/lib/jsonld.js';

test('parses single objects, arrays and @graph', () => {
  const { items, errors } = parseJsonLdBlocks([
    { id: 'a', text: '{"@type":"Article","headline":"X"}' },
    { id: 'b', text: '[{"@type":"Person"},{"@type":["Organization","LocalBusiness"]}]' },
    { id: 'c', text: '{"@context":"https://schema.org","@graph":[{"@type":"WebPage"}]}' },
  ]);
  assert.deepEqual(errors, []);
  assert.deepEqual(items.map((item) => item.types), [['Article'], ['Person'], ['Organization', 'LocalBusiness'], ['WebPage']]);
  assert.deepEqual(items.map((item) => item.blockId), ['a', 'b', 'b', 'c']);
});

test('collects parse errors per block', () => {
  const { items, errors } = parseJsonLdBlocks([{ id: 'x', text: '{ kaputt' }]);
  assert.equal(items.length, 0);
  assert.equal(errors[0].blockId, 'x');
  assert.ok(errors[0].message.length > 0);
});

test('nameOf handles strings, objects and arrays', () => {
  assert.equal(nameOf('Erika'), 'Erika');
  assert.equal(nameOf({ '@type': 'Person', name: 'Erika' }), 'Erika');
  assert.equal(nameOf([{ name: 'A' }, 'B']), 'A, B');
  assert.equal(nameOf(undefined), '');
});

test('typesOf returns an empty list without @type', () => {
  assert.deepEqual(typesOf({}), []);
});

test('@graph as a single object is flattened too', () => {
  const { items } = parseJsonLdBlocks([
    { id: 'g', text: '{"@context":"https://schema.org","@graph":{"@type":"Article","headline":"X"}}' },
  ]);
  assert.deepEqual(items.map((item) => item.types), [['Article']]);
});

test('nameOf handles @value objects', () => {
  assert.equal(nameOf({ '@value': 'Erika' }), 'Erika');
  assert.equal(nameOf({ '@type': 'Person', name: { '@value': 'Erika' } }), 'Erika');
  assert.equal(nameOf({ name: [{ '@value': 'A' }, 'B'] }), 'A, B');
  assert.equal(nameOf({ '@id': 'https://example.com/#erika' }), 'https://example.com/#erika');
});

test('typesOf strips schema.org prefixes', () => {
  assert.deepEqual(typesOf({ '@type': 'https://schema.org/Article' }), ['Article']);
  assert.deepEqual(typesOf({ '@type': ['http://schema.org/Person', 'schema:Organization'] }), ['Person', 'Organization']);
});

test('providerNames finds the people and companies behind the page, each name once', () => {
  const blocks = (value) => [{ id: null, text: JSON.stringify(value) }];
  assert.deepEqual(providerNames(blocks({ '@graph': [
    { '@type': 'Person', name: 'Erika Beispiel', hasCredential: { '@type': 'Organization', name: 'Prüfstelle' } },
    { '@type': 'ProfessionalService', name: ' Erika  Beispiel ' },
    { '@type': 'Dentist', name: 'Praxis Muster', telephone: '000' },
    { '@type': 'WebSite', name: 'beispiel.example' },
    { '@type': 'Service', name: 'Wartung' },
    { '@type': 'Organization', url: 'https://example.com' },
  ] })), ['Erika Beispiel', 'Praxis Muster']);
  assert.deepEqual(providerNames([{ id: null, text: '{kaputt' }]), []);
  assert.deepEqual(providerNames(undefined), []);
});
