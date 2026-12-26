import { buildPackets, buildPacketRequest, MAX_PACKETS } from './sections-prompt.js';
import { parseSectionsResult, uncheckedResults } from './sections-result.js';

// These errors only affect one packet; all others (key, limit, server …) would hit every packet.
const PACKET_ERRORS = new Set(['timeout', 'badResponse']);

export const packetsFor = (page, indices) => buildPackets(page.sections, indices).slice(0, MAX_PACKETS);

// Sends the packets one after another. onResults gets a Map (section number -> result) per packet.
// Returns { cancelled, error }: the error that stopped the run, or the last one that hit a packet.
export async function runSections({ client, provider, key, page, indices, signal, onProgress = () => {}, onResults = () => {} }) {
  const packets = packetsFor(page, indices);
  let error = null;
  for (const [position, packet] of packets.entries()) {
    onProgress(position + 1, packets.length);
    let results;
    try {
      const answer = await client.completeJson(provider, key, { ...buildPacketRequest(page, packet), signal });
      results = parseSectionsResult(answer, page, packet);
    } catch (failure) {
      if (failure?.code === 'cancelled') return { cancelled: true, error: null };
      if (!PACKET_ERRORS.has(failure?.code)) return { cancelled: false, error: failure };
      error = failure;
      results = uncheckedResults(page, packet);
    }
    if (signal?.aborted) return { cancelled: true, error: null };
    onResults(results);
  }
  return { cancelled: false, error };
}
