import type { ReactNode } from "react";
import { buildCardPages } from "../../../packages/core/src/studio/card-renderer.ts";
import type { MarkdownBlock } from "../../../packages/core/src/studio/markdown.ts";

function renderBlock(block: MarkdownBlock, index: number): ReactNode {
  switch (block.type) {
    case "heading":
      return (
        <h3 key={index} className="pwa-card-heading">
          {block.text}
        </h3>
      );
    case "paragraph":
      return <p key={index}>{block.text}</p>;
    case "quote":
      return (
        <blockquote key={index}>
          <p>{block.text}</p>
        </blockquote>
      );
    case "code":
      return (
        <pre key={index}>
          <code>{block.text}</code>
        </pre>
      );
    case "list":
      return (
        <ul key={index}>
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{item}</li>
          ))}
        </ul>
      );
    case "divider":
      return <hr key={index} />;
  }
}

export interface CardPreviewProps {
  markdown: string;
  title: string;
}

export function CardPreview({ markdown, title }: CardPreviewProps) {
  const pages = buildCardPages({ markdown, title });
  return (
    <div id="pwa-card-preview" className="pwa-cards" aria-label="3:4 卡片预览">
      {pages.map((page) => (
        <article
          key={page.index}
          className="pwa-card-page studio-theme-apple"
          data-page={page.index}
          data-kind={page.kind}
        >
          {page.kind === "cover" ? (
            <div className="pwa-card-cover">
              <span className="pwa-card-eyebrow">小红书 3:4</span>
              <h2>{page.title ?? title}</h2>
              {page.subtitle ? <p>{page.subtitle}</p> : null}
            </div>
          ) : (
            <div className="pwa-card-body">
              {page.blocks.map((block, index) => renderBlock(block, index))}
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
