// Term matching for Wiki references and recall. Keeps recall quiet: empty
// queries match everything and CJK runs are compared as bigrams.

export function matchesQuery(text: string, query: string): boolean {
  if (query.length === 0) return true;
  const hay = text.toLowerCase();
  const lower = query.toLowerCase();
  if (hay.includes(lower)) return true;
  for (const term of lower.split(/\s+/)) if (term.length >= 2 && hay.includes(term)) return true;
  for (const match of lower.matchAll(/[a-z0-9]{2,}/g)) if (hay.includes(match[0])) return true;
  for (const match of lower.matchAll(/[㐀-鿿]+/g)) {
    const run = match[0]!;
    for (let i = 0; i + 1 < run.length; i += 1) if (hay.includes(run.slice(i, i + 2))) return true;
  }
  return false;
}
