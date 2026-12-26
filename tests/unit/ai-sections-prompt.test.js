import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPackets, buildPacketRequest, packetMaterial, isTruncated, PACKET_SECTIONS, PACKET_CHARS, SECTION_CHARS, OUTLINE_CHARS, NEXT_CHARS } from '../../extension/lib/ai/sections-prompt.js';
import { SECTION_CHECKS } from '../../extension/lib/ai/section-checks.js';

const section = (text = 'Text', level = 2, heading = 'Titel') => ({ id: 'g1', level, heading, text });
const payloadOf = (request) => JSON.parse(request.user.slice(request.user.indexOf('{')));

test('packets keep the page order and hold a limited number of sections', () => {
  const packets = buildPackets(Array.from({ length: PACKET_SECTIONS + 2 }, () => section()));
  assert.deepEqual(packets, [[0, 1, 2, 3, 4, 5], [6, 7]]);
});

test('packets hold a limited amount of text; a long section gets its own packet', () => {
  const half = 'a'.repeat(PACKET_CHARS / 2);
  assert.deepEqual(buildPackets([section(half), section(half), section('b')]), [[0, 1], [2]]);
  assert.deepEqual(buildPackets([section('a'), section('b'.repeat(PACKET_CHARS + 1)), section('c')]), [[0], [1], [2]]);
  assert.deepEqual(buildPackets([]), []);
});

test('packets can be built for some sections only', () => {
  assert.deepEqual(buildPackets([section(), section(), section()], [0, 2]), [[0, 2]]);
});

test('the request holds title, language, outline and the sections of the packet, never an address', () => {
  const page = {
    title: 'Seite', lang: 'de', url: 'https://staging.example.com/geheim',
    sections: [section('Einleitung', null, ''), section('', 1, 'Eins'), section('Zwei-Text', 2, 'Zwei')],
  };
  const request = buildPacketRequest(page, [0, 1]);
  const payload = payloadOf(request);
  assert.equal(payload.title, 'Seite');
  assert.equal(payload.language, 'de');
  assert.deepEqual(payload.outline, ['H1 Eins', 'H2 Zwei']);
  assert.deepEqual(payload.sections, [
    { index: 0, level: null, heading: null, text: 'Einleitung', subsections: [], next: 'H1 Eins', maxLevel: null, start: true },
    { index: 1, level: 1, heading: 'Eins', text: '', subsections: ['Zwei'], next: 'H2 Zwei: Zwei-Text', maxLevel: null, start: true },
  ]);
  assert.ok(!request.user.includes('staging.example.com'));
  assert.deepEqual(request.schema.properties.sections.items.properties.checks.required, SECTION_CHECKS);
  for (const check of SECTION_CHECKS) assert.ok(request.system.includes(check), check);
});

test('a section knows its direct subsections and the start of the next section, also across packets', () => {
  const page = { title: '', lang: 'de', sections: [
    section('Drei Dinge.', 2, 'Sicher'), section('a', 3, 'Daten'), section('b', 4, 'Detail'), section('c', 3, 'Modelle'),
    section('x'.repeat(NEXT_CHARS * 2), 2, 'Ablauf'), section('Ende', 2, 'Schluss'),
  ] };
  const [first, , , , fifth, last] = payloadOf(buildPacketRequest(page, [0, 1, 2, 3, 4, 5])).sections;
  assert.deepEqual(first.subsections, ['Daten', 'Modelle']);
  assert.deepEqual(fifth.subsections, []);
  assert.equal(last.next, null);
  const [alone] = payloadOf(buildPacketRequest(page, [3])).sections;
  assert.equal(alone.next, `H2 Ablauf: ${'x'.repeat(NEXT_CHARS)}`);
});

test('the start of the page is the first section, with the first heading if text stands before it', () => {
  const starts = (sections) => payloadOf(buildPacketRequest({ title: '', lang: 'de', sections }, sections.map((_, index) => index))).sections.map(({ start }) => start);
  assert.deepEqual(starts([section(), section()]), [true, false]);
  assert.deepEqual(starts([section('a', null, ''), section(), section()]), [true, true, false]);
});

test('every packet gets the names of the provider, so a suggestion needs no gap for them', () => {
  const page = { title: '', lang: 'de', names: ['Studio 54'], sections: [section(), section()] };
  assert.deepEqual(payloadOf(buildPacketRequest(page, [1])).names, ['Studio 54']);
  assert.match(packetMaterial(page, [1]), /Studio 54/);
  assert.deepEqual(payloadOf(buildPacketRequest({ title: '', lang: 'de', sections: [section()] }, [0])).names, []);
});

test('maxLevel is one below the previous heading, so a skipped level needs no guessing', () => {
  const page = { title: '', lang: 'de', sections: [section('a', 2), section('b', 4), section('c', 1)] };
  assert.deepEqual(payloadOf(buildPacketRequest(page, [0, 1, 2])).sections.map(({ maxLevel }) => maxLevel), [null, 3, 5]);
});

test('very long sections and outlines are shortened', () => {
  const page = { title: '', lang: '', sections: [section('x'.repeat(SECTION_CHARS + 50)), ...Array.from({ length: 200 }, () => section('', 2, 'y'.repeat(60)))] };
  const payload = payloadOf(buildPacketRequest(page, [0]));
  assert.equal(payload.sections[0].text.length, SECTION_CHARS);
  assert.equal(isTruncated(page.sections[0]), true);
  assert.equal(isTruncated(page.sections[1]), false);
  assert.ok(payload.outline.join('\n').length <= OUTLINE_CHARS);
  assert.equal(payload.language, 'unknown');
});

test('a page cannot blow up a request with a huge title, language, headings or number of subsections', () => {
  const huge = 'x'.repeat(200000);
  const sections = [section(huge, 2, huge), ...Array.from({ length: 500 }, () => section(huge, 3, huge))];
  const page = { title: huge, lang: huge, names: [], sections };
  const request = buildPacketRequest(page, [0, 1, 2, 3, 4, 5]);
  const payload = payloadOf(request);
  assert.equal(payload.title.length, 300);
  assert.equal(payload.sections[0].heading.length, 300);
  assert.equal(payload.language.length, 35);
  assert.ok(payload.sections[0].subsections.length > 0);
  for (const packet of buildPackets(sections).slice(0, 3)) assert.ok(buildPacketRequest(page, packet).user.length < 30000);
  assert.ok(packetMaterial(page, [0]).length < 30000);
});

test('packetMaterial is the text the AI has seen', () => {
  const page = { title: 'Seite 7', lang: 'de', sections: [section('kostet 149 Euro'), section('dauert 90 Minuten'), section('geheim')] };
  const material = packetMaterial(page, [0]);
  assert.match(material, /Seite 7/);
  assert.match(material, /149 Euro/);
  assert.match(material, /90 Minuten/); // the start of the next section is sent along
  assert.doesNotMatch(material, /geheim/);
});
