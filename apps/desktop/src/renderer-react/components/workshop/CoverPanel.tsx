import { useCoverStore } from "../../stores/cover-store.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import type {
  CoverAlign,
  CoverFocus,
  StudioCoverPreview,
} from "../../../shared/ipc-studio-types.ts";
import { COVER_ALIGNS } from "../../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import { StatusLine } from "../StatusLine.tsx";

const ALIGN_LABELS: Record<CoverAlign, string> = {
  left: "左对齐",
  center: "居中",
  right: "右对齐",
};
const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};

function PreviewTile({
  preview,
  focus,
  theme,
}: {
  preview: StudioCoverPreview;
  focus: CoverFocus;
  theme: StudioTheme;
}) {
  return (
    <figure
      id={`cover-preview-${preview.ratio}`}
      className={`cover-preview studio-theme-${theme}`}
      data-ratio={preview.ratio}
      data-width={preview.width}
      data-height={preview.height}
      data-focus-x={focus.x}
      data-focus-y={focus.y}
    >
      <div className="cover-preview-frame">
        {preview.pngDataUrl ? (
          <img
            className="cover-preview-image"
            src={preview.pngDataUrl}
            alt={`公众号封面 ${preview.width}×${preview.height}`}
          />
        ) : (
          <span className="cover-preview-placeholder">预览不可用</span>
        )}
      </div>
      <figcaption className="cover-preview-caption">
        {`${preview.width}×${preview.height}`}
      </figcaption>
    </figure>
  );
}

export function CoverPanel() {
  const open = useCoverStore((state) => state.open);
  const title = useCoverStore((state) => state.title);
  const subtitle = useCoverStore((state) => state.subtitle);
  const align = useCoverStore((state) => state.align);
  const theme = useCoverStore((state) => state.theme);
  const scrimStrength = useCoverStore((state) => state.scrimStrength);
  const focus = useCoverStore((state) => state.focus);
  const baseImageId = useCoverStore((state) => state.baseImageId);
  const preview = useCoverStore((state) => state.preview);
  const loading = useCoverStore((state) => state.loading);
  const saving = useCoverStore((state) => state.saving);
  const assets = useMediaStore((state) => state.assets);
  const setTitle = useCoverStore((state) => state.setTitle);
  const setSubtitle = useCoverStore((state) => state.setSubtitle);
  const setAlign = useCoverStore((state) => state.setAlign);
  const setTheme = useCoverStore((state) => state.setTheme);
  const setScrimStrength = useCoverStore((state) => state.setScrimStrength);
  const setFocusAxis = useCoverStore((state) => state.setFocusAxis);
  const setBaseImageId = useCoverStore((state) => state.setBaseImageId);
  const render = useCoverStore((state) => state.render);
  const save = useCoverStore((state) => state.save);
  const close = useCoverStore((state) => state.close);

  if (!open) return null;

  const hero = preview?.previews.find((item) => item.ratio === "hero") ?? null;
  const renderedFocus = preview?.focus ?? focus;

  return (
    <section className="cover-panel" id="cover-panel">
      <div className="section-head">
        <div>
          <h3>公众号封面</h3>
          <p className="section-hint" id="cover-hint">
            首图 2.35:1 与方形 1:1 成对生成，仅保存到本地素材库。
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-cover-render"
            type="button"
            className="btn small primary"
            disabled={loading}
            onClick={() => void render()}
          >
            生成封面
          </button>
          <button
            id="btn-cover-save"
            type="button"
            className="btn small"
            disabled={!preview || saving}
            onClick={() => void save()}
          >
            保存到素材库
          </button>
          <button id="btn-cover-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="cover-controls">
        <label className="cover-field" htmlFor="cover-title">
          <span className="cover-control-label">主标题</span>
          <input
            id="cover-title"
            className="text-input"
            placeholder="封面主标题"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="cover-field" htmlFor="cover-subtitle">
          <span className="cover-control-label">副标题</span>
          <input
            id="cover-subtitle"
            className="text-input"
            placeholder="副标题（可选）"
            value={subtitle}
            onChange={(event) => setSubtitle(event.target.value)}
          />
        </label>
        <label className="cover-field" htmlFor="cover-base-image">
          <span className="cover-control-label">底图（素材库）</span>
          <select
            id="cover-base-image"
            className="text-input"
            value={baseImageId ?? ""}
            onChange={(event) => setBaseImageId(event.target.value || null)}
          >
            <option value="">主题渐变（无底图）</option>
            {assets.map((asset) => (
              <option key={asset.id} value={asset.id}>
                {asset.fileName}
              </option>
            ))}
          </select>
        </label>
        <label className="cover-field" htmlFor="cover-theme">
          <span className="cover-control-label">主题</span>
          <select
            id="cover-theme"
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

        <div className="cover-field">
          <span className="cover-control-label">对齐</span>
          <div className="cover-option-row">
            {COVER_ALIGNS.map((value) => (
              <button
                key={value}
                id={`cover-align-${value}`}
                type="button"
                className="btn small"
                data-align={value}
                aria-pressed={align === value}
                onClick={() => setAlign(value)}
              >
                {ALIGN_LABELS[value]}
              </button>
            ))}
          </div>
        </div>

        <label className="cover-field" htmlFor="cover-scrim">
          <span className="cover-control-label">{`遮罩 ${Math.round(scrimStrength * 100)}%`}</span>
          <input
            id="cover-scrim"
            type="range"
            min={0}
            max={0.85}
            step={0.01}
            value={scrimStrength}
            onChange={(event) => setScrimStrength(Number(event.target.value))}
          />
        </label>
        <label className="cover-field" htmlFor="cover-focus-x">
          <span className="cover-control-label">{`焦点 X ${Math.round(focus.x * 100)}%`}</span>
          <input
            id="cover-focus-x"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={focus.x}
            onChange={(event) => setFocusAxis("x", Number(event.target.value))}
          />
        </label>
        <label className="cover-field" htmlFor="cover-focus-y">
          <span className="cover-control-label">{`焦点 Y ${Math.round(focus.y * 100)}%`}</span>
          <input
            id="cover-focus-y"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={focus.y}
            onChange={(event) => setFocusAxis("y", Number(event.target.value))}
          />
        </label>
      </div>

      <div className="cover-stage">
        {preview ? (
          preview.previews.map((item) => (
            <PreviewTile key={item.ratio} preview={item} focus={renderedFocus} theme={theme} />
          ))
        ) : (
          <p className="empty-line">输入标题后点击“生成封面”预览两种比例。</p>
        )}
      </div>

      {hero ? (
        <div className="cover-feed-mock" id="cover-feed-mock">
          <span className="cover-control-label">微信信息流卡片预览</span>
          <div className="cover-feed-card">
            {hero.pngDataUrl ? (
              <img className="cover-feed-image" src={hero.pngDataUrl} alt="" />
            ) : (
              <span className="cover-feed-image cover-feed-image--fallback" aria-hidden="true" />
            )}
            <div className="cover-feed-copy">
              <strong className="cover-feed-title">{title}</strong>
              {subtitle.trim().length > 0 ? (
                <span className="cover-feed-subtitle">{subtitle}</span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <StatusLine id="cover-status" />
    </section>
  );
}
