import type { MarkdownBlock } from "../../../shared/ipc-contract.ts";
import {
  useNewsletterStore,
  type NewsletterLayout,
} from "../../stores/newsletter-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const PREVIEW_WIDTHS: Record<NewsletterLayout, number> = {
  desktop: 600,
  mobile: 375,
};

const LAYOUT_LABELS: Record<NewsletterLayout, string> = {
  desktop: "桌面",
  mobile: "手机",
};

function PreviewBlock({ block }: { block: MarkdownBlock }) {
  switch (block.type) {
    case "heading":
      return (
        <p className="newsletter-heading" data-level={block.level}>
          {block.text}
        </p>
      );
    case "paragraph":
      return <p className="newsletter-paragraph">{block.text}</p>;
    case "quote":
      return <blockquote className="newsletter-quote">{block.text}</blockquote>;
    case "list": {
      const items = block.items.map((item, index) => <li key={index}>{item}</li>);
      return block.ordered ? (
        <ol className="newsletter-list">{items}</ol>
      ) : (
        <ul className="newsletter-list">{items}</ul>
      );
    }
    case "code":
      return (
        <pre className="newsletter-code">
          <code>{block.text}</code>
        </pre>
      );
    case "divider":
      return <hr className="newsletter-divider" />;
  }
}

export function NewsletterPanel() {
  const open = useNewsletterStore((state) => state.open);
  const subject = useNewsletterStore((state) => state.subject);
  const preheader = useNewsletterStore((state) => state.preheader);
  const dark = useNewsletterStore((state) => state.dark);
  const layout = useNewsletterStore((state) => state.layout);
  const preview = useNewsletterStore((state) => state.preview);
  const exporting = useNewsletterStore((state) => state.exporting);
  const exportedFiles = useNewsletterStore((state) => state.exportedFiles);
  const setSubject = useNewsletterStore((state) => state.setSubject);
  const setPreheader = useNewsletterStore((state) => state.setPreheader);
  const setDark = useNewsletterStore((state) => state.setDark);
  const setLayout = useNewsletterStore((state) => state.setLayout);
  const refresh = useNewsletterStore((state) => state.refresh);
  const exportEdition = useNewsletterStore((state) => state.exportEdition);
  const close = useNewsletterStore((state) => state.close);

  if (!open) return null;

  const width = PREVIEW_WIDTHS[layout];

  return (
    <div className="newsletter-panel" id="newsletter-panel">
      <div className="studio-subhead">
        <h4>邮件通讯</h4>
        <div className="button-row">
          <button
            id="btn-newsletter-refresh"
            type="button"
            className="btn small"
            onClick={() => void refresh()}
          >
            生成预览
          </button>
          <button
            id="btn-newsletter-export"
            type="button"
            className="btn small"
            disabled={exporting}
            onClick={() => void exportEdition()}
          >
            导出 .html/.eml
          </button>
          <button
            id="btn-newsletter-close"
            type="button"
            className="btn small ghost"
            onClick={close}
          >
            关闭
          </button>
        </div>
      </div>

      <div className="newsletter-fields">
        <label className="newsletter-field" htmlFor="newsletter-subject">
          <span className="newsletter-field-label">邮件主题</span>
          <input
            id="newsletter-subject"
            className="text-input"
            value={subject}
            maxLength={300}
            placeholder="例如：本周精选"
            onChange={(event) => setSubject(event.target.value)}
          />
        </label>
        <label className="newsletter-field" htmlFor="newsletter-preheader">
          <span className="newsletter-field-label">预览摘要</span>
          <input
            id="newsletter-preheader"
            className="text-input"
            value={preheader}
            maxLength={140}
            placeholder="收件箱列表中显示的摘要"
            onChange={(event) => setPreheader(event.target.value)}
          />
        </label>
      </div>

      <div className="button-row wrap">
        {(Object.keys(PREVIEW_WIDTHS) as NewsletterLayout[]).map((value) => (
          <button
            key={value}
            id={`newsletter-layout-${value}`}
            type="button"
            className="btn small"
            aria-pressed={layout === value}
            onClick={() => setLayout(value)}
          >
            {LAYOUT_LABELS[value]}
          </button>
        ))}
        <button
          id="newsletter-dark-toggle"
          type="button"
          className="btn small"
          aria-pressed={dark}
          onClick={() => setDark(!dark)}
        >
          深色
        </button>
      </div>

      <div className="newsletter-stage" data-layout={layout}>
        {preview ? (
          <div
            className="newsletter-frame"
            id="newsletter-preview-frame"
            data-width={width}
            data-theme={preview.theme}
          >
            <article
              id="newsletter-preview"
              className={`newsletter-preview studio-theme-${preview.theme}`}
              aria-label="邮件通讯预览"
              data-html={preview.html}
              data-preheader={preview.preheader}
            >
              <p className="newsletter-heading" data-level={1}>
                {preview.heading}
              </p>
              {preview.blocks.map((block, index) => (
                <PreviewBlock key={index} block={block} />
              ))}
            </article>
          </div>
        ) : (
          <p className="empty-line">填写主题后在此预览邮件通讯。</p>
        )}
      </div>

      {exportedFiles.length > 0 ? (
        <ul id="newsletter-files" className="newsletter-files">
          {exportedFiles.map((file) => (
            <li key={file}>{file}</li>
          ))}
        </ul>
      ) : null}
      <StatusLine id="newsletter-status" />
    </div>
  );
}
