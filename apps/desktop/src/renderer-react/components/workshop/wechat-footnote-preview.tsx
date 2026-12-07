import { Fragment, type ReactNode } from "react";
import type { InlineToken, LinkFootnote } from "../../../shared/ipc-studio-types.ts";
import { isWechatArticleUrl, tokenizeInline } from "../../../shared/ipc-studio-types.ts";

function tokenNode(token: InlineToken, numbers: Map<string, number>, key: number): ReactNode {
  switch (token.type) {
    case "text":
      return <Fragment key={key}>{token.value}</Fragment>;
    case "code":
      return (
        <code key={key} className="wechat-preview-inline-code">
          {token.value}
        </code>
      );
    case "image":
      return <Fragment key={key}>{`![${token.alt}](${token.src})`}</Fragment>;
    case "strong":
      return <strong key={key}>{token.value}</strong>;
    case "em":
      return <em key={key}>{token.value}</em>;
    case "link":
      return linkNode(token.label, token.url, numbers, key);
    case "bareUrl":
      return linkNode(token.url, token.url, numbers, key);
  }
}

function linkNode(label: string, url: string, numbers: Map<string, number>, key: number): ReactNode {
  if (isWechatArticleUrl(url)) {
    return (
      <a key={key} className="wechat-preview-link" href={url} rel="noopener noreferrer">
        {label}
      </a>
    );
  }
  const number = numbers.get(url);
  return (
    <sup key={key} className="wechat-preview-footnote-ref" data-footnote={number}>
      {number === undefined ? label : `[${number}]`}
    </sup>
  );
}

/** Render one inline run with external links turned into superscript [n]
 *  references matching the compiled document's numbering. */
export function FootnoteInline({ text, numbers }: { text: string; numbers: Map<string, number> }) {
  return <>{tokenizeInline(text).map((token, index) => tokenNode(token, numbers, index))}</>;
}

/** The 引用链接 numbered list shown under the live preview. */
export function FootnoteListPreview({ entries }: { entries: LinkFootnote[] }) {
  if (entries.length === 0) return null;
  return (
    <div id="wechat-footnote-list" className="wechat-footnote-preview" data-footnote-count={entries.length}>
      <p className="wechat-footnote-preview-title">引用链接</p>
      <ol className="wechat-footnote-preview-list">
        {entries.map((entry) => (
          <li
            key={entry.number}
            className="wechat-footnote-preview-item"
            data-footnote={entry.number}
          >
            <span className="wechat-footnote-preview-number">[{entry.number}]</span>
            <span className="wechat-footnote-preview-label">{entry.label}</span>
            <span className="wechat-footnote-preview-url">{entry.url}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
