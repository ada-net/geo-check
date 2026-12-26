export const LEVELS = ['ok', 'hint', 'problem'];

export function finding(level, code, params = [], extra = {}) {
  if (!LEVELS.includes(level)) throw new Error(`Unknown level: ${level}`);
  return { ...extra, level, code, params: params.map(String) };
}

export function worstLevel(findings) {
  let worst = 'ok';
  for (const item of findings) {
    if (LEVELS.indexOf(item.level) > LEVELS.indexOf(worst)) worst = item.level;
  }
  return worst;
}
