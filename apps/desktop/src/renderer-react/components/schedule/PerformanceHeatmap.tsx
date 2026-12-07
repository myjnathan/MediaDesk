import { useEffect } from "react";
import { useAnalyticsStore } from "../../stores/analytics-store.ts";
import { WEEKDAY_LABELS } from "../../domain/queue-slots.ts";
import { StatusLine } from "../StatusLine.tsx";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatRate(rate: number): string {
  const pct = Math.round(rate * 1000) / 10;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}

export function PerformanceHeatmap() {
  const overview = useAnalyticsStore((state) => state.overview);
  const loadOverview = useAnalyticsStore((state) => state.loadOverview);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const buckets = overview?.buckets ?? [];
  const bySlot = new Map(buckets.map((bucket) => [`${bucket.dayOfWeek}:${bucket.hour}`, bucket]));

  return (
    <section className="schedule-analytics" id="schedule-analytics">
      <div className="section-head">
        <div>
          <h4>表现</h4>
          <p className="section-hint">由本地表现记录离线聚合，不联网、不推送，仅用于提示时段。</p>
        </div>
        <span id="analytics-bucket-count" className="badge" data-tone="brand">
          {`${buckets.length} 个时段`}
        </span>
      </div>

      {buckets.length === 0 ? (
        <p id="heatmap-empty" className="empty-line">
          {overview ? "还没有表现记录。完成排期后记录表现，即可生成热力图。" : "正在读取表现数据…"}
        </p>
      ) : (
        <div id="analytics-heatmap" className="heatmap" role="grid" aria-label="表现热力图">
          {WEEKDAY_LABELS.map((label, index) => {
            const dayOfWeek = index + 1;
            return (
              <div key={label} className="heatmap-row" role="row">
                <span className="heatmap-day">{label}</span>
                <div className="heatmap-cells">
                  {HOURS.map((hour) => {
                    const bucket = bySlot.get(`${dayOfWeek}:${hour}`);
                    const count = bucket?.sampleCount ?? 0;
                    const median = bucket?.medianEngagementRate ?? 0;
                    return (
                      <span
                        key={hour}
                        className={`heatmap-cell${count > 0 ? " is-active" : ""}`}
                        role="gridcell"
                        data-day={dayOfWeek}
                        data-hour={hour}
                        data-count={count}
                        data-median={String(median)}
                        title={`${label} ${pad2(hour)}:00 · 样本 ${count} · 中位 ${formatRate(median)}`}
                      >
                        {count > 0 ? String(count) : ""}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <StatusLine id="analytics-log-status" />
    </section>
  );
}
