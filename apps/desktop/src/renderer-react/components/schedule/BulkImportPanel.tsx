import { BULK_COLUMNS, type BulkImportColumnKey, type BulkRowStatus } from "../../../shared/ipc-contract.ts";
import { useBulkImportStore } from "../../stores/bulk-import-store.ts";
import { platformLabel } from "../../domain/labels.ts";
import { formatScheduleTime } from "../../domain/schedule.ts";
import { StatusLine } from "../StatusLine.tsx";

const STATUS_LABEL: Record<BulkRowStatus, string> = {
  ok: "可导入",
  update: "更新",
  duplicate: "重复",
  queue_full: "队列已满",
  error: "错误",
};

const TIMEZONE_OPTIONS = [
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
  "UTC",
];

const EXAMPLE = [
  "| 日期 | 时间 | 平台 | 标题 | 正文 | 外部ID |",
  "| --- | --- | --- | --- | --- | --- |",
  "| 2026-12-09 | 09:00 | 小红书 | 示例标题 | 示例正文 | ext-1 |",
].join("\n");

function ColumnMapping() {
  const overrides = useBulkImportStore((state) => state.overrides);
  const columns = useBulkImportStore((state) => state.columns);
  const setColumn = useBulkImportStore((state) => state.setColumn);
  return (
    <details className="bulk-import-mapping">
      <summary>列映射（自动识别结果可覆盖）</summary>
      <div className="bulk-import-map-grid">
        {BULK_COLUMNS.map((column) => {
          const key = column.key as BulkImportColumnKey;
          return (
            <label key={key} className="schedule-field">
              <span>{column.label}</span>
              <input
                id={`bulk-import-map-${key}`}
                className="text-input"
                type="text"
                value={overrides[key] ?? ""}
                placeholder={columns?.[key] ?? "自动识别"}
                onChange={(event) => setColumn(key, event.target.value)}
              />
            </label>
          );
        })}
      </div>
    </details>
  );
}

function DetectedColumns() {
  const columns = useBulkImportStore((state) => state.columns);
  if (!columns) return <p id="bulk-import-columns" className="muted">尚未预览。</p>;
  const mapped = BULK_COLUMNS.filter((column) => columns[column.key]);
  if (mapped.length === 0) return <p id="bulk-import-columns" className="muted">未识别到任何列。</p>;
  return (
    <p id="bulk-import-columns" className="bulk-import-columns">
      {mapped.map((column) => (
        <span key={column.key} className="bulk-import-column-chip">
          {`${column.label} → ${columns[column.key]}`}
        </span>
      ))}
    </p>
  );
}

function RowPreview() {
  const plan = useBulkImportStore((state) => state.plan);
  return (
    <table id="bulk-import-table" className="bulk-import-table" hidden={!plan}>
      <thead>
        <tr>
          <th>#</th>
          <th>状态</th>
          <th>平台</th>
          <th>标题</th>
          <th>计划时间</th>
          <th>说明</th>
        </tr>
      </thead>
      <tbody id="bulk-import-rows">
        {(plan?.rows ?? []).map((entry) => (
          <tr key={entry.row} data-row={entry.row} data-status={entry.status}>
            <td className="bulk-import-row-index">{entry.row}</td>
            <td>
              <span className={`bulk-import-pill is-${entry.status}`}>
                {STATUS_LABEL[entry.status]}
              </span>
            </td>
            <td>{entry.platform ? platformLabel(entry.platform) : "—"}</td>
            <td className="bulk-import-row-title">{entry.title || "（空）"}</td>
            <td className="bulk-import-row-time">{formatScheduleTime(entry.plannedAt)}</td>
            <td className="bulk-import-row-message">{entry.message || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function BulkImportPanel() {
  const text = useBulkImportStore((state) => state.text);
  const timezone = useBulkImportStore((state) => state.timezone);
  const autoQueue = useBulkImportStore((state) => state.autoQueue);
  const updateExisting = useBulkImportStore((state) => state.updateExisting);
  const plan = useBulkImportStore((state) => state.plan);
  const busy = useBulkImportStore((state) => state.busy);
  const setText = useBulkImportStore((state) => state.setText);
  const setTimezone = useBulkImportStore((state) => state.setTimezone);
  const setAutoQueue = useBulkImportStore((state) => state.setAutoQueue);
  const setUpdateExisting = useBulkImportStore((state) => state.setUpdateExisting);
  const preview = useBulkImportStore((state) => state.preview);
  const apply = useBulkImportStore((state) => state.apply);

  const importable = plan?.summary.importable ?? 0;

  return (
    <section id="schedule-bulk-import" className="schedule-bulk-import">
      <div className="section-head">
        <h4>批量排期</h4>
        <span className="muted">粘贴 CSV 或 Markdown 表格，逐行预览后导入（仅写入本地排期，需人工 Draft-First）</span>
      </div>

      <textarea
        id="bulk-import-text"
        className="text-input bulk-import-textarea"
        value={text}
        placeholder={EXAMPLE}
        rows={8}
        spellCheck={false}
        onChange={(event) => setText(event.target.value)}
      />

      <div className="bulk-import-options">
        <div className="schedule-field">
          <label htmlFor="bulk-import-timezone">时区</label>
          <select
            id="bulk-import-timezone"
            className="select"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
          >
            {TIMEZONE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>
        <label className="bulk-import-check">
          <input
            id="bulk-import-auto-queue"
            type="checkbox"
            checked={autoQueue}
            onChange={(event) => setAutoQueue(event.target.checked)}
          />
          空时间自动排入下一开放时段
        </label>
        <label className="bulk-import-check">
          <input
            id="bulk-import-update-existing"
            type="checkbox"
            checked={updateExisting}
            onChange={(event) => setUpdateExisting(event.target.checked)}
          />
          外部ID 命中时更新已存在
        </label>
      </div>

      <ColumnMapping />
      <DetectedColumns />
      <RowPreview />

      {plan ? (
        <p id="bulk-import-summary" className="muted">
          {`共 ${plan.summary.total} 行 · 可导入 ${plan.summary.ok} · 更新 ${plan.summary.update} · 重复 ${plan.summary.duplicate} · 队列已满 ${plan.summary.queueFull} · 错误 ${plan.summary.error}`}
        </p>
      ) : null}

      <div className="schedule-form-actions">
        <button
          id="btn-bulk-import-preview"
          type="button"
          className="btn"
          disabled={busy || text.trim().length === 0}
          onClick={() => void preview()}
        >
          预览
        </button>
        <button
          id="btn-bulk-import-apply"
          type="button"
          className="btn primary"
          disabled={busy || !plan || importable === 0}
          onClick={() => void apply()}
        >
          {`导入${importable > 0 ? `（${importable}）` : ""}`}
        </button>
      </div>

      <StatusLine id="bulk-import-status-line" />
    </section>
  );
}
