import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSections } from '../../extension/lib/ai/sections-run.js';
import { AiError } from '../../extension/lib/ai/errors.js';
import { MAX_PACKETS, PACKET_SECTIONS } from '../../extension/lib/ai/sections-prompt.js';

const allOk = { standalone: 'ok', clear: 'ok', facts: 'ok', answerFirst: 'ok', heading: 'ok' };
const pageWith = (count) => ({
  title: 'T', lang: 'de',
  sections: Array.from({ length: count }, (_, index) => ({ id: `g${index}`, level: 2, heading: `H ${index}`, text: 'Text' })),
});

// steps: one entry per request; an error code fails it, anything else answers "all ok".
async function run(page, steps = [], indices = undefined) {
  const results = new Map();
  const progress = [];
  let calls = 0;
  const client = {
    async completeJson(provider, key, { user }) {
      const step = steps[calls];
      calls += 1;
      if (step) throw new AiError(step);
      const { sections } = JSON.parse(user.slice(user.indexOf('{')));
      return { sections: sections.map(({ index }) => ({ index, checks: allOk, problems: [] })) };
    },
  };
  const outcome = await runSections({
    client, provider: {}, key: '', page, indices: indices ?? page.sections.map((_, index) => index),
    onProgress: (number, total) => progress.push(`${number}/${total}`),
    onResults: (part) => part.forEach((result, index) => results.set(index, result)),
  });
  return { outcome, results, progress, calls };
}

test('all packets run one after another', async () => {
  const { outcome, results, progress } = await run(pageWith(PACKET_SECTIONS + 1));
  assert.deepEqual(outcome, { cancelled: false, error: null });
  assert.deepEqual(progress, ['1/2', '2/2']);
  assert.equal(results.size, PACKET_SECTIONS + 1);
});

test('a timeout or an unreadable answer only affects its packet', async () => {
  const { outcome, results, calls } = await run(pageWith(PACKET_SECTIONS + 1), ['badResponse']);
  assert.equal(outcome.error.code, 'badResponse');
  assert.equal(calls, 2);
  assert.equal(results.get(0).checks.clear, 'unchecked');
  assert.equal(results.get(PACKET_SECTIONS).checks.clear, 'ok');
});

test('other errors stop the run and keep the earlier results', async () => {
  const { outcome, results, calls } = await run(pageWith(PACKET_SECTIONS * 3), [null, 'limit']);
  assert.equal(outcome.error.code, 'limit');
  assert.equal(calls, 2);
  assert.equal(results.size, PACKET_SECTIONS);
});

test('cancelling stops without an error', async () => {
  const { outcome, results } = await run(pageWith(PACKET_SECTIONS * 2), [null, 'cancelled']);
  assert.deepEqual(outcome, { cancelled: true, error: null });
  assert.equal(results.size, PACKET_SECTIONS);
});

test('one click sends a limited number of packets', async () => {
  const { calls, results } = await run(pageWith(PACKET_SECTIONS * (MAX_PACKETS + 1)));
  assert.equal(calls, MAX_PACKETS);
  assert.equal(results.size, PACKET_SECTIONS * MAX_PACKETS);
});

test('only the requested sections are sent', async () => {
  const { results } = await run(pageWith(5), [], [1, 4]);
  assert.deepEqual([...results.keys()], [1, 4]);
});
