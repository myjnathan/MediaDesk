// Dependency-free, tolerant HTML tokenizer for the local article importer. It is
// deliberately small: it needs start/end tags, attributes and decoded text, and
// it drops script/style/noscript content wholesale so no page script can leak
// into the converted markdown.

export type HtmlToken =
  | { type: "text"; value: string }
  | { type: "start"; name: string; attrs: Record<string, string>; selfClosing: boolean }
  | { type: "end"; name: string };

const RAW_SKIP_TAGS = new Set(["script", "style", "noscript", "template"]);

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  middot: "·",
  bull: "•",
  times: "×",
  divide: "÷",
  laquo: "«",
  raquo: "»",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
};

function decodeEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(/&(#[xX]?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/g, (match, body: string) => {
    if (body.startsWith("#")) {
      const hex = body[1] === "x" || body[1] === "X";
      const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named ?? match;
  });
}

interface ParsedTag {
  name: string;
  attrs: Record<string, string>;
  end: number;
  closing: boolean;
  selfClosing: boolean;
}

function isTagNameChar(ch: string): boolean {
  return /[A-Za-z0-9:_-]/.test(ch);
}

function parseTag(html: string, start: number): ParsedTag | null {
  let i = start + 1;
  let closing = false;
  if (html[i] === "/") {
    closing = true;
    i += 1;
  }
  const nameStart = i;
  if (i >= html.length || !/[A-Za-z]/.test(html[i]!)) return null;
  while (i < html.length && isTagNameChar(html[i]!)) i += 1;
  const name = html.slice(nameStart, i).toLowerCase();
  const attrs: Record<string, string> = {};
  let selfClosing = false;
  while (i < html.length) {
    const ch = html[i]!;
    if (ch === ">") {
      i += 1;
      break;
    }
    if (ch === "/" && html[i + 1] === ">") {
      selfClosing = true;
      i += 2;
      break;
    }
    if (/\s/.test(ch) || ch === "/") {
      i += 1;
      continue;
    }
    const attrStart = i;
    while (i < html.length && !/[\s=>/]/.test(html[i]!)) i += 1;
    const attrName = html.slice(attrStart, i).toLowerCase();
    while (i < html.length && /\s/.test(html[i]!)) i += 1;
    let value = "";
    if (html[i] === "=") {
      i += 1;
      while (i < html.length && /\s/.test(html[i]!)) i += 1;
      const quote = html[i];
      if (quote === '"' || quote === "'") {
        i += 1;
        const valueStart = i;
        while (i < html.length && html[i] !== quote) i += 1;
        value = html.slice(valueStart, i);
        if (i < html.length) i += 1;
      } else {
        const valueStart = i;
        while (i < html.length && !/[\s>]/.test(html[i]!)) i += 1;
        value = html.slice(valueStart, i);
      }
    }
    if (attrName.length > 0 && !(attrName in attrs)) attrs[attrName] = decodeEntities(value);
  }
  return { name, attrs, end: i, closing, selfClosing };
}

function findRawClose(lower: string, from: number, name: string): number {
  return lower.indexOf(`</${name}`, from);
}

export function tokenizeHtml(html: string): HtmlToken[] {
  const tokens: HtmlToken[] = [];
  const lower = html.toLowerCase();
  let textStart = 0;
  let index = 0;
  const flushText = (end: number): void => {
    if (end <= textStart) return;
    const raw = html.slice(textStart, end);
    if (raw.length > 0) tokens.push({ type: "text", value: decodeEntities(raw) });
  };
  while (index < html.length) {
    const lt = html.indexOf("<", index);
    if (lt === -1) break;
    if (html.startsWith("<!--", lt)) {
      flushText(lt);
      const close = html.indexOf("-->", lt + 4);
      index = close === -1 ? html.length : close + 3;
      textStart = index;
      continue;
    }
    if (html[lt + 1] === "!" || html[lt + 1] === "?") {
      flushText(lt);
      const close = html.indexOf(">", lt + 2);
      index = close === -1 ? html.length : close + 1;
      textStart = index;
      continue;
    }
    const parsed = parseTag(html, lt);
    if (!parsed) {
      index = lt + 1;
      continue;
    }
    flushText(lt);
    index = parsed.end;
    textStart = index;
    if (parsed.closing) {
      tokens.push({ type: "end", name: parsed.name });
      continue;
    }
    if (RAW_SKIP_TAGS.has(parsed.name) && !parsed.selfClosing) {
      const close = findRawClose(lower, index, parsed.name);
      if (close === -1) {
        index = html.length;
      } else {
        const gt = html.indexOf(">", close);
        index = gt === -1 ? html.length : gt + 1;
      }
      textStart = index;
      continue;
    }
    tokens.push({
      type: "start",
      name: parsed.name,
      attrs: parsed.attrs,
      selfClosing: parsed.selfClosing || VOID_TAGS.has(parsed.name),
    });
  }
  flushText(html.length);
  return tokens;
}
