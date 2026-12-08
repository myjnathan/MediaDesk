import type { ArticleImportCounts } from "../../../shared/ipc-contract.ts";
import { formatBytes } from "../../stores/media-store.ts";
import { useArticleImportStore } from "../../stores/article-import-store.ts";
import { StatusLine } from "../StatusLine.tsx";

function describeCounts(counts: ArticleImportCounts): string {
  return [
    `标题 ${counts.headings}`,
    `段落 ${counts.paragraphs}`,
    `图片 ${counts.images}`,
    `列表 ${counts.lists}`,
    `引用 ${counts.quotes}`,
    `代码 ${counts.codeBlocks}`,
    `链接 ${counts.links}`,
  ].join(" · ");
}

export function ArticleImportPanel() {
  const open = useArticleImportStore((state) => state.open);
  const html = useArticleImportStore((state) => state.html);
  const fileName = useArticleImportStore((state) => state.fileName);
  const preview = useArticleImportStore((state) => state.preview);
  const importedHashes = useArticleImportStore((state) => state.importedHashes);
  const busy = useArticleImportStore((state) => state.busy);
  const setOpen = useArticleImportStore((state) => state.setOpen);
  const setHtml = useArticleImportStore((state) => state.setHtml);
  const loadFile = useArticleImportStore((state) => state.loadFile);
  const previewArticle = useArticleImportStore((state) => state.previewArticle);
  const importImage = useArticleImportStore((state) => state.importImage);
  const createDraftFromPreview = useArticleImportStore((state) => state.createDraftFromPreview);

  if (!open) return null;

  return (
    <div id="article-import-panel" className="side-block article-import">
      <div className="section-head">
        <h3>导入文章</h3>
        <div className="button-row">
          <button
            id="btn-article-import-close"
            type="button"
            className="btn small"
            onClick={() => setOpen(false)}
          >
            关闭
          </button>
        </div>
      </div>
      <p className="article-import-hint">
        粘贴公众号文章 HTML，或选择本地 .html 文件。转换完全离线，远程图片只作为链接显示，不会下载。
      </p>
      <textarea
        id="article-import-html"
        className="text-area"
        placeholder="<article>…</article>"
        value={html}
        onChange={(event) => setHtml(event.target.value)}
      />
      <div className="button-row wrap article-import-controls">
        <input
          id="article-import-file"
          className="article-import-file"
          type="file"
          accept=".html,.htm,text/html"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void loadFile(file);
          }}
        />
        <button
          id="btn-article-import-preview"
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void previewArticle()}
        >
          预览
        </button>
      </div>
      {fileName.length > 0 ? (
        <p id="article-import-file-name" className="article-import-file-name">
          当前文件：{fileName}
        </p>
      ) : null}
      <StatusLine id="article-import-status" />

      {preview ? (
        <div id="article-import-preview" className="article-import-preview">
          <h4 id="article-import-title" className="article-import-title">
            {preview.title.length > 0 ? preview.title : "（无标题）"}
          </h4>
          <p id="article-import-counts" className="article-import-counts">
            {describeCounts(preview.counts)}
          </p>
          <pre id="article-import-markdown" className="article-import-markdown">
            {preview.markdown.length > 0 ? preview.markdown : "（没有可转换的正文）"}
          </pre>
          {preview.warnings.length > 0 ? (
            <ul id="article-import-warnings" className="guardrail-report">
              {preview.warnings.map((warning, index) => (
                <li key={`${warning.tag}-${index}`} className="guardrail-finding warn">
                  {warning.message}
                </li>
              ))}
            </ul>
          ) : null}
          {preview.images.length > 0 ? (
            <ul id="article-import-images" className="article-import-images">
              {preview.images.map((image, index) => (
                <li
                  key={`${image.contentHash}-${index}`}
                  className="article-import-image"
                  data-import-kind={image.kind}
                  data-content-hash={image.contentHash}
                >
                  {image.kind === "data" && image.importable ? (
                    <img
                      className="article-import-thumb"
                      src={image.src}
                      alt={image.alt.length > 0 ? image.alt : "内嵌图片"}
                    />
                  ) : null}
                  <span className="article-import-image-meta">
                    {image.kind === "data"
                      ? `内嵌图片 · ${formatBytes(image.byteSize)}`
                      : image.kind === "remote"
                        ? "远程图片 · 不下载"
                        : "其他来源 · 不导入"}
                  </span>
                  {image.kind === "data" && image.importable ? (
                    <button
                      type="button"
                      className="btn small"
                      data-import-media={image.contentHash}
                      disabled={importedHashes.includes(image.contentHash)}
                      onClick={() => void importImage(index)}
                    >
                      {importedHashes.includes(image.contentHash) ? "已导入" : "导入素材库"}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="button-row">
            <button
              id="btn-article-import-create"
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => void createDraftFromPreview()}
            >
              新建草稿
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
