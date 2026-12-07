import { useCodeCardStore } from "../../stores/code-card-store.ts";
import type { CodeCardRatio, CodeLanguage } from "../../../shared/ipc-studio-types.ts";
import {
  CODE_CARD_PADDING_PRESETS,
  CODE_CARD_RATIOS,
  CODE_LANGUAGES,
  CODE_LANGUAGE_LABELS,
} from "../../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import { StatusLine } from "../StatusLine.tsx";

const MAX_PREVIEW_WIDTH = 420;
const MAX_PREVIEW_HEIGHT = 380;
const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};
const PADDING_LABELS: Record<keyof typeof CODE_CARD_PADDING_PRESETS, string> = {
  compact: "紧凑",
  regular: "标准",
  roomy: "宽松",
};

export function CodeCardPanel() {
  const open = useCodeCardStore((state) => state.open);
  const language = useCodeCardStore((state) => state.language);
  const ratio = useCodeCardStore((state) => state.ratio);
  const theme = useCodeCardStore((state) => state.theme);
  const padding = useCodeCardStore((state) => state.padding);
  const lineNumbers = useCodeCardStore((state) => state.lineNumbers);
  const filename = useCodeCardStore((state) => state.filename);
  const windowChrome = useCodeCardStore((state) => state.windowChrome);
  const preview = useCodeCardStore((state) => state.preview);
  const saving = useCodeCardStore((state) => state.saving);
  const setLanguage = useCodeCardStore((state) => state.setLanguage);
  const setRatio = useCodeCardStore((state) => state.setRatio);
  const setTheme = useCodeCardStore((state) => state.setTheme);
  const setPadding = useCodeCardStore((state) => state.setPadding);
  const setLineNumbers = useCodeCardStore((state) => state.setLineNumbers);
  const setFilename = useCodeCardStore((state) => state.setFilename);
  const setWindowChrome = useCodeCardStore((state) => state.setWindowChrome);
  const close = useCodeCardStore((state) => state.close);
  const save = useCodeCardStore((state) => state.save);

  if (!open) return null;

  const scale = preview
    ? Math.min(1, MAX_PREVIEW_WIDTH / preview.width, MAX_PREVIEW_HEIGHT / preview.height)
    : 1;
  const frameWidth = preview ? Math.round(preview.width * scale) : 0;
  const frameHeight = preview ? Math.round(preview.height * scale) : 0;
  const frameStyle = preview
    ? { width: `${frameWidth}px`, height: `${frameHeight}px` }
    : undefined;
  const previewStyle = preview
    ? {
        width: `${preview.width}px`,
        height: `${preview.height}px`,
        padding: `${preview.padding}px`,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
      }
    : undefined;
  const chromeStyle = preview ? { height: `${preview.headerHeight}px` } : undefined;
  const codeStyle = preview
    ? {
        fontSize: `${preview.fontSize}px`,
        lineHeight: `${preview.lineHeight}px`,
      }
    : undefined;

  const exportPng = (): void => {
    if (!preview?.pngDataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = preview.pngDataUrl;
    anchor.download = `code-${preview.language}-${preview.width}x${preview.height}.png`;
    anchor.click();
  };

  return (
    <section className="code-card-panel" id="code-card-panel">
      <div className="section-head">
        <div>
          <h3>代码卡片</h3>
          <p className="section-hint" id="code-card-hint">
            {`${CODE_LANGUAGE_LABELS[language]} · ${CODE_CARD_RATIOS[ratio].label}`}
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-code-card-save"
            type="button"
            className="btn small primary"
            disabled={!preview || saving}
            onClick={() => void save()}
          >
            保存到素材库
          </button>
          <button
            id="btn-code-card-export"
            type="button"
            className="btn small"
            disabled={!preview?.pngDataUrl}
            onClick={exportPng}
          >
            导出 PNG
          </button>
          <button
            id="btn-code-card-close"
            type="button"
            className="btn small ghost"
            onClick={close}
          >
            关闭
          </button>
        </div>
      </div>

      <div className="code-card-controls">
        <div className="code-card-control">
          <label className="code-card-field" htmlFor="code-card-language">
            <span className="code-card-control-label">语言</span>
            <select
              id="code-card-language"
              className="text-input"
              value={language}
              onChange={(event) => setLanguage(event.target.value as CodeLanguage)}
            >
              {CODE_LANGUAGES.map((value) => (
                <option key={value} value={value}>
                  {CODE_LANGUAGE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <label className="code-card-field" htmlFor="code-card-theme">
            <span className="code-card-control-label">主题</span>
            <select
              id="code-card-theme"
              className="text-input"
              value={theme}
              onChange={(event) => setTheme(event.target.value as StudioTheme)}
            >
              {(Object.keys(THEME_LABELS) as StudioTheme[]).map((value) => (
                <option key={value} value={value}>
                  {THEME_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="code-card-control">
          <span className="code-card-control-label">宽度</span>
          <div className="code-card-option-row">
            {(Object.keys(CODE_CARD_RATIOS) as CodeCardRatio[]).map((key) => (
              <button
                key={key}
                id={`code-card-ratio-${key}`}
                type="button"
                className="btn small"
                data-ratio={key}
                aria-pressed={ratio === key}
                onClick={() => setRatio(key)}
              >
                {CODE_CARD_RATIOS[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="code-card-control">
          <label className="code-card-field" htmlFor="code-card-padding">
            <span className="code-card-control-label">留白</span>
            <select
              id="code-card-padding"
              className="text-input"
              value={String(padding)}
              onChange={(event) => setPadding(Number(event.target.value))}
            >
              {Object.entries(CODE_CARD_PADDING_PRESETS).map(([key, value]) => (
                <option key={key} value={String(value)}>
                  {PADDING_LABELS[key as keyof typeof CODE_CARD_PADDING_PRESETS]}
                </option>
              ))}
            </select>
          </label>
          <label className="code-card-field" htmlFor="code-card-filename">
            <span className="code-card-control-label">文件名</span>
            <input
              id="code-card-filename"
              className="text-input"
              placeholder="app.ts（可选）"
              value={filename}
              onChange={(event) => setFilename(event.target.value)}
            />
          </label>
        </div>

        <div className="code-card-control">
          <span className="code-card-control-label">窗口</span>
          <label className="code-card-check" htmlFor="code-card-line-numbers">
            <input
              id="code-card-line-numbers"
              type="checkbox"
              checked={lineNumbers}
              onChange={(event) => setLineNumbers(event.target.checked)}
            />
            <span>行号</span>
          </label>
          <label className="code-card-check" htmlFor="code-card-window-chrome">
            <input
              id="code-card-window-chrome"
              type="checkbox"
              checked={windowChrome}
              onChange={(event) => setWindowChrome(event.target.checked)}
            />
            <span>macOS 窗口</span>
          </label>
        </div>
      </div>

      <div className="code-card-stage">
        {preview ? (
          <>
            <div
              id="code-card-preview-frame"
              className="code-card-preview-frame"
              style={frameStyle}
            >
              <div
                id="code-card-preview"
                className={`code-card-preview studio-theme-${preview.theme}`}
                data-width={preview.width}
                data-height={preview.height}
                data-language={preview.language}
                data-ratio={preview.ratio}
                data-line-count={preview.lineCount}
                data-line-numbers={String(preview.lineNumbers)}
                style={previewStyle}
              >
                <div className="code-card-preview-window">
                  {preview.windowChrome || preview.filename.length > 0 ? (
                    <header
                      className="code-card-preview-chrome"
                      style={chromeStyle}
                    >
                      {preview.windowChrome ? (
                        <span className="code-card-preview-dots" aria-hidden="true">
                          <span className="code-card-preview-dot code-card-preview-dot--accent" />
                          <span className="code-card-preview-dot" />
                          <span className="code-card-preview-dot" />
                        </span>
                      ) : null}
                      {preview.filename.length > 0 ? (
                        <span
                          id="code-card-preview-filename"
                          className="code-card-preview-filename"
                        >
                          {preview.filename}
                        </span>
                      ) : null}
                    </header>
                  ) : null}
                  <div
                    className="code-card-preview-code"
                    style={codeStyle}
                  >
                    {preview.lines.map((line, index) => (
                      <div className="code-card-preview-line" key={index}>
                        {preview.lineNumbers ? (
                          <span className="code-card-preview-gutter">{index + 1}</span>
                        ) : null}
                        <span className="code-card-preview-tokens">
                          {line.tokens.map((token, tokenIndex) => (
                            <span
                              key={tokenIndex}
                              className={`code-token code-token-${token.kind}`}
                            >
                              {token.text}
                            </span>
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <span id="code-card-preview-size" className="code-card-size">
              {`${preview.width}×${preview.height}`}
            </span>
          </>
        ) : (
          <p className="empty-line">正在生成代码卡片…</p>
        )}
      </div>
      <StatusLine id="code-card-status" />
    </section>
  );
}
