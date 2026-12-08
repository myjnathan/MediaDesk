import { useEffect, useState } from "react";
import type { DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useScheduleStore } from "../stores/schedule-store.ts";
import {
  buildScheduleWeek,
  enrichScheduleItems,
  formatScheduleTime,
  groupScheduleItems,
  scheduleCatchUpSummary,
  scheduleStatusLabel,
  scheduleStatusTone,
  scheduleTitle,
  toDateTimeLocal,
  type ScheduleItemView,
} from "../domain/schedule.ts";
import { draftsOf, subagentsOf } from "../domain/snapshot.ts";
import { platformLabel } from "../domain/labels.ts";
import { StatusLine } from "../components/StatusLine.tsx";
import { QueuePanel } from "../components/schedule/QueuePanel.tsx";
import { EvergreenPanel } from "../components/schedule/EvergreenPanel.tsx";
import { ContentMixPanel } from "../components/schedule/ContentMixPanel.tsx";
import { BulkImportPanel } from "../components/schedule/BulkImportPanel.tsx";
import { PerformanceHeatmap } from "../components/schedule/PerformanceHeatmap.tsx";
import { QuickLogForm } from "../components/schedule/QuickLogForm.tsx";
import { FeedPreviewPanel } from "../components/schedule/FeedPreviewPanel.tsx";
import { MarketingNodeStrip } from "../components/schedule/MarketingNodeStrip.tsx";
import { isEvergreen } from "../domain/evergreen.ts";

const PLATFORM_OPTIONS: DraftTargetPlatform[] = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
];

function ScheduleStatusBadge({ status }: { status: string }) {
  return <span className={`schedule-status ${scheduleStatusTone(status)}`}>{scheduleStatusLabel(status)}</span>;
}

function ScheduleItemRow({
  item,
  compact,
  evergreen,
  onReschedule,
  onComplete,
}: {
  item: ScheduleItemView;
  compact: boolean;
  evergreen: boolean;
  onReschedule(id: string, plannedAt: string): void;
  onComplete(id: string): void;
}) {
  const [plannedAt, setPlannedAt] = useState(toDateTimeLocal(item.plannedAt));
  return (
    <li className="schedule-item" data-schedule-id={item.id}>
      <span className={`schedule-platform platform-${item.platform}`}>{platformLabel(item.platform)}</span>
      <div className="schedule-item-body">
        <span className="schedule-title">{scheduleTitle(item)}</span>
        <span className="schedule-time">{formatScheduleTime(item.plannedAt)}</span>
      </div>
      {evergreen ? <span className="evergreen-badge">常青</span> : null}
      <ScheduleStatusBadge status={item.status} />
      {compact ? null : (
        <div className="schedule-actions">
          <input
            type="datetime-local"
            className="schedule-reschedule-input"
            data-schedule-id={item.id}
            value={plannedAt}
            onChange={(event) => setPlannedAt(event.target.value)}
          />
          <button
            type="button"
            className="btn small"
            data-action="reschedule"
            data-schedule-id={item.id}
            onClick={() => onReschedule(item.id, plannedAt)}
          >
            保存改期
          </button>
          <button
            type="button"
            className="btn small"
            data-action="complete"
            data-schedule-id={item.id}
            onClick={() => onComplete(item.id)}
          >
            完成
          </button>
        </div>
      )}
    </li>
  );
}

export function SchedulePane() {
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const items = useScheduleStore((state) => state.items);
  const scan = useScheduleStore((state) => state.scan);
  const view = useScheduleStore((state) => state.view);
  const anchor = useScheduleStore((state) => state.anchor);
  const setView = useScheduleStore((state) => state.setView);
  const shiftWeek = useScheduleStore((state) => state.shiftWeek);
  const createSchedule = useScheduleStore((state) => state.createSchedule);
  const reschedule = useScheduleStore((state) => state.reschedule);
  const complete = useScheduleStore((state) => state.complete);
  const evergreenEntries = useScheduleStore((state) => state.evergreenEntries);
  const setStatus = useWorkspaceStore((state) => state.setStatus);

  const drafts = draftsOf(snapshot);
  const subagentCount = subagentsOf(snapshot).length;
  const [draftId, setDraftId] = useState("");
  const [platform, setPlatform] = useState<DraftTargetPlatform>("wechat-mp");
  const [plannedAt, setPlannedAt] = useState("");

  useEffect(() => {
    if (drafts.length === 0) {
      if (draftId !== "") setDraftId("");
      return;
    }
    if (!drafts.some((draft) => draft.id === draftId)) setDraftId(drafts[0]!.id);
  }, [drafts, draftId]);

  const enriched = enrichScheduleItems(items, drafts);
  const week = buildScheduleWeek(anchor, enriched);
  const grouped = groupScheduleItems(enriched);
  const ordered = [...grouped.days.flatMap((day) => day.items), ...grouped.unscheduled] as ScheduleItemView[];
  const derived = scheduleCatchUpSummary(items, new Date().toISOString());
  const catchUpCount = Math.max(Number(scan?.catchUpCount) || 0, derived.count);
  const catchUpText = scan?.message || derived.message || `您有 ${catchUpCount} 条定时创作计划已到时间`;

  const submitCreate = (withTime: boolean) => {
    if (draftId.length === 0) {
      setStatus("schedule-status-line", "请先选择草稿。", "error");
      return;
    }
    if (!withTime) {
      void createSchedule({ draftId, platform, plannedAt: null });
      return;
    }
    if (plannedAt.length === 0) {
      setStatus("schedule-status-line", "请选择计划时间。", "error");
      return;
    }
    const parsed = new Date(plannedAt);
    if (Number.isNaN(parsed.getTime())) {
      setStatus("schedule-status-line", "计划时间不合法。", "error");
      return;
    }
    void createSchedule({ draftId, platform, plannedAt: parsed.toISOString() });
  };

  const handleReschedule = (id: string, value: string) => {
    const parsed = value.length > 0 ? new Date(value) : null;
    if (!parsed || Number.isNaN(parsed.getTime())) {
      setStatus("schedule-status-line", "请选择改期时间。", "error");
      return;
    }
    void reschedule(id, parsed.toISOString());
  };

  return (
    <div className="pane-stack schedule-pane">
      <div
        className="muse-slot muse-slot--corner"
        data-muse-slot
        data-muse-slot-id="schedule"
        aria-hidden="true"
      />
      <div className="section-head">
        <h3>排期</h3>
        <div className="schedule-view-toggle" role="group" aria-label="排期视图">
          <button
            id="btn-schedule-view-week"
            type="button"
            className="btn small"
            aria-pressed={view === "week"}
            onClick={() => setView("week")}
          >
            周视图
          </button>
          <button
            id="btn-schedule-view-list"
            type="button"
            className="btn small"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
          >
            列表视图
          </button>
        </div>
      </div>

      <div id="schedule-catchup" className="schedule-catchup" role="alert" hidden={catchUpCount <= 0}>
        {catchUpCount > 0 ? catchUpText : ""}
      </div>

      <MarketingNodeStrip />

      <div className="bento-grid">
        <article className="bento-card">
          <p id="schedule-empty" className="muted" hidden={items.length > 0}>
            暂无排期，创建后会显示在这里。
          </p>
          <p className="muted">{`共 ${items.length} 条排期`}</p>
        </article>
        <article className="bento-card">
          <p id="schedule-draft-count" className="muted">{`草稿 ${drafts.length} 篇`}</p>
        </article>
        <article className="bento-card">
          <p id="schedule-subagent-count" className="muted">{`子代理 ${subagentCount} 个`}</p>
        </article>
      </div>

      <section className="studio-section">
        <div className="section-head">
          <h4>创建排期</h4>
        </div>
        <form
          id="schedule-create-form"
          className="schedule-create-form"
          onSubmit={(event) => {
            event.preventDefault();
            submitCreate(true);
          }}
        >
          <div className="schedule-field">
            <label htmlFor="schedule-draft">草稿</label>
            <select
              id="schedule-draft"
              className="select"
              value={draftId}
              onChange={(event) => setDraftId(event.target.value)}
            >
              {drafts.length === 0 ? (
                <option value="" disabled>
                  暂无草稿
                </option>
              ) : (
                drafts.map((draft) => (
                  <option key={draft.id} value={draft.id}>
                    {draft.title || "未命名"}
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="schedule-field">
            <label htmlFor="schedule-platform">平台</label>
            <select
              id="schedule-platform"
              className="select"
              value={platform}
              onChange={(event) => setPlatform(event.target.value as DraftTargetPlatform)}
            >
              {PLATFORM_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {platformLabel(option)}
                </option>
              ))}
            </select>
          </div>
          <div className="schedule-field">
            <label htmlFor="schedule-planned-at">计划时间</label>
            <input
              id="schedule-planned-at"
              className="text-input"
              type="datetime-local"
              value={plannedAt}
              onChange={(event) => setPlannedAt(event.target.value)}
            />
          </div>
          <div className="schedule-form-actions">
            <button id="btn-schedule-create" type="submit" className="btn primary">
              创建排期
            </button>
            <button
              id="btn-schedule-save-draft"
              type="button"
              className="btn"
              onClick={() => submitCreate(false)}
            >
              仅存草稿
            </button>
          </div>
        </form>
        <StatusLine id="schedule-status-line" />
      </section>

      <QueuePanel drafts={drafts} />

      <PerformanceHeatmap />

      <QuickLogForm items={ordered} />

      <FeedPreviewPanel />

      <EvergreenPanel drafts={drafts} />

      <ContentMixPanel drafts={drafts} />

      <BulkImportPanel />

      <section id="schedule-week-view" className="schedule-week-view" hidden={view !== "week"}>
        <div className="schedule-week-head">
          <button
            id="btn-schedule-prev-week"
            type="button"
            className="btn small"
            aria-label="上一周"
            onClick={() => shiftWeek(-7)}
          >
            ‹
          </button>
          <span id="schedule-week-label" className="schedule-week-label">
            {week.label}
          </span>
          <button
            id="btn-schedule-next-week"
            type="button"
            className="btn small"
            aria-label="下一周"
            onClick={() => shiftWeek(7)}
          >
            ›
          </button>
        </div>
        <div id="schedule-week-grid" className="schedule-week-grid">
          {week.days.map((day) => (
            <section key={day.dateKey} className="schedule-day" data-date={day.dateKey}>
              <div className="schedule-day-head">
                <span className="schedule-weekday">{day.weekday}</span>
                <span className="schedule-day-date">{day.dateLabel}</span>
              </div>
              {day.items.length === 0 ? (
                <p className="schedule-day-empty">无排期</p>
              ) : (
                <ul className="schedule-day-items">
                  {day.items.map((item) => (
                    <ScheduleItemRow
                      key={item.id}
                      item={item as ScheduleItemView}
                      compact
                      evergreen={isEvergreen(evergreenEntries, item.draftId, item.platform)}
                      onReschedule={handleReschedule}
                      onComplete={(id) => void complete(id)}
                    />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </section>

      <section id="schedule-list-view" className="schedule-list-view" hidden={view !== "list"}>
        <ul id="schedule-list" className="schedule-list">
          {ordered.length === 0 ? (
            <li className="schedule-list-empty">暂无排期。</li>
          ) : (
            ordered.map((item) => (
              <ScheduleItemRow
                key={item.id}
                item={item}
                compact={false}
                evergreen={isEvergreen(evergreenEntries, item.draftId, item.platform)}
                onReschedule={handleReschedule}
                onComplete={(id) => void complete(id)}
              />
            ))
          )}
        </ul>
      </section>
    </div>
  );
}
