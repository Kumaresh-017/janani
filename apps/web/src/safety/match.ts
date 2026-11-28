export function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function containsPhrase(text: string, phrases: readonly string[]): boolean {
  const n = normalise(text);
  return phrases.some((p) => {
    const np = normalise(p);
    const re = new RegExp(`(?:^|\\s)${np.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s|$)`, 'u');
    return re.test(n);
  });
}
