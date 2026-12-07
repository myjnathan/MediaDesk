import { useQuoteCardStore } from "../../stores/quote-card-store.ts";
import type {
  QuoteCardAlign,
  QuoteCardRatio,
} from "../../../shared/ipc-studio-types.ts";
import {
  QUOTE_CARD_ALIGNS,
  QUOTE_CARD_PADDING_PRESETS,
  QUOTE_CARD_RATIOS,
} from "../../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import { StatusLine } from "../StatusLine.tsx";

const PREVIEW_WIDTH = 300;
const ALIGN_LABELS: Record<QuoteCardAlign, string> = {
  left: "左对齐",
  center: "居中",
  right: "右对齐",
};
const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};
const PADDING_LABELS: Record<keyof typeof QUOTE_CARD_PADDING_PRESETS, string> = {
  compact: "紧凑",
  regular: "标准",
  roomy: "宽松",
};

export function QuoteCardPanel() {
  const open = useQuoteCardStore((state) => state.open);
  const text = useQuoteCardStore((state) => state.text);
  const ratio = useQuoteCardStore((state) => state.ratio);
  const align = useQuoteCardStore((state) => state.align);
  const theme = useQuoteCardStore((state) => state.theme);
  const padding = useQuoteCardStore((state) => state.padding);
  const author = useQuoteCardStore((state) => state.author);
  const source = useQuoteCardStore((state) => state.source);
  const preview = useQuoteCardStore((state) => state.preview);
  const saving = useQuoteCardStore((state) => state.saving);
  const setRatio = useQuoteCardStore((state) => state.setRatio);
  const setAlign = useQuoteCardStore((state) => state.setAlign);
  const setTheme = useQuoteCardStore((state) => state.setTheme);
  const setPadding = useQuoteCardStore((state) => state.setPadding);
  const setAuthor = useQuoteCardStore((state) => state.setAuthor);
  const setSource = useQuoteCardStore((state) => state.setSource);
  const close = useQuoteCardStore((state) => state.close);
  const save = useQuoteCardStore((state) => state.save);

  if (!open) return null;

  const scale = preview ? PREVIEW_WIDTH / preview.width : 1;
  const previewStyle = preview
    ? {
        fontSize: `${Math.max(8, Math.round(preview.fontSize * scale))}px`,
        lineHeight: `${Math.max(10, Math.round(preview.lineHeight * scale))}px`,
      }
    : undefined;

  const exportPng = (): void => {
    if (!preview?.pngDataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = preview.pngDataUrl;
    anchor.download = `quote-${preview.ratio}-${preview.width}x${preview.height}.png`;
    anchor.click();
  };

  return (
    <section className="quote-card-panel" id="quote-card-panel">
      <div className="section-head">
        <div>
          <h3>金句卡片</h3>
          <p className="section-hint" id="quote-card-text">
            {text}
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-quote-card-save"
            type="button"
            className="btn small primary"
            disabled={!preview || saving}
            onClick={() => void save()}
          >
            保存到素材库
          </button>
          <button
            id="btn-quote-card-export"
            type="button"
            className="btn small"
            disabled={!preview?.pngDataUrl}
            onClick={exportPng}
          >
            导出 PNG
          </button>
          <button
            id="btn-quote-card-close"
            type="button"
            className="btn small ghost"
            onClick={close}
          >
            关闭
          </button>
        </div>
      </div>

      <div className="quote-card-controls">
        <div className="quote-card-control">
          <span className="quote-card-control-label">比例</span>
          <div className="quote-card-option-row">
            {(Object.keys(QUOTE_CARD_RATIOS) as QuoteCardRatio[]).map((key) => (
              <button
                key={key}
                id={`quote-card-ratio-${key}`}
                type="button"
                className="btn small"
                data-ratio={key}
                aria-pressed={ratio === key}
                onClick={() => setRatio(key)}
              >
                {QUOTE_CARD_RATIOS[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="quote-card-control">
          <span className="quote-card-control-label">对齐</span>
          <div className="quote-card-option-row">
            {QUOTE_CARD_ALIGNS.map((value) => (
              <button
                key={value}
                id={`quote-card-align-${value}`}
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

        <div className="quote-card-control">
          <label className="quote-card-field" htmlFor="quote-card-theme">
            <span className="quote-card-control-label">主题</span>
            <select
              id="quote-card-theme"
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
          <label className="quote-card-field" htmlFor="quote-card-padding">
            <span className="quote-card-control-label">留白</span>
            <select
              id="quote-card-padding"
              className="text-input"
              value={String(padding)}
              onChange={(event) => setPadding(Number(event.target.value))}
            >
              {Object.entries(QUOTE_CARD_PADDING_PRESETS).map(([key, value]) => (
                <option key={key} value={String(value)}>
                  {PADDING_LABELS[key as keyof typeof QUOTE_CARD_PADDING_PRESETS]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="quote-card-control">
          <label className="quote-card-field" htmlFor="quote-card-author">
            <span className="quote-card-control-label">署名</span>
            <input
              id="quote-card-author"
              className="text-input"
              placeholder="作者（可选）"
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
            />
          </label>
          <label className="quote-card-field" htmlFor="quote-card-source">
            <span className="quote-card-control-label">来源</span>
            <input
              id="quote-card-source"
              className="text-input"
              placeholder="出处（可选）"
              value={source}
              onChange={(event) => setSource(event.target.value)}
            />
          </label>
        </div>
      </div>

      <div className="quote-card-stage">
        {preview ? (
          <>
            <div
              id="quote-card-preview"
              className={`quote-card-preview quote-card-preview--${preview.align} quote-card-ratio--${preview.ratio} studio-theme-${preview.theme}`}
              data-width={preview.width}
              data-height={preview.height}
              data-ratio={preview.ratio}
              data-align={preview.align}
            >
              <span className="quote-card-preview-mark" aria-hidden="true">
                “
              </span>
              <p className="quote-card-preview-text" style={previewStyle}>
                {preview.lines.join("\n")}
              </p>
              {preview.attribution.length > 0 ? (
                <footer
                  id="quote-card-preview-attribution"
                  className="quote-card-preview-attribution"
                >
                  {preview.attribution}
                </footer>
              ) : null}
            </div>
            <span id="quote-card-preview-size" className="quote-card-size">
              {`${preview.width}×${preview.height}`}
            </span>
          </>
        ) : (
          <p className="empty-line">正在生成金句卡片…</p>
        )}
      </div>
      <StatusLine id="quote-card-status" />
    </section>
  );
}
