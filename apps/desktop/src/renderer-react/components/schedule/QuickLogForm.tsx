import { useEffect, useState } from "react";
import type { PerformanceRecord } from "../../../shared/ipc-contract.ts";
import type { ScheduleItemView } from "../../domain/schedule.ts";
import { formatScheduleTime } from "../../domain/schedule.ts";
import { platformLabel } from "../../domain/labels.ts";
import { useAnalyticsStore } from "../../stores/analytics-store.ts";

const METRIC_FIELDS = [
  { key: "views", label: "浏览" },
  { key: "likes", label: "点赞" },
  { key: "comments", label: "评论" },
  { key: "saves", label: "收藏" },
] as const;

type MetricKey = (typeof METRIC_FIELDS)[number]["key"];
type MetricValues = Record<MetricKey, string>;

function isEligible(item: ScheduleItemView): boolean {
  return (
    item.status === "completed" ||
    item.status === "ready_in_draftbox" ||
    Boolean(item.remoteDraftId)
  );
}

function initialValues(record: PerformanceRecord | undefined): MetricValues {
  return {
    views: String(record?.views ?? 0),
    likes: String(record?.likes ?? 0),
    comments: String(record?.comments ?? 0),
    saves: String(record?.saves ?? 0),
  };
}

function RecordPerformanceRow({
  item,
  record,
}: {
  item: ScheduleItemView;
  record: PerformanceRecord | undefined;
}) {
  const recordPerformance = useAnalyticsStore((state) => state.recordPerformance);
  const [values, setValues] = useState<MetricValues>(() => initialValues(record));

  useEffect(() => {
    setValues(initialValues(record));
  }, [record]);

  const update = (key: MetricKey, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const submit = () => {
    void recordPerformance({
      itemId: item.id,
      views: Number(values.views),
      likes: Number(values.likes),
      comments: Number(values.comments),
      saves: Number(values.saves),
    });
  };

  return (
    <li className="quicklog-row" data-item-id={item.id}>
      <div className="quicklog-meta">
        <span className="quicklog-title">{item.title || item.draftId}</span>
        <span className="quicklog-sub">
          {`${platformLabel(item.platform)} · ${formatScheduleTime(item.plannedAt)}`}
        </span>
      </div>
      <div className="quicklog-fields">
        {METRIC_FIELDS.map((field) => (
          <label key={field.key} className="quicklog-field">
            <span className="quicklog-field-label">{field.label}</span>
            <input
              className="text-input quicklog-input"
              type="number"
              min={0}
              step={1}
              data-metric={field.key}
              value={values[field.key]}
              onChange={(event) => update(field.key, event.target.value)}
            />
          </label>
        ))}
        <button
          type="button"
          className="btn small primary"
          data-action="record-performance"
          data-item-id={item.id}
          onClick={submit}
        >
          记录表现
        </button>
      </div>
    </li>
  );
}

export function QuickLogForm({ items }: { items: ScheduleItemView[] }) {
  const overview = useAnalyticsStore((state) => state.overview);
  const eligible = items.filter(isEligible);

  return (
    <section className="schedule-quicklog" id="schedule-performance-log">
      <div className="section-head">
        <div>
          <h4>记录表现</h4>
          <p className="section-hint">为已完成或已入草稿箱的排期填写本地表现指标。</p>
        </div>
        <span id="quicklog-count" className="badge" data-tone="brand">
          {`${eligible.length} 条可记录`}
        </span>
      </div>

      {eligible.length === 0 ? (
        <p id="quicklog-empty" className="empty-line">
          暂无已完成或已入草稿箱的排期。
        </p>
      ) : (
        <ul id="quicklog-list" className="quicklog-list">
          {eligible.map((item) => (
            <RecordPerformanceRow
              key={item.id}
              item={item}
              record={overview?.records.find((entry) => entry.itemId === item.id)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
