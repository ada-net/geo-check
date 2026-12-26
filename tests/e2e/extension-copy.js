import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const EXTENSION = fileURLToPath(new URL('../../extension/', import.meta.url));

// Chrome's permission dialog cannot be automated. The tests therefore load a temporary copy of the
// extension with fixed host permissions for the local test servers; the real extension only has
// optional host permissions. Playwright's own Chromium with a temporary profile, never the user's Chrome.
export async function launchExtensionCopy({ hostPermissions }) {
  const work = await mkdtemp(join(tmpdir(), 'geo-ai-'));
  const extension = join(work, 'extension');
  await cp(EXTENSION, extension, { recursive: true });
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = hostPermissions;
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  const context = await chromium.launchPersistentContext(join(work, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent('serviceworker');
  return { context, work, extensionId: new URL(worker.url()).host };
}
