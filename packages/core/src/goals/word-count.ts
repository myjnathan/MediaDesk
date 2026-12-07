// Deterministic CJK-aware word counter. Each CJK character counts as one word,
// each run of Latin letters or digits counts as one word, and whitespace,
// punctuation, and emoji contribute zero. Pure: no clock, randomness, or I/O.

function isCjk(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x11ff) || // Hangul Jamo
    (codePoint >= 0x3040 && codePoint <= 0x30ff) || // Hiragana + Katakana
    (codePoint >= 0x3100 && codePoint <= 0x312f) || // Bopomofo
    (codePoint >= 0x3130 && codePoint <= 0x318f) || // Hangul Compatibility Jamo
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) || // CJK Extension A
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) || // CJK Unified Ideographs
    (codePoint >= 0xac00 && codePoint <= 0xd7af) || // Hangul Syllables
    (codePoint >= 0xf900 && codePoint <= 0xfaff) || // CJK Compatibility Ideographs
    (codePoint >= 0x20000 && codePoint <= 0x2fa1f) // CJK Extensions B-F + compatibility supplement
  );
}

const WORD_CHAR = /[\p{L}\p{N}]/u;
const JOINER = /['’-]/u;

/**
 * Count words in `text` using the documented rule: each CJK character is one
 * word, each contiguous Latin/digit run is one word (internal apostrophes and
 * hyphens bind a run together), and whitespace, punctuation, and emoji are zero.
 */
export function countWords(text: string): number {
  if (typeof text !== "string" || text.length === 0) return 0;
  // Array.from splits by code point, so surrogate-pair emoji stay one element.
  const chars = Array.from(text);
  let words = 0;
  let index = 0;
  while (index < chars.length) {
    const char = chars[index]!;
    const codePoint = char.codePointAt(0)!;
    if (isCjk(codePoint)) {
      words += 1;
      index += 1;
      continue;
    }
    if (WORD_CHAR.test(char)) {
      index += 1;
      while (index < chars.length) {
        const next = chars[index]!;
        const nextCodePoint = next.codePointAt(0)!;
        if (isCjk(nextCodePoint)) break;
        if (WORD_CHAR.test(next)) {
          index += 1;
          continue;
        }
        const following = chars[index + 1];
        if (
          JOINER.test(next) &&
          following !== undefined &&
          WORD_CHAR.test(following) &&
          !isCjk(following.codePointAt(0)!)
        ) {
          index += 2;
          continue;
        }
        break;
      }
      words += 1;
      continue;
    }
    index += 1; // whitespace, punctuation, emoji, and symbols contribute zero
  }
  return words;
}
