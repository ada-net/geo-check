export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function excerpt(value, max = 200) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  const chars = [...text]; // code points, so surrogate pairs stay intact
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
}
