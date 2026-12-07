import { useEffect } from "react";
import { useAnalyticsStore } from "../../stores/analytics-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useShellStore } from "../../app-state.ts";
import { draftsOf } from "../../domain/snapshot.ts";
import { platformLabel } from "../../domain/labels.ts";
import { slotClockLabel, weekdayLabel } from "../../domain/queue-slots.ts";
import { StatusLine } from "../StatusLine.tsx";
import type { WeeklyTakeaway } from "../../../shared/ipc-contract.ts";

function formatRate(rate: number): string {
  const pct = Math.round(rate * 1000) / 10;
  return `${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;
}

function takeawayKey(takeaway: WeeklyTakeaway): string {
  if (takeaway.kind === "TOP_POST") return `top-${takeaway.itemId}`;
  if (takeaway.kind === "BEST_BUCKET") {
    return `bucket-${takeaway.platform}-${takeaway.slot.dayOfWeek}-${takeaway.slot.hour}`;
  }
  return `paused-${takeaway.platform}-${takeaway.dayOfWeek}`;
}

export function WeeklyTakeawaysPanel() {
  const overview = useAnalyticsStore((state) => state.overview);
  const loadOverview = useAnalyticsStore((state) => state.loadOverview);
  const applyBucket = useAnalyticsStore((state) => state.applyBucket);
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const activeTab = useShellStore((state) => state.activeTab);

  useEffect(() => {
    if (activeTab === "today") void loadOverview();
  }, [activeTab, loadOverview]);

  const takeaways = overview?.takeaways ?? [];
  const drafts = draftsOf(snapshot);

  const openDraft = (draftId: string) => {
    const draft = drafts.find((entry) => entry.id === draftId);
    if (!draft) return;
    useWorkshopStore.getState().chooseDraft(draft);
    useShellStore.getState().setActiveTab("workshop");
  };

  return (
    <section className="pane-section" id="today-takeaways">
      <div className="section-head">
        <div>
          <h3>本周复盘</h3>
          <p className="section-hint">由本地表现数据离线生成，不联网、不推送，采纳只调整队列时段。</p>
        </div>
        <span id="takeaway-count" className="badge" data-tone="brand">
          {`${takeaways.length} 条建议`}
        </span>
      </div>

      {takeaways.length === 0 ? (
        <p id="takeaway-empty" className="empty-line">
          {overview ? "本周暂无数据支撑的建议。完成推送后，在排期为已完成条目记录表现。" : "正在读取表现数据…"}
        </p>
      ) : (
        <ul id="takeaway-list" className="takeaway-list">
          {takeaways.map((takeaway) => (
            <li
              key={takeawayKey(takeaway)}
              className={`takeaway-row takeaway-${takeaway.kind.toLowerCase()}`}
              data-takeaway-kind={takeaway.kind}
            >
              {takeaway.kind === "TOP_POST" ? (
                <>
                  <span className="takeaway-text">
                    {`最佳表现：《${drafts.find((draft) => draft.id === takeaway.draftId)?.title || takeaway.draftId}》 · ${platformLabel(takeaway.platform)} · 互动率 ${formatRate(takeaway.engagementRate)}`}
                  </span>
                  <button
                    type="button"
                    className="btn small ghost"
                    data-action="view-draft"
                    data-draft-id={takeaway.draftId}
                    onClick={() => openDraft(takeaway.draftId)}
                  >
                    查看草稿
                  </button>
                </>
              ) : null}

              {takeaway.kind === "BEST_BUCKET" ? (
                <>
                  <span className="takeaway-text">
                    {`${platformLabel(takeaway.platform)} · ${weekdayLabel(takeaway.slot.dayOfWeek)} ${slotClockLabel(takeaway.slot)} 互动最佳（样本 ${takeaway.sampleCount} 条，中位 ${formatRate(takeaway.medianEngagementRate)}）`}
                  </span>
                  <button
                    type="button"
                    className="btn small primary"
                    data-action="apply-bucket"
                    data-platform={takeaway.platform}
                    data-day={takeaway.slot.dayOfWeek}
                    data-hour={takeaway.slot.hour}
                    data-timezone={takeaway.timezone}
                    onClick={() =>
                      void applyBucket({
                        platform: takeaway.platform,
                        timezone: takeaway.timezone,
                        slot: takeaway.slot,
                      })
                    }
                  >
                    采纳时段
                  </button>
                </>
              ) : null}

              {takeaway.kind === "PAUSED_DAY" ? (
                <span className="takeaway-text">
                  {`${platformLabel(takeaway.platform)} · ${weekdayLabel(takeaway.dayOfWeek)} 有发布历史但未排入队列（${takeaway.scheduledCount} 条）`}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <StatusLine id="takeaway-status" />
    </section>
  );
}
