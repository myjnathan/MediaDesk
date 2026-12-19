import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import type { DraftTargetPlatform } from "../../shared/ipc-contract.ts";
import { useShellStore } from "../app-state.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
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
import { draftsOf } from "../domain/snapshot.ts";
import { platformLabel } from "../domain/labels.ts";
import { StatusLine } from "../components/StatusLine.tsx";
import { QueuePanel } from "../components/schedule/QueuePanel.tsx";
import { FeedPreviewPanel } from "../components/schedule/FeedPreviewPanel.tsx";

type ScheduleSubView = "week" | "list" | "feed" | "queue";

const PLATFORM_OPTIONS: DraftTargetPlatform[] = ["wechat-mp", "xiaohongshu", "douyin", "wechat-channels", "sspai", "woshipm", "uisdc", "x"];

function ScheduleStatusBadge({ status }: { status: string }) {
  return <span className={`schedule-status ${scheduleStatusTone(status)}`}>{scheduleStatusLabel(status)}</span>;
}

function ScheduleItemRow({
  item, compact, canOpenDraft, onReschedule, onComplete, onOpenDraft,
}: {
  item: ScheduleItemView;
  compact: boolean;
  canOpenDraft: boolean;
  onReschedule(id: string, plannedAt: string): void;
  onComplete(id: string): void;
  onOpenDraft?(draftId: string): void;
}) {
  const [plannedAt, setPlannedAt] = useState(toDateTimeLocal(item.plannedAt));
  const openDraft = () => {
    if (onOpenDraft && item.draftId) onOpenDraft(item.draftId);
  };
  return (
    <li className="schedule-item" data-schedule-id={item.id}>
      <span className={`schedule-platform platform-${item.platform}`}>{platformLabel(item.platform)}</span>
      <div className="schedule-item-body">
        {compact && canOpenDraft && onOpenDraft ? (
          <button type="button" className="schedule-title schedule-title-btn" data-action="open-draft" data-schedule-id={item.id} onClick={openDraft}>
            {scheduleTitle(item)}
          </button>
        ) : (
          <span className="schedule-title">{scheduleTitle(item)}</span>
        )}
        <span className="schedule-time">{formatScheduleTime(item.plannedAt)}</span>
      </div>
      <ScheduleStatusBadge status={item.status} />
      {compact ? null : (
        <div className="schedule-actions">
          <input type="datetime-local" className="schedule-reschedule-input" data-schedule-id={item.id} value={plannedAt}
            onChange={(event) => setPlannedAt(event.target.value)} />
          <button type="button" className="btn small" data-action="reschedule" data-schedule-id={item.id}
            onClick={() => onReschedule(item.id, plannedAt)}>改期</button>
          <button type="button" className="btn small" data-action="complete" data-schedule-id={item.id}
            onClick={() => onComplete(item.id)}>完成</button>
          {canOpenDraft && onOpenDraft ? (
            <button type="button" className="btn small ghost" data-action="open-draft" data-schedule-id={item.id} onClick={openDraft}>改稿</button>
          ) : null}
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
  const setStatus = useWorkspaceStore((state) => state.setStatus);

  const drafts = draftsOf(snapshot);
  const [subView, setSubView] = useState<ScheduleSubView>(view);
  const [createOpen, setCreateOpen] = useState(false);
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

  const switchSubView = (next: ScheduleSubView) => {
    setSubView(next);
    if (next === "week" || next === "list") setView(next);
  };

  const enriched = enrichScheduleItems(items, drafts);
  const week = buildScheduleWeek(anchor, enriched);
  const grouped = groupScheduleItems(enriched);
  const ordered = [...grouped.days.flatMap((day) => day.items), ...grouped.unscheduled] as ScheduleItemView[];
  const derived = scheduleCatchUpSummary(items, new Date().toISOString());
  const catchUpCount = Math.max(Number(scan?.catchUpCount) || 0, derived.count);
  const catchUpText = scan?.message || derived.message || `您有 ${catchUpCount} 条定时创作计划已到时间`;

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  const submitCreate = (withTime: boolean) => {
    if (draftId.length === 0) {
      setStatus("schedule-status-line", "请先选择草稿。", "error");
      return;
    }
    if (!withTime) {
      void createSchedule({ draftId, platform, plannedAt: null }).then(() => setCreateOpen(false));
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
    void createSchedule({ draftId, platform, plannedAt: parsed.toISOString() }).then(() => setCreateOpen(false));
  };

  const openDraftInWorkshop = (id: string) => {
    const draft = drafts.find((entry) => entry.id === id);
    if (!draft) return;
    useWorkshopStore.getState().chooseDraft(draft);
    useShellStore.getState().setActiveTab("workshop");
  };
  const canOpenDraft = (item: ScheduleItemView): boolean =>
    Boolean(item.draftId && drafts.some((draft) => draft.id === item.draftId));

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
      <div className="schedule-top-bar">
        <div className="segmented-control" role="tablist" aria-label="排期视图">
          {(
            [
              ["week", "周历"],
              ["list", "列表"],
              ["feed", "主页九宫格"],
              ["queue", "发布队列"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              id={`btn-schedule-view-${id}`}
              type="button"
              role="tab"
              className={`segmented-item${subView === id ? " is-active" : ""}`}
              aria-selected={subView === id}
              aria-pressed={subView === id}
              onClick={() => switchSubView(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          id="btn-schedule-toggle-create"
          type="button"
          className="btn small primary"
          aria-expanded={createOpen}
          onClick={() => setCreateOpen((open) => !open)}
        >
          {createOpen ? <X aria-hidden="true" size={13} strokeWidth={2} /> : <Plus aria-hidden="true" size={13} strokeWidth={2} />}
          {createOpen ? "收起" : "新建排期"}
        </button>
      </div>

      <div id="schedule-catchup" className="schedule-catchup" role="alert" hidden={catchUpCount <= 0}>
        {catchUpCount > 0 ? catchUpText : ""}
      </div>

      {createOpen ? (
        <section className="pane-section schedule-create-card">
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
                确认排期
              </button>
              <button
                id="btn-schedule-save-draft"
                type="button"
                className="btn"
                onClick={() => submitCreate(false)}
              >
                仅存待排
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <StatusLine id="schedule-status-line" />

      <section id="schedule-week-view" className="pane-section schedule-week-view" hidden={subView !== "week"}>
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
          <span className="schedule-count-pill">{`共 ${items.length} 条排期`}</span>
        </div>
        <div id="schedule-week-grid" className="schedule-week-grid">
          {week.days.map((day) => {
            const isToday = day.dateKey === todayKey;
            return (
              <section
                key={day.dateKey}
                className={`schedule-day${isToday ? " is-today" : ""}`}
                data-date={day.dateKey}
                data-today={isToday ? "true" : "false"}
              >
                <div className="schedule-day-head">
                  <span className="schedule-weekday">{day.weekday}</span>
                  <span className="schedule-day-date">{day.dateLabel}</span>
                  {isToday ? <span className="schedule-today-badge">今天</span> : null}
                  <button
                    type="button"
                    className="schedule-day-add"
                    data-action="quick-schedule-day"
                    data-date={day.dateKey}
                    aria-label={`排入 ${day.dateLabel}`}
                    title="排入这一天"
                    onClick={() => {
                      setPlannedAt(`${day.dateKey}T10:00`);
                      setCreateOpen(true);
                    }}
                  >
                    +
                  </button>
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
                      canOpenDraft={canOpenDraft(item as ScheduleItemView)}
                      onReschedule={handleReschedule}
                      onComplete={(id) => void complete(id)}
                      onOpenDraft={openDraftInWorkshop}
                    />
                  ))}
                </ul>
              )}
              </section>
            );
          })}
        </div>
      </section>

      <section id="schedule-list-view" className="pane-section schedule-list-view" hidden={subView !== "list"}>
        <ul id="schedule-list" className="schedule-list">
          {ordered.length === 0 ? (
            <li id="schedule-empty" className="schedule-list-empty">
              暂无排期，点右上角「新建排期」安排发布时间。
            </li>
          ) : (
            ordered.map((item) => (
              <ScheduleItemRow
                key={item.id}
                item={item}
                compact={false}
                canOpenDraft={canOpenDraft(item)}
                onReschedule={handleReschedule}
                onComplete={(id) => void complete(id)}
                onOpenDraft={openDraftInWorkshop}
              />
            ))
          )}
        </ul>
      </section>

      {subView === "feed" ? <FeedPreviewPanel /> : null}
      {subView === "queue" ? <QueuePanel drafts={drafts} /> : null}
    </div>
  );
}
