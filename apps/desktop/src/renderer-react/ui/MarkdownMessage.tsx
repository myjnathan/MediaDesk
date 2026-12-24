import { isValidElement, useState, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

function CodeBlock({ language, source }: { language: string; source: string }) {
  const [copied, setCopied] = useState(false);
  function copy() {
    void navigator.clipboard.writeText(source).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }).catch(() => setCopied(false));
  }
  return (
    <div className="dsh-code">
      <div className="dsh-code-head"><span>{language || "code"}</span><button type="button" onClick={copy} aria-label="复制代码">{copied ? "已复制" : "复制"}</button></div>
      <pre><code>{source}</code></pre>
    </div>
  );
}

function codeText(children: ReactNode): { text: string; language: string } | null {
  const child = Array.isArray(children) ? children[0] : children;
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null;
  const language = /language-([a-z0-9_+-]+)/i.exec(child.props.className ?? "")?.[1] ?? "";
  return { text: String(child.props.children ?? "").replace(/\n$/, ""), language };
}

/** Reuses the GFM/micromark renderer stack; raw HTML is ignored and remote images cannot load as trackers. */
export function MarkdownMessage({ text }: { text: string }) {
  return <div className="dsh-markdown">
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      components={{
        pre: ({ children }) => {
          const block = codeText(children);
          return block ? <CodeBlock language={block.language} source={block.text} /> : <pre>{children}</pre>;
        },
        code: ({ children }) => <code className="dsh-inline-code">{children}</code>,
        img: ({ alt }) => <span className="dsh-blocked-image">[图片请通过绘图工具生成并展示：{alt ?? "未命名"}]</span>,
        a: ({ href, children }) => href && /^https:\/\//i.test(href)
          ? <a href={href} target="_blank" rel="noreferrer noopener">{children}</a>
          : <span>{children}</span>,
      }}
    >{text}</ReactMarkdown>
  </div>;
}
