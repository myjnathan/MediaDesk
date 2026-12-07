import type { ChangeEvent } from "react";
import { useBulkCreateStore } from "../../stores/bulk-create-store.ts";
import type { BulkRatio } from "../../../shared/ipc-contract.ts";
import {
  BULK_COLUMN_FIELDS,
  BULK_MAX_ROWS,
  BULK_RATIOS,
} from "../../../shared/ipc-contract.ts";
import type { StudioTheme } from "../../../shared/ipc-contract.ts";
import { StatusLine } from "../StatusLine.tsx";

const THEME_LABELS: Record<StudioTheme, string> = {
  apple: "Apple",
  paper: "纸张",
  ink: "墨色",
};

export function BulkCreatePanel() {
  const open = useBulkCreateStore((state) => state.open);
  const csv = useBulkCreateStore((state) => state.csv);
  const headers = useBulkCreateStore((state) => state.headers);
  const map = useBulkCreateStore((state) => state.map);
  const ratio = useBulkCreateStore((state) => state.ratio);
  const theme = useBulkCreateStore((state) => state.theme);
  const preview = useBulkCreateStore((state) => state.preview);
  const loading = useBulkCreateStore((state) => state.loading);
  const exporting = useBulkCreateStore((state) => state.exporting);
  const lastZipPath = useBulkCreateStore((state) => state.lastZipPath);
  const setCsv = useBulkCreateStore((state) => state.setCsv);
  const setColumn = useBulkCreateStore((state) => state.setColumn);
  const setRatio = useBulkCreateStore((state) => state.setRatio);
  const setTheme = useBulkCreateStore((state) => state.setTheme);
  const runPreview = useBulkCreateStore((state) => state.runPreview);
  const exportZip = useBulkCreateStore((state) => state.exportZip);
  const saveToLibrary = useBulkCreateStore((state) => state.saveToLibrary);
  const close = useBulkCreateStore((state) => state.close);

  if (!open) return null;

  const importFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    if (!file) return;
    setCsv(await file.text());
  };

  return (
    <section className="bulk-create-panel" id="bulk-create-panel">
      <div className="section-head">
        <div>
          <h3>批量卡片</h3>
          <p className="section-hint">
            导入 CSV（或粘贴表格），把 标题 / 正文 / 署名 映射到卡片模板，逐行生成并打包 ZIP。
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-bulk-preview"
            type="button"
            className="btn small primary"
            disabled={loading || csv.trim().length === 0}
            onClick={() => void runPreview()}
          >
            生成预览
          </button>
          <button
            id="btn-bulk-export"
            type="button"
            className="btn small"
            disabled={exporting || !preview}
            onClick={() => void exportZip()}
          >
            导出 ZIP
          </button>
          <button
            id="btn-bulk-library"
            type="button"
            className="btn small"
            disabled={exporting || !preview}
            onClick={() => void saveToLibrary()}
          >
            保存到素材库
          </button>
          <button
            id="btn-bulk-close"
            type="button"
            className="btn small ghost"
            onClick={close}
          >
            关闭
          </button>
        </div>
      </div>

      <div className="bulk-controls">
        <label className="bulk-map-field" htmlFor="bulk-csv-file">
          <span className="bulk-control-label">导入 CSV</span>
          <input
            id="bulk-csv-file"
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(event) => void importFile(event)}
          />
        </label>
        <label className="bulk-map-field" htmlFor="bulk-theme">
          <span className="bulk-control-label">模板主题</span>
          <select
            id="bulk-theme"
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
        <div className="bulk-map-field">
          <span className="bulk-control-label">比例</span>
          <div className="bulk-option-row">
            {(Object.keys(BULK_RATIOS) as BulkRatio[]).map((key) => (
              <button
                key={key}
                id={`bulk-ratio-${key.replace(":", "-")}`}
                type="button"
                className="btn small"
                data-ratio={key}
                aria-pressed={ratio === key}
                onClick={() => setRatio(key)}
              >
                {BULK_RATIOS[key].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <textarea
        id="bulk-csv"
        className="text-input bulk-csv-input"
        placeholder={"标题,正文,署名\n榜单第一名,第一款好物,阿甲"}
        value={csv}
        spellCheck={false}
        onChange={(event) => setCsv(event.target.value)}
      />

      <div className="bulk-map-row">
        {BULK_COLUMN_FIELDS.map((field) => (
          <label
            key={field.key}
            className="bulk-map-field"
            htmlFor={`bulk-map-${field.key}`}
          >
            <span className="bulk-control-label">
              {field.label}
              {field.required ? " *" : ""}
            </span>
            <select
              id={`bulk-map-${field.key}`}
              className="text-input"
              disabled={headers.length === 0}
              value={map[field.key] ?? ""}
              onChange={(event) => setColumn(field.key, event.target.value)}
            >
              <option value="">（未映射）</option>
              {headers.map((header, index) => (
                <option key={`${header}-${index}`} value={header}>
                  {header}
                </option>
              ))}
            </select>
          </label>
        ))}
        <span className="bulk-control-label">
          {preview
            ? `${preview.cards.length} 行 · ${preview.width}×${preview.height}`
            : `最多 ${BULK_MAX_ROWS} 行`}
        </span>
      </div>

      {preview ? (
        <div
          id="bulk-preview-grid"
          className="bulk-preview-grid"
          data-count={preview.cards.length}
          data-width={preview.width}
          data-height={preview.height}
        >
          {preview.cards.map((card) => (
            <figure
              key={card.index}
              className="bulk-card-tile"
              data-row={card.row}
              data-file={card.fileName}
            >
              {card.pngDataUrl ? (
                <img className="bulk-card-image" src={card.pngDataUrl} alt={card.title} />
              ) : (
                <div className="bulk-card-placeholder" aria-hidden="true" />
              )}
              <figcaption className="bulk-card-title">{card.title}</figcaption>
              <span className="bulk-card-file">
                {card.fileName} · {card.width}×{card.height}
              </span>
            </figure>
          ))}
        </div>
      ) : (
        <p className="empty-line">导入 CSV 后点击“生成预览”。</p>
      )}

      {lastZipPath ? (
        <p id="bulk-export-path" className="bulk-export-path">
          {lastZipPath}
        </p>
      ) : null}
      <StatusLine id="bulk-status" />
    </section>
  );
}
