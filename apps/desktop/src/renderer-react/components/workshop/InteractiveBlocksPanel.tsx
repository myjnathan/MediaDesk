import { useEffect, useState } from "react";
import type {
  StudioInteractiveGalleryView,
  StudioInteractiveKind,
  StudioInteractiveTextView,
} from "../../../shared/ipc-studio-types.ts";
import {
  INTERACTIVE_MAX_SLIDES,
  INTERACTIVE_MIN_SLIDES,
} from "../../../shared/ipc-studio-interactive-types.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { useWechatInteractiveStore } from "../../stores/wechat-interactive-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const KIND_OPTIONS: Array<{ value: StudioInteractiveKind; label: string; hint: string }> = [
  { value: "gallery", label: "滑动图集", hint: "2–9 张素材横向滑动，可带图注" },
  { value: "reveal", label: "点击展开", hint: "标题栏点击后展开隐藏正文" },
  { value: "popup", label: "点击弹窗", hint: "点击后在卡片中弹出一段内容" },
];

function GalleryPreview({ block }: { block: StudioInteractiveGalleryView }) {
  return (
    <div
      className="interactive-preview-gallery"
      data-interactive="slide-gallery"
      data-slides={block.slides.length}
      data-padding={block.padding}
      data-radius={block.radius}
    >
      <div className="interactive-preview-track">
        {block.slides.map((slide, index) => (
          <figure className="interactive-preview-slide" data-slide={index} key={`${slide.assetId}-${index}`}>
            {slide.previewDataUrl.length > 0 ? (
              <img src={slide.previewDataUrl} alt={slide.caption || `图 ${index + 1}`} />
            ) : (
              <div className="interactive-preview-placeholder">{`图 ${index + 1}`}</div>
            )}
            {slide.caption.trim().length > 0 ? (
              <figcaption>{slide.caption}</figcaption>
            ) : null}
          </figure>
        ))}
      </div>
      <div className="interactive-preview-dots" aria-hidden="true">
        {block.slides.map((slide, index) => (
          <span key={`${slide.assetId}-dot-${index}`} className="interactive-preview-dot" />
        ))}
      </div>
    </div>
  );
}

function TextPreview({
  block,
  expanded,
  onToggle,
}: {
  block: StudioInteractiveTextView;
  expanded: boolean;
  onToggle: () => void;
}) {
  if (block.kind === "reveal") {
    return (
      <div className="interactive-preview-reveal" data-interactive="click-reveal">
        <button
          type="button"
          className="interactive-preview-header"
          data-interactive-reveal="true"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {block.title}
        </button>
        <div className="interactive-preview-body" hidden={!expanded}>
          {block.body}
        </div>
      </div>
    );
  }
  return (
    <div className="interactive-preview-popup" data-interactive="tap-popup">
      <button
        type="button"
        className="interactive-preview-header"
        data-interactive-popup="true"
        aria-expanded={expanded}
        onClick={onToggle}
      >
        {block.title}
      </button>
      <div role="dialog" aria-label={block.title} className="interactive-preview-dialog" hidden={!expanded}>
        {block.body}
      </div>
    </div>
  );
}

export function InteractiveBlocksPanel() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const assets = useMediaStore((state) => state.assets);
  const blocks = useWechatInteractiveStore((state) => state.blocks);
  const selected = useWechatInteractiveStore((state) => state.selected);
  const kind = useWechatInteractiveStore((state) => state.kind);
  const title = useWechatInteractiveStore((state) => state.title);
  const body = useWechatInteractiveStore((state) => state.body);
  const saving = useWechatInteractiveStore((state) => state.saving);
  const load = useWechatInteractiveStore((state) => state.load);
  const toggleAsset = useWechatInteractiveStore((state) => state.toggleAsset);
  const setKind = useWechatInteractiveStore((state) => state.setKind);
  const setTitle = useWechatInteractiveStore((state) => state.setTitle);
  const setBody = useWechatInteractiveStore((state) => state.setBody);
  const addBlock = useWechatInteractiveStore((state) => state.addBlock);
  const removeBlock = useWechatInteractiveStore((state) => state.removeBlock);

  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  useEffect(() => {
    void useMediaStore.getState().refresh();
  }, []);

  useEffect(() => {
    void load(selectedDraftId).then(() => {
      void useStudioStore.getState().renderWechat();
    });
  }, [selectedDraftId, load]);

  const active = KIND_OPTIONS.find((option) => option.value === kind) ?? KIND_OPTIONS[0]!;
  const selectedHint =
    kind === "gallery"
      ? `已选 ${selected.length} / ${INTERACTIVE_MAX_SLIDES} 张（至少 ${INTERACTIVE_MIN_SLIDES} 张）`
      : active.hint;

  function toggle(index: number): void {
    setExpanded((current) => ({ ...current, [index]: !current[index] }));
  }

  async function handleAdd(): Promise<void> {
    await addBlock();
    void useStudioStore.getState().renderWechat();
  }

  async function handleRemove(index: number): Promise<void> {
    await removeBlock(index);
    void useStudioStore.getState().renderWechat();
  }

  return (
    <div className="interactive-panel" id="interactive-panel">
      <div className="studio-subhead">
        <h4>互动组件</h4>
        <span className="section-hint">脚本无关的滑动图集与点击展开/弹窗，随草稿保存后附加到公众号正文。</span>
      </div>

      <div className="interactive-controls">
        <label className="field-inline" htmlFor="interactive-kind">
          类型
          <select
            id="interactive-kind"
            className="select"
            value={kind}
            onChange={(event) => setKind(event.target.value as StudioInteractiveKind)}
          >
            {KIND_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <span className="interactive-hint">{selectedHint}</span>
      </div>

      {kind === "gallery" ? (
        <div className="interactive-picker">
          {assets.length === 0 ? (
            <p className="empty-line">素材库为空，请先在素材库导入图片。</p>
          ) : (
            <ul className="interactive-asset-list" id="interactive-asset-list">
              {assets.map((asset) => {
                const picked = selected.includes(asset.id);
                return (
                  <li key={asset.id}>
                    <button
                      type="button"
                      className={picked ? "interactive-asset selected" : "interactive-asset"}
                      data-interactive-asset={asset.id}
                      aria-pressed={picked}
                      title={asset.fileName}
                      onClick={() => toggleAsset(asset.id)}
                    >
                      <img src={asset.fileUrl} alt={asset.alt} loading="lazy" />
                      <span className="interactive-asset-caption">{asset.fileName}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : (
        <div className="interactive-fields">
          <label className="field-block" htmlFor="interactive-title">
            标题
            <input
              id="interactive-title"
              className="text-input"
              value={title}
              placeholder="例如：点击展开完整清单"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="field-block" htmlFor="interactive-body">
            隐藏内容
            <textarea
              id="interactive-body"
              className="text-area"
              value={body}
              placeholder="点击后显示的内容，可换行。"
              onChange={(event) => setBody(event.target.value)}
            />
          </label>
        </div>
      )}

      <div className="button-row">
        <button
          id="btn-interactive-add"
          type="button"
          className="btn small primary"
          disabled={saving}
          onClick={() => void handleAdd()}
        >
          添加组件
        </button>
      </div>

      <div id="interactive-preview" className="interactive-preview" aria-busy={saving}>
        {blocks.length === 0 ? (
          <p className="empty-line">尚未添加互动组件。</p>
        ) : (
          blocks.map((block, index) => (
            <div className="interactive-preview-block" data-interactive-block={index} key={index}>
              <div className="interactive-preview-block-head">
                <span className="interactive-preview-label">
                  {KIND_OPTIONS.find((option) => option.value === block.kind)?.label ?? block.kind}
                </span>
                <button
                  type="button"
                  className="btn small ghost"
                  data-interactive-remove={index}
                  onClick={() => void handleRemove(index)}
                >
                  移除
                </button>
              </div>
              {block.kind === "gallery" ? (
                <GalleryPreview block={block} />
              ) : (
                <TextPreview
                  block={block}
                  expanded={Boolean(expanded[index])}
                  onToggle={() => toggle(index)}
                />
              )}
            </div>
          ))
        )}
      </div>

      <StatusLine id="interactive-status" />
    </div>
  );
}
