import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import type { MediaAssetView } from "../../../shared/ipc-contract.ts";
import { formatBytes, useMediaStore } from "../../stores/media-store.ts";
import { PreviewAssetButton } from "./PreviewAssetButton.tsx";
import { StatusLine } from "../StatusLine.tsx";

function currentSelection(): { start: number; end: number } {
  const node = document.getElementById("draft-editor") as HTMLTextAreaElement | null;
  if (!node) return { start: 0, end: 0 };
  return { start: node.selectionStart, end: node.selectionEnd };
}

export function MediaLibraryDrawer() {
  const assets = useMediaStore((state) => state.assets);
  const query = useMediaStore((state) => state.query);
  const folder = useMediaStore((state) => state.folder);
  const tag = useMediaStore((state) => state.tag);
  const selectedId = useMediaStore((state) => state.selectedId);
  const drawerOpen = useMediaStore((state) => state.drawerOpen);
  const setQuery = useMediaStore((state) => state.setQuery);
  const setFolder = useMediaStore((state) => state.setFolder);
  const setTag = useMediaStore((state) => state.setTag);
  const setDrawerOpen = useMediaStore((state) => state.setDrawerOpen);
  const selectAsset = useMediaStore((state) => state.selectAsset);
  const importFiles = useMediaStore((state) => state.importFiles);
  const saveMeta = useMediaStore((state) => state.saveMeta);
  const deleteAsset = useMediaStore((state) => state.deleteAsset);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const selected = assets.find((asset) => asset.id === selectedId) ?? null;
  const [altDraft, setAltDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState("");

  useEffect(() => {
    setAltDraft(selected?.alt ?? "");
    setTagsDraft(selected?.tags.join(", ") ?? "");
  }, [selectedId, selected?.updatedAt]);

  const onFiles = (event: ChangeEvent<HTMLInputElement>): void => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = "";
    void importFiles(files);
  };

  const insert = (asset: MediaAssetView): void => {
    const result = useMediaStore.getState().insertAsset(asset, currentSelection());
    if (!result) return;
    const node = document.getElementById("draft-editor") as HTMLTextAreaElement | null;
    if (!node) return;
    requestAnimationFrame(() => {
      node.focus();
      node.setSelectionRange(result.caret, result.caret);
    });
  };

  return (
    <details
      id="media-library-drawer"
      className="studio-section media-drawer"
      open={drawerOpen}
      onToggle={(event) => setDrawerOpen(event.currentTarget.open)}
    >
      <summary>素材库</summary>
      <div className="media-toolbar">
        <button
          id="btn-media-import"
          type="button"
          className="btn small primary"
          onClick={() => fileInputRef.current?.click()}
        >
          导入图片
        </button>
        <input
          ref={fileInputRef}
          id="media-import-input"
          className="media-file-input"
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          onChange={onFiles}
        />
        <input
          id="media-search"
          className="text-input"
          placeholder="搜索名称或 Alt 文本"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <div className="media-filters">
        <input
          id="media-folder-filter"
          className="text-input"
          placeholder="文件夹筛选"
          value={folder}
          onChange={(event) => setFolder(event.target.value)}
        />
        <input
          id="media-tag-filter"
          className="text-input"
          placeholder="标签筛选"
          value={tag}
          onChange={(event) => setTag(event.target.value)}
        />
      </div>
      <StatusLine id="media-status" />
      {assets.length === 0 ? (
        <p className="empty-line">暂无素材</p>
      ) : (
        <ul id="media-grid" className="media-grid">
          {assets.map((asset) => (
            <li
              key={asset.id}
              className={asset.id === selectedId ? "media-tile selected" : "media-tile"}
              data-asset-id={asset.id}
            >
              <button
                type="button"
                className="media-thumb"
                aria-label={asset.fileName}
                onClick={() => selectAsset(asset.id)}
              >
                <img src={asset.fileUrl} alt={asset.alt} loading="lazy" />
              </button>
              <div className="media-tile-meta">
                <span className="media-name" title={asset.fileName}>
                  {asset.fileName}
                </span>
                <span className="media-dims" data-asset-dims={asset.id}>
                  {`${asset.width}×${asset.height} · ${formatBytes(asset.byteSize)}`}
                </span>
                {asset.tags.length > 0 ? (
                  <span className="media-tags">
                    {asset.tags.map((item) => (
                      <span key={item} className="media-tag">
                        {item}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
              <PreviewAssetButton asset={asset} />
              <div className="media-tile-actions">
                <button
                  type="button"
                  className="btn small"
                  data-insert-asset={asset.id}
                  onClick={() => insert(asset)}
                >
                  插入
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  data-delete-asset={asset.id}
                  onClick={() => void deleteAsset(asset.id)}
                >
                  删除
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {selected ? (
        <div className="media-meta" data-asset-id={selected.id}>
          <label htmlFor="media-alt-input">Alt 文本</label>
          <input
            id="media-alt-input"
            className="text-input"
            value={altDraft}
            onChange={(event) => setAltDraft(event.target.value)}
          />
          <label htmlFor="media-tags-input">标签（逗号分隔）</label>
          <input
            id="media-tags-input"
            className="text-input"
            value={tagsDraft}
            onChange={(event) => setTagsDraft(event.target.value)}
          />
          <div className="button-row">
            <button
              id="btn-media-save-meta"
              type="button"
              className="btn small primary"
              onClick={() => void saveMeta(selected.id, altDraft, tagsDraft)}
            >
              保存信息
            </button>
          </div>
        </div>
      ) : null}
    </details>
  );
}
