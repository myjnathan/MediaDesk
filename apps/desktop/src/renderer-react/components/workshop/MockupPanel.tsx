import { useMediaStore } from "../../stores/media-store.ts";
import { useMockupStore } from "../../stores/mockup-store.ts";
import type {
  MockupBackground,
  MockupCanvas,
  MockupFrame,
} from "../../../shared/ipc-studio-types.ts";
import {
  MOCKUP_BACKGROUNDS,
  MOCKUP_CANVASES,
  MOCKUP_FRAMES,
  MOCKUP_PADDING_BOUNDS,
  MOCKUP_RADIUS_BOUNDS,
  MOCKUP_SHADOW_BOUNDS,
  MOCKUP_TILT_BOUNDS,
} from "../../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import { StatusLine } from "../StatusLine.tsx";
import { MockupPreview } from "./MockupPreview.tsx";

const FRAME_KEYS = Object.keys(MOCKUP_FRAMES) as MockupFrame[];
const CANVAS_KEYS = Object.keys(MOCKUP_CANVASES) as MockupCanvas[];
const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};
const BACKGROUND_LABELS: Record<MockupBackground, string> = {
  gradient: "主题渐变",
  solid: "主题纯色",
};

export function MockupPanel() {
  const open = useMockupStore((state) => state.open);
  const assetId = useMockupStore((state) => state.assetId);
  const frame = useMockupStore((state) => state.frame);
  const canvas = useMockupStore((state) => state.canvas);
  const background = useMockupStore((state) => state.background);
  const theme = useMockupStore((state) => state.theme);
  const padding = useMockupStore((state) => state.padding);
  const radius = useMockupStore((state) => state.radius);
  const shadow = useMockupStore((state) => state.shadow);
  const tilt = useMockupStore((state) => state.tilt);
  const focus = useMockupStore((state) => state.focus);
  const url = useMockupStore((state) => state.url);
  const caption = useMockupStore((state) => state.caption);
  const preview = useMockupStore((state) => state.preview);
  const loading = useMockupStore((state) => state.loading);
  const exporting = useMockupStore((state) => state.exporting);
  const saving = useMockupStore((state) => state.saving);
  const assets = useMediaStore((state) => state.assets);
  const selectAsset = useMockupStore((state) => state.selectAsset);
  const setFrame = useMockupStore((state) => state.setFrame);
  const setCanvas = useMockupStore((state) => state.setCanvas);
  const setBackground = useMockupStore((state) => state.setBackground);
  const setTheme = useMockupStore((state) => state.setTheme);
  const setPadding = useMockupStore((state) => state.setPadding);
  const setRadius = useMockupStore((state) => state.setRadius);
  const setShadow = useMockupStore((state) => state.setShadow);
  const setTilt = useMockupStore((state) => state.setTilt);
  const setFocusAxis = useMockupStore((state) => state.setFocusAxis);
  const setUrl = useMockupStore((state) => state.setUrl);
  const setCaption = useMockupStore((state) => state.setCaption);
  const exportPng = useMockupStore((state) => state.exportPng);
  const save = useMockupStore((state) => state.save);
  const close = useMockupStore((state) => state.close);

  if (!open) return null;

  const ready = assetId !== null;

  return (
    <section className="mockup-panel" id="mockup-panel">
      <div className="section-head">
        <div>
          <h3>截图样机</h3>
          <p className="section-hint" id="mockup-hint">
            把素材库截图放进设备外框与平台画布，仅保存到本地素材库。
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-mockup-export"
            type="button"
            className="btn small"
            disabled={!ready || exporting}
            onClick={() => void exportPng()}
          >
            导出 PNG
          </button>
          <button
            id="btn-mockup-save"
            type="button"
            className="btn small primary"
            disabled={!ready || saving}
            onClick={() => void save()}
          >
            保存到素材库
          </button>
          <button id="btn-mockup-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="mockup-controls">
        <label className="mockup-field" htmlFor="mockup-frame">
          <span className="mockup-control-label">外框</span>
          <select
            id="mockup-frame"
            className="text-input"
            value={frame}
            onChange={(event) => setFrame(event.target.value as MockupFrame)}
          >
            {FRAME_KEYS.map((key) => (
              <option key={key} value={key}>
                {MOCKUP_FRAMES[key].label}
              </option>
            ))}
          </select>
        </label>
        <label className="mockup-field" htmlFor="mockup-canvas">
          <span className="mockup-control-label">画布比例</span>
          <select
            id="mockup-canvas"
            className="text-input"
            value={canvas}
            onChange={(event) => setCanvas(event.target.value as MockupCanvas)}
          >
            {CANVAS_KEYS.map((key) => (
              <option key={key} value={key}>
                {MOCKUP_CANVASES[key].label}
              </option>
            ))}
          </select>
        </label>
        <label className="mockup-field" htmlFor="mockup-background">
          <span className="mockup-control-label">背景</span>
          <select
            id="mockup-background"
            className="text-input"
            value={background}
            onChange={(event) => setBackground(event.target.value as MockupBackground)}
          >
            {MOCKUP_BACKGROUNDS.map((key) => (
              <option key={key} value={key}>
                {BACKGROUND_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
        <label className="mockup-field" htmlFor="mockup-theme">
          <span className="mockup-control-label">主题</span>
          <select
            id="mockup-theme"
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
        <label className="mockup-field" htmlFor="mockup-padding">
          <span className="mockup-control-label">{`留白 ${padding}px`}</span>
          <input
            id="mockup-padding"
            type="range"
            min={MOCKUP_PADDING_BOUNDS.min}
            max={MOCKUP_PADDING_BOUNDS.max}
            step={1}
            value={padding}
            onChange={(event) => setPadding(Number(event.target.value))}
          />
        </label>
        <label className="mockup-field" htmlFor="mockup-radius">
          <span className="mockup-control-label">{`圆角 ${radius}px`}</span>
          <input
            id="mockup-radius"
            type="range"
            min={MOCKUP_RADIUS_BOUNDS.min}
            max={MOCKUP_RADIUS_BOUNDS.max}
            step={1}
            value={radius}
            onChange={(event) => setRadius(Number(event.target.value))}
          />
        </label>
        <label className="mockup-field" htmlFor="mockup-shadow">
          <span className="mockup-control-label">{`阴影 ${Math.round(shadow * 100)}%`}</span>
          <input
            id="mockup-shadow"
            type="range"
            min={MOCKUP_SHADOW_BOUNDS.min * 100}
            max={MOCKUP_SHADOW_BOUNDS.max * 100}
            step={1}
            value={Math.round(shadow * 100)}
            onChange={(event) => setShadow(Number(event.target.value))}
          />
        </label>
        <label className="mockup-field" htmlFor="mockup-tilt">
          <span className="mockup-control-label">{`倾斜 ${tilt}°`}</span>
          <input
            id="mockup-tilt"
            type="range"
            min={MOCKUP_TILT_BOUNDS.min}
            max={MOCKUP_TILT_BOUNDS.max}
            step={1}
            value={tilt}
            onChange={(event) => setTilt(Number(event.target.value))}
          />
        </label>
        <label className="mockup-field" htmlFor="mockup-focus-x">
          <span className="mockup-control-label">{`焦点 X ${Math.round(focus.x * 100)}%`}</span>
          <input
            id="mockup-focus-x"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={focus.x}
            onChange={(event) => setFocusAxis("x", Number(event.target.value))}
          />
        </label>
        <label className="mockup-field" htmlFor="mockup-focus-y">
          <span className="mockup-control-label">{`焦点 Y ${Math.round(focus.y * 100)}%`}</span>
          <input
            id="mockup-focus-y"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={focus.y}
            onChange={(event) => setFocusAxis("y", Number(event.target.value))}
          />
        </label>
        <label className="mockup-field mockup-field--wide" htmlFor="mockup-url">
          <span className="mockup-control-label">网址 / 标题</span>
          <input
            id="mockup-url"
            className="text-input"
            placeholder="example.com"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </label>
        <label className="mockup-field mockup-field--wide" htmlFor="mockup-caption">
          <span className="mockup-control-label">图注</span>
          <input
            id="mockup-caption"
            className="text-input"
            placeholder="可选图注"
            value={caption}
            onChange={(event) => setCaption(event.target.value)}
          />
        </label>
      </div>

      <div className="mockup-picker">
        <span className="mockup-control-label">{`素材库（已选 ${assetId ? 1 : 0} 张）`}</span>
        {assets.length === 0 ? (
          <p className="empty-line">素材库为空，请先在素材库导入图片。</p>
        ) : (
          <ul className="mockup-asset-list" id="mockup-asset-list">
            {assets.map((asset) => {
              const active = asset.id === assetId;
              return (
                <li key={asset.id}>
                  <button
                    id={`mockup-asset-${asset.id}`}
                    type="button"
                    className={active ? "mockup-asset selected" : "mockup-asset"}
                    data-mockup-asset={asset.id}
                    aria-pressed={active}
                    title={asset.fileName}
                    onClick={() => selectAsset(asset.id)}
                  >
                    <img src={asset.fileUrl} alt={asset.alt} loading="lazy" />
                    <span className="mockup-asset-caption">{asset.fileName}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mockup-stage" aria-busy={loading}>
        {preview ? (
          <MockupPreview preview={preview} />
        ) : (
          <p className="empty-line">
            {ready ? "正在生成样机预览…" : "从素材库选择一张截图后自动生成样机预览。"}
          </p>
        )}
      </div>

      <StatusLine id="mockup-status" />
    </section>
  );
}
