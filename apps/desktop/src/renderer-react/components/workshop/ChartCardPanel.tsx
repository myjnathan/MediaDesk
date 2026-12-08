import { useChartCardStore } from "../../stores/chart-card-store.ts";
import type { ChartRatio, ChartType } from "../../../shared/ipc-studio-types.ts";
import { CHART_RATIOS, CHART_TYPES, CHART_TYPE_LABELS } from "../../../shared/ipc-studio-types.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import { StatusLine } from "../StatusLine.tsx";
import { ChartCardPreview } from "./ChartCardPreview.tsx";

const MAX_PREVIEW_WIDTH = 420;
const MAX_PREVIEW_HEIGHT = 460;
const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};

export function ChartCardPanel() {
  const open = useChartCardStore((state) => state.open);
  const data = useChartCardStore((state) => state.data);
  const chartType = useChartCardStore((state) => state.chartType);
  const ratio = useChartCardStore((state) => state.ratio);
  const theme = useChartCardStore((state) => state.theme);
  const title = useChartCardStore((state) => state.title);
  const subtitle = useChartCardStore((state) => state.subtitle);
  const source = useChartCardStore((state) => state.source);
  const thousands = useChartCardStore((state) => state.thousands);
  const percent = useChartCardStore((state) => state.percent);
  const unit = useChartCardStore((state) => state.unit);
  const preview = useChartCardStore((state) => state.preview);
  const saving = useChartCardStore((state) => state.saving);
  const setData = useChartCardStore((state) => state.setData);
  const setChartType = useChartCardStore((state) => state.setChartType);
  const setRatio = useChartCardStore((state) => state.setRatio);
  const setTheme = useChartCardStore((state) => state.setTheme);
  const setTitle = useChartCardStore((state) => state.setTitle);
  const setSubtitle = useChartCardStore((state) => state.setSubtitle);
  const setSource = useChartCardStore((state) => state.setSource);
  const setThousands = useChartCardStore((state) => state.setThousands);
  const setPercent = useChartCardStore((state) => state.setPercent);
  const setUnit = useChartCardStore((state) => state.setUnit);
  const close = useChartCardStore((state) => state.close);
  const save = useChartCardStore((state) => state.save);

  if (!open) return null;

  const scale = preview
    ? Math.min(1, MAX_PREVIEW_WIDTH / preview.width, MAX_PREVIEW_HEIGHT / preview.height)
    : 1;
  const frameStyle = preview
    ? { width: `${Math.round(preview.width * scale)}px`, height: `${Math.round(preview.height * scale)}px` }
    : undefined;
  const outputStyle = preview
    ? {
        width: `${preview.width}px`,
        height: `${preview.height}px`,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
      }
    : undefined;

  const exportPng = (): void => {
    if (!preview?.pngDataUrl) return;
    const anchor = document.createElement("a");
    anchor.href = preview.pngDataUrl;
    anchor.download = `chart-${preview.chartType}-${preview.width}x${preview.height}.png`;
    anchor.click();
  };

  return (
    <section className="chart-card-panel" id="chart-card-panel">
      <div className="section-head">
        <div>
          <h3>数据图表</h3>
          <p className="section-hint" id="chart-card-hint">
            {`${CHART_TYPE_LABELS[chartType]} · ${CHART_RATIOS[ratio].label}`}
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-chart-card-save"
            type="button"
            className="btn small primary"
            disabled={!preview || saving}
            onClick={() => void save()}
          >
            保存到素材库
          </button>
          <button
            id="btn-chart-card-export"
            type="button"
            className="btn small"
            disabled={!preview?.pngDataUrl}
            onClick={exportPng}
          >
            导出 PNG
          </button>
          <button id="btn-chart-card-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="chart-card-controls">
        <label className="chart-card-field" htmlFor="chart-data">
          <span className="chart-card-control-label">数据（CSV 或 Markdown 表格）</span>
          <textarea
            id="chart-data"
            className="text-area chart-card-data"
            value={data}
            onChange={(event) => setData(event.target.value)}
            spellCheck={false}
          />
        </label>

        <div className="chart-card-control">
          <span className="chart-card-control-label">图表类型</span>
          <div className="chart-card-option-row">
            {CHART_TYPES.map((value) => (
              <button
                key={value}
                id={`chart-type-${value}`}
                type="button"
                className="btn small"
                data-chart-type={value}
                aria-pressed={chartType === value}
                onClick={() => setChartType(value as ChartType)}
              >
                {CHART_TYPE_LABELS[value]}
              </button>
            ))}
          </div>
        </div>

        <div className="chart-card-control">
          <span className="chart-card-control-label">画布</span>
          <div className="chart-card-option-row">
            {(Object.keys(CHART_RATIOS) as ChartRatio[]).map((key) => (
              <button
                key={key}
                id={`chart-ratio-${key}`}
                type="button"
                className="btn small"
                data-ratio={key}
                aria-pressed={ratio === key}
                onClick={() => setRatio(key)}
              >
                {CHART_RATIOS[key].label}
              </button>
            ))}
          </div>
        </div>

        <div className="chart-card-control">
          <label className="chart-card-field" htmlFor="chart-theme">
            <span className="chart-card-control-label">主题</span>
            <select
              id="chart-theme"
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
          <label className="chart-card-field" htmlFor="chart-unit">
            <span className="chart-card-control-label">单位</span>
            <input
              id="chart-unit"
              className="text-input"
              placeholder="万 / % / 次"
              value={unit}
              onChange={(event) => setUnit(event.target.value)}
            />
          </label>
        </div>

        <div className="chart-card-control">
          <label className="chart-card-field" htmlFor="chart-title">
            <span className="chart-card-control-label">标题</span>
            <input
              id="chart-title"
              className="text-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="chart-card-field" htmlFor="chart-subtitle">
            <span className="chart-card-control-label">副标题</span>
            <input
              id="chart-subtitle"
              className="text-input"
              value={subtitle}
              onChange={(event) => setSubtitle(event.target.value)}
            />
          </label>
          <label className="chart-card-field" htmlFor="chart-source">
            <span className="chart-card-control-label">来源</span>
            <input
              id="chart-source"
              className="text-input"
              placeholder="数据来源：后台统计（可选）"
              value={source}
              onChange={(event) => setSource(event.target.value)}
            />
          </label>
        </div>

        <div className="chart-card-control">
          <span className="chart-card-control-label">数值格式</span>
          <label className="chart-card-check" htmlFor="chart-thousands">
            <input
              id="chart-thousands"
              type="checkbox"
              checked={thousands}
              onChange={(event) => setThousands(event.target.checked)}
            />
            <span>千分位</span>
          </label>
          <label className="chart-card-check" htmlFor="chart-percent">
            <input
              id="chart-percent"
              type="checkbox"
              checked={percent}
              onChange={(event) => setPercent(event.target.checked)}
            />
            <span>百分比</span>
          </label>
        </div>
      </div>

      <div className="chart-card-stage">
        {preview ? (
          <>
            <div id="chart-card-preview-frame" className="chart-card-preview-frame" style={frameStyle}>
              <div
                id="chart-output"
                className={`chart-card-preview studio-theme-${preview.theme}`}
                data-width={preview.width}
                data-height={preview.height}
                data-chart-type={preview.chartType}
                data-ratio={preview.ratio}
                style={outputStyle}
              >
                <ChartCardPreview card={preview} />
              </div>
            </div>
            <span id="chart-card-preview-size" className="chart-card-size">
              {`${preview.width}×${preview.height}`}
            </span>
          </>
        ) : (
          <p className="empty-line">正在生成数据图表…</p>
        )}
      </div>
      <StatusLine id="chart-card-status" />
    </section>
  );
}
