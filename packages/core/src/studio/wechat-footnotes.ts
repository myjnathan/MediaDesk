// 链接转脚注 (link footnotes). WeChat articles render external <a href> as dead
// text once pasted, so this domain converts every external http(s) link in the
// body into a superscript [n] reference and appends a numbered 引用链接 list,
// while mp.weixin.qq.com article links stay clickable. Code fences, inline code
// and image syntax are never touched, and labels/URLs are HTML-escaped so a
// hostile label cannot inject markup. Every colour resolves from the active
// StudioTheme TokenMap; nothing here reads the clock or the network.
import { escapeHtml } from "./markdown.ts";
import type { TokenMap } from "./tokens.ts";

export type InlineToken =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "image"; alt: string; src: string }
  | { type: "strong"; value: string }
  | { type: "em"; value: string }
  | { type: "link"; label: string; url: string }
  | { type: "bareUrl"; url: string };

export interface LinkFootnote {
  number: number;
  url: string;
  label: string;
}

export interface FootnoteState {
  byUrl: Map<string, number>;
  entries: LinkFootnote[];
}

const INLINE_PATTERN =
  /`[^`]*`|!\[[^\]]*\]\([^)\s]+\)|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[A-Za-z0-9\-._~:/?#@!$&+,;=%]+/g;

const INLINE = {
  strong: "font-weight:600;",
  em: "font-style:italic;",
  code: "padding:2px 6px;border-radius:4px;background:@code;color:@fg;font-size:14px;",
  link: "color:@accent;text-decoration:underline;",
  image: "max-width:100%;height:auto;display:block;margin:16px 0;",
  placeholder:
    "display:inline-block;padding:8px 12px;border:1px dashed @rule;border-radius:6px;background:@quote;color:@muted;font-size:13px;",
} as const;

const REF_STYLE = "color:@accent;font-size:12px;font-weight:600;vertical-align:super;line-height:0;";
const SECTION_STYLE = "margin:26px 0 0;padding-top:14px;border-top:1px solid @rule;";
const TITLE_STYLE = "color:@muted;font-size:13px;font-weight:600;letter-spacing:0.06em;margin:0 0 8px;";
const LIST_STYLE = "margin:0;padding:0;list-style:none;";
const ITEM_STYLE = "color:@fg;font-size:13px;line-height:1.6;margin:0 0 4px;";
const NUMBER_STYLE = "color:@accent;font-weight:600;margin-right:6px;";
const URL_STYLE = "color:@muted;font-size:12px;word-break:break-all;margin-left:6px;";

function style(tokens: TokenMap, declarations: string): string {
  const value = (name: string): string => escapeHtml(tokens[name] ?? "");
  return declarations
    .replace(/@fg/g, value("--studio-fg"))
    .replace(/@muted/g, value("--studio-muted"))
    .replace(/@accent/g, value("--studio-accent"))
    .replace(/@rule/g, value("--studio-rule"))
    .replace(/@quote/g, value("--studio-quote-bg"))
    .replace(/@code/g, value("--studio-code-bg"))
    .replace(/@title/g, value("--studio-title"));
}

/** True when the URL points at a WeChat article (mp.weixin.qq.com), which stays
 *  a clickable link instead of a footnote. Unparseable URLs are external. */
export function isWechatArticleUrl(url: string): boolean {
  try {
    return new URL(url).hostname === "mp.weixin.qq.com";
  } catch {
    return false;
  }
}

export function createFootnoteState(): FootnoteState {
  return { byUrl: new Map<string, number>(), entries: [] };
}

function registerFootnote(state: FootnoteState, url: string, label: string): number {
  const existing = state.byUrl.get(url);
  if (existing !== undefined) return existing;
  const number = state.entries.length + 1;
  state.byUrl.set(url, number);
  state.entries.push({ number, url, label });
  return number;
}

function classify(raw: string): InlineToken {
  if (raw.length >= 2 && raw.startsWith("`") && raw.endsWith("`")) {
    return { type: "code", value: raw.slice(1, -1) };
  }
  const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(raw);
  if (image) return { type: "image", alt: image[1] ?? "", src: image[2] ?? "" };
  const strong = /^\*\*([^*\n]+)\*\*$/.exec(raw);
  if (strong) return { type: "strong", value: strong[1] ?? "" };
  const em = /^\*([^*\n]+)\*$/.exec(raw);
  if (em) return { type: "em", value: em[1] ?? "" };
  const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(raw);
  if (link) return { type: "link", label: link[1] ?? "", url: link[2] ?? "" };
  return { type: "bareUrl", url: raw };
}

/** Split text into inline tokens. Inline code, image, strong, em, markdown link
 *  and bare-URL runs are recognised in source order; everything else is text. */
export function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let lastIndex = 0;
  INLINE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ type: "text", value: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    lastIndex = match.index + raw.length;
    if (raw.startsWith("http")) {
      const url = raw.replace(/[.,;:!?]+$/u, "");
      tokens.push({ type: "bareUrl", url });
      if (url.length < raw.length) tokens.push({ type: "text", value: raw.slice(url.length) });
      continue;
    }
    tokens.push(classify(raw));
  }
  if (lastIndex < text.length) tokens.push({ type: "text", value: text.slice(lastIndex) });
  return tokens;
}

function renderImage(alt: string, src: string, tokens: TokenMap): string {
  if (src.toLowerCase().startsWith("https://")) {
    return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" style="${style(tokens, INLINE.image)}" />`;
  }
  const label = alt.length > 0 ? escapeHtml(alt) : "未命名";
  return `<span style="${style(tokens, INLINE.placeholder)}">[图片：${label}]</span>`;
}

function footnoteRef(number: number, tokens: TokenMap): string {
  return `<sup class="wechat-footnote-ref" data-footnote="${number}" style="${style(tokens, REF_STYLE)}">[${number}]</sup>`;
}

function renderLink(label: string, url: string, tokens: TokenMap, state: FootnoteState): string {
  if (isWechatArticleUrl(url)) {
    return `<a href="${escapeHtml(url)}" rel="noopener noreferrer" style="${style(tokens, INLINE.link)}">${escapeHtml(label)}</a>`;
  }
  return footnoteRef(registerFootnote(state, url, label), tokens);
}

function renderToken(token: InlineToken, tokens: TokenMap, state: FootnoteState): string {
  switch (token.type) {
    case "text":
      return escapeHtml(token.value);
    case "code":
      return `<code style="${style(tokens, INLINE.code)}">${escapeHtml(token.value)}</code>`;
    case "image":
      return renderImage(token.alt, token.src, tokens);
    case "strong":
      return `<strong style="${style(tokens, INLINE.strong)}">${escapeHtml(token.value)}</strong>`;
    case "em":
      return `<em style="${style(tokens, INLINE.em)}">${escapeHtml(token.value)}</em>`;
    case "link":
      return renderLink(token.label, token.url, tokens, state);
    case "bareUrl":
      if (isWechatArticleUrl(token.url)) {
        return `<a href="${escapeHtml(token.url)}" rel="noopener noreferrer" style="${style(tokens, INLINE.link)}">${escapeHtml(token.url)}</a>`;
      }
      return footnoteRef(registerFootnote(state, token.url, token.url), tokens);
  }
}

/** Render one inline text run to HTML, registering external links as numbered
 *  footnote references on the shared state. */
export function renderCompiledInlineWithFootnotes(
  text: string,
  tokens: TokenMap,
  state: FootnoteState,
): string {
  return tokenizeInline(text)
    .map((token) => renderToken(token, tokens, state))
    .join("");
}

/** Render the trailing 引用链接 numbered list. Returns "" for no entries. */
export function renderFootnoteList(entries: LinkFootnote[], tokens: TokenMap): string {
  if (entries.length === 0) return "";
  const items = entries
    .map(
      (entry) =>
        `<li class="wechat-footnote-item" id="wechat-footnote-${entry.number}" data-footnote="${entry.number}" style="${style(tokens, ITEM_STYLE)}"><span class="wechat-footnote-number" style="${style(tokens, NUMBER_STYLE)}">[${entry.number}]</span><a class="wechat-footnote-link" href="${escapeHtml(entry.url)}" rel="noopener noreferrer" style="${style(tokens, INLINE.link)}">${escapeHtml(entry.label)}</a><span class="wechat-footnote-url" style="${style(tokens, URL_STYLE)}">${escapeHtml(entry.url)}</span></li>`,
    )
    .join("");
  return [
    `<section class="wechat-footnotes" data-footnote-count="${entries.length}" style="${style(tokens, SECTION_STYLE)}">`,
    `<h4 class="wechat-footnotes-title" style="${style(tokens, TITLE_STYLE)}">引用链接</h4>`,
    `<ol class="wechat-footnotes-list" style="${style(tokens, LIST_STYLE)}">${items}</ol>`,
    "</section>",
  ].join("");
}

/** Append the same numbered list to the clipboard plain-text alternative. */
export function appendFootnoteListText(text: string, entries: LinkFootnote[]): string {
  if (entries.length === 0) return text;
  const lines = entries.map((entry) => `[${entry.number}] ${entry.label} (${entry.url})`);
  return `${text}\n\n引用链接\n${lines.join("\n")}`;
}
