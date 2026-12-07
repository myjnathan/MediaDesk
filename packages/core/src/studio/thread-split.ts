// X thread composer. A deterministic on-device splitter that turns a long-form
// markdown draft (or a saved X variant) into an ordered chain of X posts.
//
// The source is partitioned into atomic tokens — fenced code blocks, inline
// code spans, URLs, wide/CJK glyphs, whitespace runs and words — so a post
// boundary can never fall inside a protected span or mid-word. X weights wide
// glyphs as 2 and treats every link as 23 characters, so the counted length
// matches what the platform actually renders. Nothing here reads the clock,
// the network or the DOM: identical input always yields byte-identical output
// and the splitter never mutates a draft, a schedule or the clipboard.
export const X_THREAD_DEFAULT_LIMIT = 280;
export const X_THREAD_LONG_FORM_LIMIT = 25_000;
export const THREAD_LIMIT_BOUNDS = { min: 1, max: X_THREAD_LONG_FORM_LIMIT } as const;

export type ThreadSplitErrorCode = "SINGLE_TOKEN_TOO_LONG";

export interface ThreadSplitOptions {
  limit?: number;
  numbering?: boolean;
}

export interface ThreadPost {
  index: number;
  position: number;
  numbering: string;
  body: string;
  text: string;
  xWeightedLength: number;
  remaining: number;
  overflow: boolean;
}

export interface ThreadPlan {
  limit: number;
  numbering: boolean;
  postCount: number;
  totalWeighted: number;
  posts: ThreadPost[];
}

export interface ThreadSplitFailure {
  ok: false;
  code: ThreadSplitErrorCode;
  message: string;
  offset: number;
}

export type ThreadSplitResult = { ok: true; plan: ThreadPlan } | ThreadSplitFailure;

const URL_PATTERN = /https?:\/\/[^\s)\]>"'<>，。；、]+/gu;
const WIDE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}　-〿＀-￯]/u;

function isWide(char: string): boolean {
  return WIDE.test(char);
}

function plainWeight(text: string): number {
  let total = 0;
  for (const char of text) total += isWide(char) ? 2 : 1;
  return total;
}

// X counts every link as 23 characters regardless of its real length; wide
// (CJK/emoji) glyphs count as two. Everything else is one column.
export function xWeightedLength(text: string): number {
  let total = 0;
  let last = 0;
  URL_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = URL_PATTERN.exec(text)) !== null) {
    total += plainWeight(text.slice(last, match.index)) + 23;
    last = match.index + match[0].length;
  }
  total += plainWeight(text.slice(last));
  return total;
}

type TokenKind = "fence" | "inline" | "url" | "cjk" | "word" | "space" | "newline";

interface Token {
  text: string;
  kind: TokenKind;
}

function isWhitespace(token: Token): boolean {
  return token.kind === "space" || token.kind === "newline";
}

// Split into contiguous atomic tokens. Concatenating every token reproduces the
// source exactly, and no token may be split across a post boundary.
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const n = source.length;
  let i = 0;
  while (i < n) {
    const atLineStart = i === 0 || source[i - 1] === "\n";
    if (atLineStart) {
      const fence = /^(`{3,}|~{3,})/.exec(source.slice(i));
      if (fence) {
        const run = fence[1]!;
        const ch = run[0]!;
        const afterOpen = i + run.length;
        const closeRe = new RegExp(`(^|\\n)[ \\t]*${ch}{${run.length},}[^\\n]*`, "m");
        const close = closeRe.exec(source.slice(afterOpen));
        if (close) {
          const end = afterOpen + close.index + close[0].length;
          tokens.push({ text: source.slice(i, end), kind: "fence" });
          i = end;
        } else {
          tokens.push({ text: source.slice(i), kind: "fence" });
          i = n;
        }
        continue;
      }
    }
    if (source[i] === "`") {
      const close = source.indexOf("`", i + 1);
      const newline = source.indexOf("\n", i + 1);
      if (close !== -1 && (newline === -1 || close < newline)) {
        tokens.push({ text: source.slice(i, close + 1), kind: "inline" });
        i = close + 1;
        continue;
      }
    }
    if (source.startsWith("http://", i) || source.startsWith("https://", i)) {
      const url = /^https?:\/\/[^\s)\]>"'<>，。；、]+/u.exec(source.slice(i));
      if (url) {
        tokens.push({ text: url[0], kind: "url" });
        i += url[0].length;
        continue;
      }
    }
    const cp = source.codePointAt(i)!;
    const char = String.fromCodePoint(cp);
    if (char === "\n") {
      let j = i + 1;
      while (j < n && source[j] === "\n") j += 1;
      tokens.push({ text: source.slice(i, j), kind: "newline" });
      i = j;
      continue;
    }
    if (char === " " || char === "\t") {
      let j = i + 1;
      while (j < n && (source[j] === " " || source[j] === "\t")) j += 1;
      tokens.push({ text: source.slice(i, j), kind: "space" });
      i = j;
      continue;
    }
    if (isWide(char)) {
      tokens.push({ text: char, kind: "cjk" });
      i += char.length;
      continue;
    }
    let j = i + char.length;
    while (j < n) {
      const nextCp = source.codePointAt(j)!;
      const next = String.fromCodePoint(nextCp);
      if (next === "\n" || next === " " || next === "\t" || next === "`" || isWide(next)) break;
      if (source.startsWith("http://", j) || source.startsWith("https://", j)) break;
      j += next.length;
    }
    tokens.push({ text: source.slice(i, j), kind: "word" });
    i = j;
  }
  return tokens;
}

function charOffset(tokens: readonly Token[], index: number): number {
  let offset = 0;
  for (let k = 0; k < index && k < tokens.length; k += 1) offset += tokens[k]!.text.length;
  return offset;
}

function failure(offset: number, message: string): ThreadSplitFailure {
  return { ok: false, code: "SINGLE_TOKEN_TOO_LONG", message, offset };
}

// Rank a boundary that falls just before tokens[cut]: paragraph (3), sentence
// (2), clause (1) or a plain word boundary (0). Every token boundary is at
// least a word boundary, so a candidate is never rejected; the splitter simply
// prefers the highest level available inside the fitting window.
function boundaryLevel(tokens: readonly Token[], cut: number): number {
  const previous = tokens[cut - 1];
  if (!previous) return 0;
  // A paragraph break is a newline run of at least two newlines.
  if (previous.kind === "newline" && previous.text.length >= 2) return 3;
  let k = cut - 1;
  while (k >= 0 && isWhitespace(tokens[k]!)) k -= 1;
  if (k >= 0) {
    const text = tokens[k]!.text;
    if (/[.!?。！？…]["'”』」）)\]]*$/u.test(text)) return 2;
    if (/[,;:、，；：—–]["'”』」）)\]]*$/u.test(text)) return 1;
  }
  return 0;
}

// Accumulate tokens up to the budget, then break at the highest-level boundary
// (paragraph > sentence > clause > word) that still fits, taking the latest one
// at that level. Because every cut is a token boundary, no protected span or
// word is ever split. Leading whitespace is folded into the previous post.
function packBodies(source: string, budget: number): ThreadSplitFailure | { ok: true; bodies: string[] } {
  const tokens = tokenize(source);
  const bodies: string[] = [];
  let start = 0;
  while (start < tokens.length) {
    if (isWhitespace(tokens[start]!) && bodies.length > 0) {
      const previous = bodies[bodies.length - 1]!;
      const whitespace = tokens[start]!.text;
      // Fold trailing whitespace into the previous post only when it still fits;
      // otherwise the post would exceed the budget, which the contract forbids.
      if (xWeightedLength(previous) + xWeightedLength(whitespace) <= budget) {
        bodies[bodies.length - 1] = previous + whitespace;
        start += 1;
        continue;
      }
    }
    let weight = 0;
    let i = start;
    while (i < tokens.length) {
      const tokenWeight = xWeightedLength(tokens[i]!.text);
      if (weight + tokenWeight > budget) break;
      weight += tokenWeight;
      i += 1;
    }
    if (i === start) {
      const token = tokens[start]!;
      return failure(
        charOffset(tokens, start),
        `single ${token.kind} of ${xWeightedLength(token.text)} exceeds the ${budget}-character budget`,
      );
    }
    // The whole remainder fits, so this is the final post; a deliberate inner
    // break would only add a post the limit does not require.
    if (i === tokens.length) {
      bodies.push(tokens.slice(start, i).map((token) => token.text).join(""));
      break;
    }
    let cut = start + 1;
    let best = -1;
    for (let k = start + 1; k <= i; k += 1) {
      const level = boundaryLevel(tokens, k);
      if (level > best || (level === best && k > cut)) {
        best = level;
        cut = k;
      }
    }
    bodies.push(tokens.slice(start, cut).map((token) => token.text).join(""));
    start = cut;
  }
  return { ok: true, bodies };
}

// Build the ordered plan from an explicit list of post bodies. Used by both the
// splitter and the composer UI (edit / merge / split / reorder) so numbering,
// weighted counts and remaining budget stay consistent.
export function composeThreadPlan(bodies: readonly string[], options: Required<ThreadSplitOptions>): ThreadPlan {
  const total = bodies.length;
  const posts: ThreadPost[] = bodies.map((body, index) => {
    const numbering = options.numbering ? `${index + 1}/${total}\n` : "";
    const text = `${numbering}${body}`;
    const weighted = xWeightedLength(text);
    return {
      index,
      position: index + 1,
      numbering,
      body,
      text,
      xWeightedLength: weighted,
      remaining: options.limit - weighted,
      overflow: weighted > options.limit,
    };
  });
  return {
    limit: options.limit,
    numbering: options.numbering,
    postCount: posts.length,
    totalWeighted: posts.reduce((sum, post) => sum + post.xWeightedLength, 0),
    posts,
  };
}

function normalizeOptions(options: ThreadSplitOptions): Required<ThreadSplitOptions> {
  const limit = options.limit ?? X_THREAD_DEFAULT_LIMIT;
  return { limit, numbering: options.numbering === true };
}

export function splitThreadPosts(source: string, options: ThreadSplitOptions = {}): ThreadSplitResult {
  const resolved = normalizeOptions(options);
  const { limit, numbering } = resolved;
  if (source.trim().length === 0) return { ok: true, plan: composeThreadPlan([], resolved) };

  // Numbering length depends on the post count, which depends on the budget.
  // Reserve the widest prefix ("total/total\n") and re-pack until the count is
  // stable; the reserve only ever grows by a digit, so this converges at once.
  let total = 1;
  let bodies: string[] = [];
  for (let iteration = 0; iteration < 24; iteration += 1) {
    const reserve = numbering ? xWeightedLength(`${total}/${total}\n`) : 0;
    const budget = limit - reserve;
    if (budget < 1) return failure(0, `limit ${limit} is too small for numbered posts`);
    const packed = packBodies(source, budget);
    if (!packed.ok) return packed;
    bodies = packed.bodies;
    if (bodies.length === total) break;
    total = bodies.length;
  }
  return { ok: true, plan: composeThreadPlan(bodies, resolved) };
}

// The clipboard value for "copy whole thread": every post's text joined by a
// blank line.
export function joinThreadPosts(plan: Pick<ThreadPlan, "posts">): string {
  return plan.posts.map((post) => post.text).join("\n\n");
}
