import { renderLesson } from "../../../../../scripts/factory/render-lesson.mjs";
import { xPreviewMode, type BilingualCard, type BilingualXEdition } from "../../shared/bilingual.ts";

function cardImages(cards: BilingualCard[]): string[] {
  if (cards.length !== 4) return [];
  try {
    return renderLesson(cards).map((svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg));
  } catch {
    return [];
  }
}

export function XTextPreview({ x }: { x: BilingualXEdition }) {
  const posts = x.posts.length ? x.posts : [x.text];
  const mode = xPreviewMode(x);
  const images = x.includeCards && x.cards.length === 4 ? cardImages(x.cards) : [];
  return (
    <div className="x-text-preview" data-x-mode={mode}>
      <header className="x-preview-head">
        <span className="x-avatar" aria-hidden="true">X</span>
        <div>
          <strong>MediaDesk Creator</strong>
          <small>@mediadesk · 英文 X 纯文字</small>
        </div>
        <span className="x-mode-tag">{mode === "thread" ? "串帖 " + posts.length + " 条" : "单帖"}</span>
      </header>
      <ol className="x-post-list">
        {posts.map((post, index) => (
          <li key={index} className="x-post">
            {mode === "thread" && <span className="x-post-index">{index + 1}/{posts.length}</span>}
            <p>{post}</p>
          </li>
        ))}
      </ol>
      {images.length > 0 && (
        <div className="x-card-deck" data-x-cards="optional" aria-label="X 可选图卡">
          {images.map((src, index) => (
            <img key={index} src={src} alt={"X 可选图卡 " + (index + 1)} />
          ))}
        </div>
      )}
      <small className="x-preview-note">
        {images.length > 0 ? "附带了可选图卡；不带图也能作为纯文字交付。" : "纯文字交付，不强制配图。"}
      </small>
    </div>
  );
}
