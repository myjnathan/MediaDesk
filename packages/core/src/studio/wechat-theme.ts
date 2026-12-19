import type { GuardrailFinding } from "./guardrail.ts";
import { prepareWechatMedia, describeWechatMedia } from "./wechat-media.ts";
import {
  DEFAULT_LAYOUT_SETTINGS,
  resolveLayoutPreset,
  type LayoutPreset,
  type LayoutPresetId,
  type LayoutSettings,
} from "./layout-presets.ts";
import { escapeHtml, parseMarkdown, plainText, renderInlineHtml, type MarkdownBlock } from "./markdown.ts";
import type { StudioTheme, TokenMap } from "./tokens.ts";
import {
  appendFootnoteListText,
  createFootnoteState,
  renderCompiledInlineWithFootnotes,
  renderFootnoteList,
  type LinkFootnote,
} from "./wechat-footnotes.ts";
import {
  renderInteractiveBlocks,
  type WechatInteractiveBlock,
} from "./wechat-interactive.ts";

export interface WechatRenderOptions {
  title?: string;
  theme: StudioTheme;
  tokens: TokenMap;
}

export interface WechatCompileOptions extends WechatRenderOptions {
  markdown: string;
  presetId?: LayoutPresetId;
  layout?: LayoutSettings;
  interactive?: WechatInteractiveBlock[];
  footnotes?: boolean;
}

export interface WechatCompiledDocument {
  html: string;
  text: string;
  warnings: GuardrailFinding[];
  blocks: MarkdownBlock[];
  presetId: LayoutPresetId;
  layout: LayoutSettings;
  footnotes: LinkFootnote[];
}

const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Segoe UI", "Microsoft YaHei", sans-serif';

function style(tokens: TokenMap, declarations: string): string {
  const value = (name: string): string => escapeHtml(tokens[name] ?? "");
  return `${declarations
    .replace(/@fg/g, value("--studio-fg"))
    .replace(/@muted/g, value("--studio-muted"))
    .replace(/@accent/g, value("--studio-accent"))
    .replace(/@rule/g, value("--studio-rule"))
    .replace(/@quote/g, value("--studio-quote-bg"))
    .replace(/@code/g, value("--studio-code-bg"))
    .replace(/@title/g, value("--studio-title"))
    .replace(/@font/g, FONT_STACK)}`;
}

function withLineBreaks(html: string): string {
  return html.replace(/\n/g, "<br />");
}

function renderBlock(block: MarkdownBlock, tokens: TokenMap): string {
  switch (block.type) {
    case "heading":
      return `<h${block.level} style="${style(tokens, "color:@accent;font-size:19px;line-height:1.4;margin:26px 0 12px;font-weight:600;")}">${renderBlockInline(block.text)}</h${block.level}>`;
    case "paragraph":
      return `<p style="${style(tokens, "color:@fg;font-size:16px;line-height:1.75;margin:0 0 16px;")}">${withLineBreaks(renderBlockInline(block.text))}</p>`;
    case "quote":
      return `<blockquote style="${style(tokens, "margin:18px 0;padding:12px 16px;border-left:3px solid @accent;background:@quote;color:@muted;font-size:15px;line-height:1.7;")}">${withLineBreaks(renderBlockInline(block.text))}</blockquote>`;
    case "list": {
      const tag = block.ordered ? "ol" : "ul";
      const items = block.items
        .map(
          (item) =>
            `<li style="${style(tokens, "color:@fg;font-size:16px;line-height:1.7;margin:4px 0;")}">${renderBlockInline(item)}</li>`,
        )
        .join("");
      return `<${tag} style="${style(tokens, "margin:0 0 16px;padding-left:24px;")}">${items}</${tag}>`;
    }
    case "code":
      return `<pre style="${style(tokens, "margin:16px 0;padding:14px 16px;background:@code;color:@fg;font-size:13px;line-height:1.5;overflow-x:auto;")}"><code>${escapeHtml(block.text)}</code></pre>`;
    case "divider":
      return `<hr style="${style(tokens, "border:none;border-top:1px solid @rule;margin:22px 0;")}" />`;
  }
}

function renderBlockInline(text: string): string {
  return renderInlineHtml(text);
}

export function renderWechatHtml(blocks: MarkdownBlock[], options: WechatRenderOptions): string {
  const parts: string[] = [];
  if (options.title !== undefined) {
    parts.push(
      `<h1 style="${style(options.tokens, "color:@title;font-size:24px;line-height:1.35;margin:0 0 20px;font-weight:700;")}">${renderInlineHtml(options.title)}</h1>`,
    );
  }
  for (const block of blocks) parts.push(renderBlock(block, options.tokens));
  return parts.join("\n");
}

const INLINE_STYLES = {
  strong: "font-weight:600;",
  em: "font-style:italic;",
  code: "padding:2px 6px;border-radius:4px;background:@code;color:@fg;font-size:14px;",
  link: "color:@accent;text-decoration:underline;",
  image: "max-width:100%;height:auto;display:block;margin:16px 0;",
  placeholder:
    "display:inline-block;padding:8px 12px;border:1px dashed @rule;border-radius:6px;background:@quote;color:@muted;font-size:13px;",
} as const;

function renderCompiledInline(text: string, tokens: TokenMap): string {
  return text
    .split(/(`[^`]*`)/g)
    .map((part) => {
      if (part.length >= 2 && part.startsWith("`") && part.endsWith("`")) {
        return `<code style="${style(tokens, INLINE_STYLES.code)}">${escapeHtml(part.slice(1, -1))}</code>`;
      }
      let html = escapeHtml(part);
      html = html.replace(
        /!\[([^\]]*)\]\(([^)\s]+)\)/g,
        (_match, alt: string, src: string) =>
          src.toLowerCase().startsWith("https://")
            ? `<img src="${src}" alt="${alt}" style="${style(tokens, INLINE_STYLES.image)}" />`
            : `<span style="${style(tokens, INLINE_STYLES.placeholder)}">[图片：${alt.length > 0 ? alt : "未命名"}]</span>`,
      );
      html = html.replace(/\*\*([^*]+)\*\*/g, (_match, inner: string) => {
        return `<strong style="${style(tokens, INLINE_STYLES.strong)}">${inner}</strong>`;
      });
      html = html.replace(/\*([^*]+)\*/g, (_match, inner: string) => {
        return `<em style="${style(tokens, INLINE_STYLES.em)}">${inner}</em>`;
      });
      html = html.replace(
        /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
        (_match, label: string, href: string) =>
          `<a href="${href}" rel="noopener noreferrer" style="${style(tokens, INLINE_STYLES.link)}">${label}</a>`,
      );
      return html;
    })
    .join("");
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 1000) / 1000);
}

function paragraphLayoutDeclarations(layout: LayoutSettings): string {
  let declarations = `line-height:${formatNumber(layout.lineHeight)};margin:0 0 ${formatNumber(layout.paragraphSpacing)}px;`;
  if (layout.letterSpacing > 0) {
    declarations += `letter-spacing:${formatNumber(layout.letterSpacing)}px;`;
  }
  if (layout.firstLineIndent > 0) {
    declarations += `text-indent:${formatNumber(layout.firstLineIndent)}em;`;
  }
  if (layout.sidePadding > 0) {
    declarations += `padding-left:${formatNumber(layout.sidePadding)}px;padding-right:${formatNumber(layout.sidePadding)}px;`;
  }
  if (layout.justify) {
    declarations += "text-align:justify;";
  }
  return declarations;
}

function numberedDivider(index: number, tokens: TokenMap): string {
  const label = String(index).padStart(2, "0");
  return `<div data-divider="numbered" style="${style(tokens, "display:flex;align-items:center;gap:10px;margin:26px 0;")}"><span style="${style(tokens, "color:@accent;font-size:12px;font-weight:700;letter-spacing:0.12em;")}">${label}</span><span style="${style(tokens, "flex:1;height:1px;background:@rule;")}"></span></div>`;
}

function compileBlock(
  block: MarkdownBlock,
  tokens: TokenMap,
  preset: LayoutPreset,
  layout: LayoutSettings,
  dividerIndex: number,
  renderInline: (text: string) => string,
): string {
  switch (block.type) {
    case "heading":
      return `<h${block.level} style="${style(tokens, preset.heading)}">${renderInline(block.text)}</h${block.level}>`;
    case "paragraph":
      return `<p style="${style(tokens, `${preset.paragraph}${paragraphLayoutDeclarations(layout)}`)}">${withLineBreaks(renderInline(block.text))}</p>`;
    case "quote":
      return `<blockquote style="${style(tokens, preset.quote)}">${withLineBreaks(renderInline(block.text))}</blockquote>`;
    case "list": {
      const tag = block.ordered ? "ol" : "ul";
      const items = block.items
        .map(
          (item) =>
            `<li style="${style(tokens, preset.listItem)}">${renderInline(item)}</li>`,
        )
        .join("");
      const listStyle = block.ordered ? preset.orderedList : preset.unorderedList;
      return `<${tag} style="${style(tokens, listStyle)}">${items}</${tag}>`;
    }
    case "code":
      return `<pre style="${style(tokens, preset.code)}"><code style="${style(tokens, "font-size:13px;line-height:1.5;")}">${escapeHtml(block.text)}</code></pre>`;
    case "divider":
      return preset.dividerKind === "numbered"
        ? numberedDivider(dividerIndex, tokens)
        : `<hr style="${style(tokens, preset.divider)}" />`;
  }
}

export function compileWechatHtml(options: WechatCompileOptions): WechatCompiledDocument {
  const parsed = parseMarkdown(options.markdown);
  const lead = parsed[0];
  // Chat drafts also carry a Markdown title. Keep distinct section headings.
  const sameTitle = lead?.type === "heading" && lead.level === 1 && lead.text.trim() === options.title?.trim();
  const { blocks, pending } = prepareWechatMedia(parsed);
  const preset = resolveLayoutPreset(options.presetId);
  const layout = options.layout ?? DEFAULT_LAYOUT_SETTINGS;
  const footnoteState = options.footnotes ? createFootnoteState() : null;
  const renderInline = (text: string): string =>
    footnoteState
      ? renderCompiledInlineWithFootnotes(text, options.tokens, footnoteState)
      : renderCompiledInline(text, options.tokens);
  const parts: string[] = [];
  if (options.title !== undefined) {
    parts.push(
      `<h1 style="${style(options.tokens, preset.title)}">${renderInline(options.title)}</h1>`,
    );
  }
  let dividerIndex = 0;
  for (const block of sameTitle ? blocks.slice(1) : blocks) {
    if (block.type === "divider") dividerIndex += 1;
    parts.push(compileBlock(block, options.tokens, preset, layout, dividerIndex, renderInline));
  }
  if (options.interactive !== undefined && options.interactive.length > 0) {
    parts.push(
      renderInteractiveBlocks(options.interactive, {
        theme: options.theme,
        tokens: options.tokens,
      }),
    );
  }
  const footnotes = footnoteState?.entries ?? [];
  if (footnotes.length > 0) {
    parts.push(renderFootnoteList(footnotes, options.tokens));
  }

  const warnings: GuardrailFinding[] = pending.map(label => ({
    code: "IMAGE_UNRESOLVED",
    severity: "warn",
    message: `检测到本地或非 HTTPS 图片：${label}，请在公众号编辑器中补图。`,
  }));
  const preview = describeWechatMedia(blocks);
  const plain = plainText(preview);
  const text = footnotes.length > 0 ? appendFootnoteListText(plain, footnotes) : plain;

  return {
    html: parts.join("\n"),
    text,
    warnings,
    blocks: preview,
    presetId: preset.id,
    layout,
    footnotes,
  };
}
