import { renderLesson, type Scene } from "./render-lesson.ts";

const CJK_RE = /[㐀-鿿]/;

function stripFence(raw: string): string {
  return raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
}

export function extractJson(raw: string): string {
  const cleaned = stripFence(raw);
  let valid = false;
  try {
    JSON.parse(cleaned);
    valid = true;
  } catch {
    valid = false;
  }
  if (valid) return cleaned;
  let started = false;
  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  const out: string[] = [];
  for (const char of cleaned) {
    const code = char.codePointAt(0) ?? 0;
    if (!started) {
      if (char === "{") {
        started = true;
        stack.push("}");
        out.push(char);
      }
      continue;
    }
    if (inString) {
      if (escaped) {
        escaped = false;
        out.push(char);
      } else if (char === "\\") {
        escaped = true;
        out.push(char);
      } else if (char === '"') {
        inString = false;
        out.push(char);
      } else if (code < 0x20) {
        out.push(code === 10 ? "\\n" : code === 13 ? "\\r" : code === 9 ? "\\t" : "\\u" + code.toString(16).padStart(4, "0"));
      } else {
        out.push(char);
      }
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") stack.push("}");
    else if (char === "[") stack.push("]");
    else if (char === "}" || char === "]") {
      if (stack.length === 0) return out.join("");
      stack.pop();
    }
    out.push(char);
    if (stack.length === 0) return out.join("");
  }
  if (inString) out.push('"');
  while (stack.length > 0) out.push(stack.pop()!);
  return out.join("");
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

export function parseXhsEdition(raw: string): { title: string; body: string; tags: string[]; pages: Scene[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    throw new Error("format: invalid JSON");
  }
  const root = asRecord(parsed);
  const xhs = asRecord(root?.xhs) ?? root;
  if (!xhs) throw new Error("format: missing xhs object");
  if (!Array.isArray(xhs.pages) || xhs.pages.length !== 4) throw new Error("format: xhs.pages must have 4 items");
  const pages: Scene[] = xhs.pages.map(value => {
    const page = asRecord(value);
    if (!page || typeof page.title !== "string" || typeof page.caption !== "string" || !Array.isArray(page.layers)) {
      throw new Error("format: invalid page");
    }
    return { title: page.title, caption: page.caption, layers: page.layers as (number | string)[][] };
  });
  renderLesson(pages);
  if (new Set(pages.map(page => page.caption.trim())).size !== 4) throw new Error("format: duplicate captions");
  const title = typeof xhs.title === "string" ? xhs.title.trim() : "";
  const body = typeof xhs.body === "string" ? xhs.body.trim() : "";
  const tags = Array.isArray(xhs.tags)
    ? xhs.tags.filter((tag): tag is string => typeof tag === "string" && tag.trim().length > 0).map(tag => tag.trim().replace(/^#/, ""))
    : [];
  if (!title || title.length > 40 || !body || Array.from(body.replace(/\s/g, "")).length > 180 || tags.length === 0 || tags.length > 8) {
    throw new Error("format: invalid xhs copy");
  }
  return { title, body, tags, pages };
}

export function parseXEdition(raw: string): { text: string; posts: string[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJson(raw));
  } catch {
    throw new Error("format: invalid JSON");
  }
  const root = asRecord(parsed);
  const x = asRecord(root?.x) ?? root;
  if (!x) throw new Error("format: missing x object");
  const text = typeof x.text === "string" ? x.text.trim() : "";
  if (!text || text.length > 4000 || CJK_RE.test(text) || !/[A-Za-z]/.test(text)) throw new Error("format: invalid x text");
  const posts = Array.isArray(x.posts)
    ? x.posts.filter((post): post is string => typeof post === "string" && post.trim().length > 0).map(post => post.trim().slice(0, 1000))
    : [];
  if (posts.some(post => CJK_RE.test(post))) throw new Error("format: x posts must be English");
  return { text, posts: posts.length ? posts : [text] };
}
