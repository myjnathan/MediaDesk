// Immersive Xiaohongshu native note preview: actual 3:4 PNG card carousel
// paired with the draft's real title, body prose, and hashtags (zero fabricated
// author metadata or engagement stats).

import { useMemo } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { StudioCardPageView } from "../../../shared/ipc-studio-types.ts";
import { extractXhsNotePreview } from "./xhs-note-extract.ts";

interface CardArtworkStageProps {
  pages: StudioCardPageView[];
  pageIndex: number;
  title: string;
  markdown: string;
  variantTitle?: string;
  variantBody?: string;
  onPageChange(next: number): void;
}

export function CardArtworkStage({
  pages,
  pageIndex,
  title,
  markdown,
  variantTitle,
  variantBody,
  onPageChange,
}: CardArtworkStageProps) {
  const clamped = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const current = pages[clamped];

  const note = useMemo(
    () => extractXhsNotePreview({ title, markdown, variantTitle, variantBody }),
    [title, markdown, variantTitle, variantBody],
  );

  if (!current) return null;

  return (
    <div className="pub-xhs-note" data-xhs-native-preview="true">
      <div className="pub-card-showcase">
        <div className="pub-card-frame-wrap">
          {pages.length > 1 ? (
            <button
              id="btn-preview-prev-page"
              type="button"
              className="pub-page-nav pub-page-nav--prev"
              aria-label="上一页"
              disabled={clamped === 0}
              onClick={() => onPageChange(Math.max(0, clamped - 1))}
            >
              <ChevronLeft aria-hidden="true" size={16} strokeWidth={2} />
            </button>
          ) : null}

          <figure className="pub-card-figure">
            {current.pngDataUrl ? (
              <img
                id="pub-card-image"
                className="pub-card-image"
                src={current.pngDataUrl}
                alt={`${note.title || "小红书成品图"} 第 ${clamped + 1} 页`}
              />
            ) : (
              <div className="pub-card-fallback">
                {`第 ${clamped + 1} 页（PNG 渲染需在桌面端运行）`}
              </div>
            )}
          </figure>

          {pages.length > 1 ? (
            <button
              id="btn-preview-next-page"
              type="button"
              className="pub-page-nav pub-page-nav--next"
              aria-label="下一页"
              disabled={clamped >= pages.length - 1}
              onClick={() => onPageChange(Math.min(pages.length - 1, clamped + 1))}
            >
              <ChevronRight aria-hidden="true" size={16} strokeWidth={2} />
            </button>
          ) : null}
        </div>

        <div className="pub-card-pager">
          <span id="preview-page-indicator" className="pub-page-counter">
            {clamped + 1} / {pages.length}
          </span>
          {pages.length > 1 ? (
            <div className="pub-page-thumbs" role="tablist" aria-label="切换图集页码">
              {pages.map((page, index) => (
                <button
                  key={page.index}
                  type="button"
                  role="tab"
                  aria-selected={index === clamped}
                  aria-label={`查看第 ${index + 1} 页`}
                  data-preview-page={index}
                  className={`pub-page-thumb${index === clamped ? " is-active" : ""}`}
                  onClick={() => onPageChange(index)}
                >
                  {page.pngDataUrl ? <img src={page.pngDataUrl} alt="" /> : <span>{index + 1}</span>}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      <article className="pub-xhs-reader" aria-label="笔记正文预览">
        {note.title ? <h2 className="pub-xhs-title">{note.title}</h2> : null}
        {note.paragraphs.length > 0 ? (
          <div className="pub-xhs-body">
            {note.paragraphs.map((paragraph, index) => (
              <p key={index} className="pub-xhs-paragraph">
                {paragraph}
              </p>
            ))}
          </div>
        ) : null}
        {note.tags.length > 0 ? (
          <ul className="pub-xhs-tags" aria-label="笔记标签">
            {note.tags.map((tag) => (
              <li key={tag} className="pub-xhs-tag">
                #{tag}
              </li>
            ))}
          </ul>
        ) : null}
        <footer className="pub-xhs-meta">
          <span>{`共 ${pages.length} 页图集`}</span>
          <span aria-hidden="true">·</span>
          <span>{`约 ${note.charCount} 字`}</span>
        </footer>
      </article>
    </div>
  );
}
