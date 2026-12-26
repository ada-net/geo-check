import { finding } from './finding.js';
import { checkHeadings } from './headings.js';
import { checkJavascript } from './javascript.js';
import { checkCrawlerAccess } from './crawler-access.js';
import { checkStructuredData } from './structured-data.js';
import { checkTrustSignals } from './trust-signals.js';

export const CHECKS = [
  { id: 'headings', run: checkHeadings },
  { id: 'javascript', run: checkJavascript },
  { id: 'crawler', run: checkCrawlerAccess },
  { id: 'structured', run: checkStructuredData },
  { id: 'trust', run: checkTrustSignals },
];

export function runChecks(data, checks = CHECKS) {
  return checks.map(({ id, run }) => {
    try {
      const result = run(data);
      if (!Array.isArray(result?.findings)) throw new Error(`Check ${id} returned no findings`);
      return { id, ...result };
    } catch (error) {
      const message = String(error?.message ?? error);
      return { id, status: 'error', findings: [finding('problem', 'check_error', [message])], data: null };
    }
  });
}
