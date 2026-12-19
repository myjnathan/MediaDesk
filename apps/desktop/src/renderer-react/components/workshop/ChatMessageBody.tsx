import { call } from "../../ipc.ts";
import { Fragment, useState } from "react";
import { Check, Copy, FilePlus2, Lightbulb, Plus } from "lucide-react";
import {
  parseChatMarkdown,
  type InlineToken,
  type MarkdownBlock,
} from "../../domain/chat-markdown.ts";

interface ChatMessageBodyProps {
  text: string;
  reasoning?: string;
  isAssistant: boolean;
  isError?: boolean;
  isStreaming?: boolean;
  statusOnly?: boolean;
  onSaveAsDraft?: (markdown: string) => void;
  onSaveAsIdea?: (markdown: string) => void;
  onAppendToDraft?: (markdown: string) => void;
}

function renderInline(tokens: readonly InlineToken[], keyPrefix: string) {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (token.type) {
      case "text":
        return <Fragment key={key}>{token.text}</Fragment>;
      case "bold":
        return <strong key={key}>{renderInline(token.children, key)}</strong>;
      case "italic":
        return <em key={key}>{renderInline(token.children, key)}</em>;
      case "strike":
        return <del key={key}>{renderInline(token.children, key)}</del>;
      case "code":
        return (
          <code key={key} className="chat-md-inline-code">
            {token.text}
          </code>
        );
      case "link":
        return (
          <a
            key={key}
            className="chat-md-link"
            href={token.href}
            target="_blank"
            rel="noreferrer noopener"
          >
            {token.label}
          </a>
        );
    }
  });
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const copyCode = () => {
    void navigator.clipboard?.writeText(code).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      },
      () => undefined,
    );
  };

  return (
    <div className="chat-md-code-block">
      <div className="chat-md-code-head">
        <span className="chat-md-code-lang">{language || "text"}</span>
        <button type="button" className="chat-md-code-copy" onClick={copyCode}>
          {copied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
          <span>{copied ? "已复制" : "复制"}</span>
        </button>
      </div>
      <pre className="chat-md-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderBlock(block: MarkdownBlock, index: number) {
  const key = `b-${index}`;
  switch (block.type) {
    case "heading": {
      const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
      return (
        <Tag key={key} className={`chat-md-h chat-md-h${block.level}`}>
          {renderInline(block.children, key)}
        </Tag>
      );
    }
    case "paragraph":
      return (
        <p key={key} className="chat-md-p">
          {renderInline(block.children, key)}
        </p>
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag key={key} className={`chat-md-list${block.ordered ? " is-ordered" : ""}`}>
          {block.items.map((item, itemIdx) => (
            <li key={`${key}-li-${itemIdx}`}>{renderInline(item, `${key}-li-${itemIdx}`)}</li>
          ))}
        </ListTag>
      );
    }
    case "blockquote":
      return (
        <blockquote key={key} className="chat-md-quote">
          {block.lines.map((line, lineIdx) => (
            <p key={`${key}-q-${lineIdx}`}>{renderInline(line, `${key}-q-${lineIdx}`)}</p>
          ))}
        </blockquote>
      );
    case "code":
      return <CodeBlock key={key} language={block.language} code={block.code} />;
    case "table":
      return (
        <div key={key} className="chat-md-table-wrap">
          <table className="chat-md-table">
            <thead>
              <tr>
                {block.headers.map((header, colIdx) => (
                  <th key={`${key}-th-${colIdx}`}>{renderInline(header, `${key}-th-${colIdx}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr key={`${key}-tr-${rowIdx}`}>
                  {row.map((cell, colIdx) => (
                    <td key={`${key}-td-${rowIdx}-${colIdx}`}>
                      {renderInline(cell, `${key}-td-${rowIdx}-${colIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "hr":
      return <hr key={key} className="chat-md-hr" />;
  }
}

export function ChatMessageBody({
  text,
  reasoning,
  isAssistant,
  isError = false,
  isStreaming = false,
  statusOnly = false,
  onSaveAsDraft,
  onSaveAsIdea,
  onAppendToDraft,
}: ChatMessageBodyProps) {
  const [linkError, setLinkError] = useState("");
  const [copied, setCopied] = useState(false);

  if (!isAssistant) {
    return <div className="chat-user-text">{text}</div>;
  }

  const blocks = parseChatMarkdown(text);

  const copyAll = () => {
    void navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      },
      () => undefined,
    );
  };

  return (
    <div className="chat-md-root" data-chat-markdown="true">
      {reasoning && reasoning.trim().length > 0 ? (
        <details className="chat-reasoning">
          <summary>思考过程</summary>
          <div className="chat-reasoning-body">{reasoning}</div>
        </details>
      ) : null}

      <div className="chat-md-content" onClick={event => {
        const link = event.target instanceof Element ? event.target.closest("a") : null;
        if (!link || !isAssistant || !text.includes("· 检索来源")) return;
        event.preventDefault();
        setLinkError("");
        void call("creator:tools", { op: "open-source", url: link.getAttribute("href") })
          .catch(() => setLinkError("此链接无法直接打开，请复制链接或重新搜索。"));
      }}>
        {blocks.map((block, index) => renderBlock(block, index))}
        {linkError && <small role="alert">{linkError}</small>}
        {isStreaming ? <span className="chat-stream-caret" aria-hidden="true" /> : null}
      </div>

      {!statusOnly && !isStreaming && !isError && text.trim().length > 0 ? (
        <div className="chat-msg-actions">
          <button type="button" className="chat-msg-action-btn" onClick={copyAll}>
            {copied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
            <span>{copied ? "已复制" : "复制"}</span>
          </button>
          {onSaveAsDraft && text.trim().length >= 50 ? (
            <button
              type="button"
              className="chat-msg-action-btn"
              onClick={() => onSaveAsDraft(text)}
            >
              <FilePlus2 size={11} aria-hidden="true" />
              <span>存为草稿</span>
            </button>
          ) : null}
          {onSaveAsIdea && text.trim().length >= 30 ? (
            <button
              type="button"
              className="chat-msg-action-btn"
              onClick={() => onSaveAsIdea(text)}
            >
              <Lightbulb size={11} aria-hidden="true" />
              <span>记入灵感</span>
            </button>
          ) : null}
          {onAppendToDraft ? (
            <button
              type="button"
              className="chat-msg-action-btn"
              onClick={() => onAppendToDraft(text)}
            >
              <Plus size={11} aria-hidden="true" />
              <span>追加到草稿</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
