import { escapeHtml, renderInlineHtml, type MarkdownBlock } from "./markdown.ts";
import type { StudioTheme, TokenMap } from "./tokens.ts";

export interface WechatRenderOptions {
  title?: string;
  theme: StudioTheme;
  tokens: TokenMap;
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
