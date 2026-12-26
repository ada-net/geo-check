const withoutFragment = (url) => String(url).split('#')[0];

// True if the address differs in more than the #fragment (a hash-only change is not a new page).
export function changedBeyondFragment(checkedUrl, newUrl) {
  return withoutFragment(checkedUrl) !== withoutFragment(newUrl);
}
