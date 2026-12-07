import { useCollageStore } from "../../stores/collage-store.ts";
import type { CollageImageDraft } from "../../stores/collage-store.ts";
import type { CSSProperties } from "react";
import { useMediaStore } from "../../stores/media-store.ts";
import type {
  CollageCanvasRatio,
  CollageFit,
  CollagePreset,
  StudioCollageCellView,
  StudioCollageRenderResponse,
} from "../../../shared/ipc-studio-types.ts";
import {
  COLLAGE_CANVAS_RATIOS,
  COLLAGE_GUTTER_BOUNDS,
  COLLAGE_MAX_IMAGES,
  COLLAGE_PADDING_BOUNDS,
  COLLAGE_PRESETS,
} from "../../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import type { MediaAssetView } from "../../../shared/ipc-contract.ts";
import { StatusLine } from "../StatusLine.tsx";

const PRESET_KEYS = Object.keys(COLLAGE_PRESETS) as CollagePreset[];
const CANVAS_KEYS = Object.keys(COLLAGE_CANVAS_RATIOS) as CollageCanvasRatio[];
const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};
const FIT_LABELS: Record<CollageFit, string> = {
  cover: "裁剪填满",
  contain: "完整留白",
};

function percent(value: number, total: number): string {
  return `${(value / total) * 100}%`;
}

function PreviewCell({
  cell,
  preview,
}: {
  cell: StudioCollageCellView;
  preview: StudioCollageRenderResponse;
}) {
  const position =
    cell.fit === "cover"
      ? `${Math.round(cell.focus.x * 100)}% ${Math.round(cell.focus.y * 100)}%`
      : "center";
  const style: CSSProperties = {
    left: percent(cell.x, preview.width),
    top: percent(cell.y, preview.height),
    width: percent(cell.width, preview.width),
    height: percent(cell.height, preview.height),
    backgroundImage: `url("${cell.previewDataUrl}")`,
    backgroundSize: cell.fit === "cover" ? "cover" : "contain",
    backgroundPosition: position,
    backgroundRepeat: "no-repeat",
  };
  return (
    <div
      id={`collage-cell-${cell.index}`}
      className="collage-preview-cell"
      data-cell-index={cell.index}
      data-fit={cell.fit}
      data-focus-x={cell.focus.x}
      data-focus-y={cell.focus.y}
      style={style}
    >
      {cell.caption.trim().length > 0 ? (
        <span className="collage-preview-caption">{cell.caption}</span>
      ) : null}
    </div>
  );
}

function ImageControls({
  image,
  index,
  asset,
}: {
  image: CollageImageDraft;
  index: number;
  asset: MediaAssetView | undefined;
}) {
  const setCellFit = useCollageStore((state) => state.setCellFit);
  const setCellFocus = useCollageStore((state) => state.setCellFocus);
  const setCellCaption = useCollageStore((state) => state.setCellCaption);
  return (
    <div className="collage-cell-controls" data-collage-cell-controls={index}>
      <span className="collage-asset-name" title={asset?.fileName}>
        {`${index + 1}. ${asset?.fileName ?? image.assetId.slice(0, 8)}`}
      </span>
      <label className="collage-field" htmlFor={`collage-fit-${index}`}>
        <span className="collage-control-label">填充</span>
        <select
          id={`collage-fit-${index}`}
          className="text-input"
          value={image.fit}
          onChange={(event) => setCellFit(index, event.target.value as CollageFit)}
        >
          {(Object.keys(FIT_LABELS) as CollageFit[]).map((fit) => (
            <option key={fit} value={fit}>
              {FIT_LABELS[fit]}
            </option>
          ))}
        </select>
      </label>
      <label className="collage-field" htmlFor={`collage-focus-x-${index}`}>
        <span className="collage-control-label">{`焦点 X ${Math.round(image.focus.x * 100)}%`}</span>
        <input
          id={`collage-focus-x-${index}`}
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={image.focus.x}
          disabled={image.fit === "contain"}
          onChange={(event) => setCellFocus(index, "x", Number(event.target.value))}
        />
      </label>
      <label className="collage-field" htmlFor={`collage-focus-y-${index}`}>
        <span className="collage-control-label">{`焦点 Y ${Math.round(image.focus.y * 100)}%`}</span>
        <input
          id={`collage-focus-y-${index}`}
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={image.focus.y}
          disabled={image.fit === "contain"}
          onChange={(event) => setCellFocus(index, "y", Number(event.target.value))}
        />
      </label>
      <label className="collage-field" htmlFor={`collage-caption-${index}`}>
        <span className="collage-control-label">图注</span>
        <input
          id={`collage-caption-${index}`}
          className="text-input"
          placeholder="可选图注"
          value={image.caption}
          onChange={(event) => setCellCaption(index, event.target.value)}
        />
      </label>
    </div>
  );
}

export function CollagePanel() {
  const open = useCollageStore((state) => state.open);
  const images = useCollageStore((state) => state.images);
  const preset = useCollageStore((state) => state.preset);
  const canvasRatio = useCollageStore((state) => state.canvasRatio);
  const gutter = useCollageStore((state) => state.gutter);
  const padding = useCollageStore((state) => state.padding);
  const theme = useCollageStore((state) => state.theme);
  const preview = useCollageStore((state) => state.preview);
  const loading = useCollageStore((state) => state.loading);
  const exporting = useCollageStore((state) => state.exporting);
  const saving = useCollageStore((state) => state.saving);
  const assets = useMediaStore((state) => state.assets);
  const toggleImage = useCollageStore((state) => state.toggleImage);
  const setPreset = useCollageStore((state) => state.setPreset);
  const setCanvasRatio = useCollageStore((state) => state.setCanvasRatio);
  const setGutter = useCollageStore((state) => state.setGutter);
  const setPadding = useCollageStore((state) => state.setPadding);
  const setTheme = useCollageStore((state) => state.setTheme);
  const exportPng = useCollageStore((state) => state.exportPng);
  const save = useCollageStore((state) => state.save);
  const close = useCollageStore((state) => state.close);

  if (!open) return null;

  const selectedIds = new Set(images.map((image) => image.assetId));
  const ready = images.length >= 2;
  const previewStyle: CSSProperties | undefined = preview
    ? { aspectRatio: `${preview.width} / ${preview.height}` }
    : undefined;

  return (
    <section className="collage-panel" id="collage-panel">
      <div className="section-head">
        <div>
          <h3>图文拼版</h3>
          <p className="section-hint" id="collage-hint">
            {`从素材库选择 2–${COLLAGE_MAX_IMAGES} 张图片拼成网格，仅保存到本地素材库。`}
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-collage-export"
            type="button"
            className="btn small"
            disabled={!ready || exporting}
            onClick={() => void exportPng()}
          >
            导出 PNG
          </button>
          <button
            id="btn-collage-save"
            type="button"
            className="btn small primary"
            disabled={!ready || saving}
            onClick={() => void save()}
          >
            保存到素材库
          </button>
          <button id="btn-collage-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="collage-controls">
        <div className="collage-field">
          <span className="collage-control-label">版式</span>
          <div className="collage-option-row">
            {PRESET_KEYS.map((key) => (
              <button
                key={key}
                id={`collage-preset-${key}`}
                type="button"
                className="btn small"
                data-preset={key}
                aria-pressed={preset === key}
                onClick={() => setPreset(key)}
              >
                {COLLAGE_PRESETS[key].label}
              </button>
            ))}
          </div>
        </div>
        <label className="collage-field" htmlFor="collage-canvas">
          <span className="collage-control-label">画布比例</span>
          <select
            id="collage-canvas"
            className="text-input"
            value={canvasRatio}
            onChange={(event) => setCanvasRatio(event.target.value as CollageCanvasRatio)}
          >
            {CANVAS_KEYS.map((key) => (
              <option key={key} value={key}>
                {COLLAGE_CANVAS_RATIOS[key].label}
              </option>
            ))}
          </select>
        </label>
        <label className="collage-field" htmlFor="collage-gutter">
          <span className="collage-control-label">{`间距 ${gutter}px`}</span>
          <input
            id="collage-gutter"
            type="range"
            min={COLLAGE_GUTTER_BOUNDS.min}
            max={COLLAGE_GUTTER_BOUNDS.max}
            step={1}
            value={gutter}
            onChange={(event) => setGutter(Number(event.target.value))}
          />
        </label>
        <label className="collage-field" htmlFor="collage-padding">
          <span className="collage-control-label">{`留白 ${padding}px`}</span>
          <input
            id="collage-padding"
            type="range"
            min={COLLAGE_PADDING_BOUNDS.min}
            max={COLLAGE_PADDING_BOUNDS.max}
            step={1}
            value={padding}
            onChange={(event) => setPadding(Number(event.target.value))}
          />
        </label>
        <label className="collage-field" htmlFor="collage-theme">
          <span className="collage-control-label">主题</span>
          <select
            id="collage-theme"
            className="text-input"
            value={theme}
            onChange={(event) => setTheme(event.target.value as StudioTheme)}
          >
            {(Object.keys(THEME_LABELS) as StudioTheme[]).map((key) => (
              <option key={key} value={key}>
                {THEME_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="collage-picker">
        <span className="collage-control-label">{`素材库（已选 ${images.length} 张）`}</span>
        {assets.length === 0 ? (
          <p className="empty-line">素材库为空，请先在素材库导入图片。</p>
        ) : (
          <ul className="collage-asset-list" id="collage-asset-list">
            {assets.map((asset) => {
              const active = selectedIds.has(asset.id);
              return (
                <li key={asset.id}>
                  <button
                    id={`collage-asset-${asset.id}`}
                    type="button"
                    className={active ? "collage-asset selected" : "collage-asset"}
                    data-collage-asset={asset.id}
                    aria-pressed={active}
                    title={asset.fileName}
                    onClick={() => toggleImage(asset.id)}
                  >
                    <img src={asset.fileUrl} alt={asset.alt} loading="lazy" />
                    <span className="collage-asset-caption">{asset.fileName}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {images.length > 0 ? (
        <div className="collage-image-controls">
          {images.map((image, index) => (
            <ImageControls
              key={image.assetId}
              image={image}
              index={index}
              asset={assets.find((asset) => asset.id === image.assetId)}
            />
          ))}
        </div>
      ) : null}

      <div className="collage-stage" aria-busy={loading}>
        {preview ? (
          <figure
            id="collage-preview"
            className={`collage-preview studio-theme-${preview.theme}`}
            data-preset={preview.preset}
            data-canvas={preview.canvasRatio}
            data-width={preview.width}
            data-height={preview.height}
            data-columns={preview.columns}
            data-rows={preview.rows}
            data-gutter={preview.gutter}
            data-padding={preview.padding}
            data-cells={preview.cells.length}
            data-theme={preview.theme}
            style={previewStyle}
          >
            {preview.cells.map((cell) => (
              <PreviewCell key={cell.index} cell={cell} preview={preview} />
            ))}
          </figure>
        ) : (
          <p className="empty-line">选择 2 张以上图片后自动生成拼版预览。</p>
        )}
      </div>

      <StatusLine id="collage-status" />
    </section>
  );
}
