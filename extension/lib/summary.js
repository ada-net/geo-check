// Summary line at the top of the side panel, e.g. "3 problems · 5 hints · 2 checks OK".
// Problems and hints count the findings with that level; "OK" counts the checks whose status is ok.
// Checks that could not run (unavailable, error) are not counted. Zero counts are left out.
const KEYS = {
  problem: ['ui_sumProblemsOne', 'ui_sumProblems'],
  hint: ['ui_sumHintsOne', 'ui_sumHints'],
  ok: ['ui_sumOkOne', 'ui_sumOk'],
};

export function countSummary(results) {
  const counts = { problem: 0, hint: 0, ok: 0 };
  for (const result of results) {
    if (result.status === 'ok') counts.ok += 1;
    for (const item of result.findings ?? []) {
      if (item.level === 'problem' || item.level === 'hint') counts[item.level] += 1;
    }
  }
  return counts;
}

// [{ level, key, params }] for t(key, params); singular and plural have their own keys.
export function summaryParts(results) {
  const counts = countSummary(results);
  return ['problem', 'hint', 'ok']
    .filter((level) => counts[level] > 0)
    .map((level) => {
      const [one, many] = KEYS[level];
      return counts[level] === 1
        ? { level, key: one, params: [] }
        : { level, key: many, params: [String(counts[level])] };
    });
}
