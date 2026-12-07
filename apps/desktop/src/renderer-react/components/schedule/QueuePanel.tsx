import { useEffect, useState } from "react";
import type { DraftTargetPlatform, WeeklySlot } from "../../../shared/ipc-contract.ts";
import type { WorkspaceDraft } from "../../../shared/ipc-workspace-types.ts";
import { useScheduleStore } from "../../stores/schedule-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import {
  WEEKDAY_LABELS,
  addWeeklySlot,
  configForPlatform,
  defaultTimezone,
  removeWeeklySlot,
  slotLabel,
  upcomingSlotLabel,
  weekdayLabel,
} from "../../domain/queue-slots.ts";
import { platformLabel } from "../../domain/labels.ts";
import { StatusLine } from "../StatusLine.tsx";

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

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function QueuePanel({ drafts }: { drafts: WorkspaceDraft[] }) {
  const queueConfigs = useScheduleStore((state) => state.queueConfigs);
  const queuePreviews = useScheduleStore((state) => state.queuePreviews);
  const loadQueueState = useScheduleStore((state) => state.loadQueueState);
  const saveQueueConfig = useScheduleStore((state) => state.saveQueueConfig);
  const queueNextSlot = useScheduleStore((state) => state.queueNextSlot);
  const setStatus = useWorkspaceStore((state) => state.setStatus);

  const [platform, setPlatform] = useState<DraftTargetPlatform>("wechat-mp");
  const [draftId, setDraftId] = useState("");
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [slots, setSlots] = useState<WeeklySlot[]>([]);
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [hour, setHour] = useState(9);
  const [minute, setMinute] = useState(0);

  useEffect(() => {
    void loadQueueState();
  }, [loadQueueState]);

  useEffect(() => {
    const saved = configForPlatform(queueConfigs, platform);
    if (saved) {
      setTimezone(saved.timezone);
      setSlots(saved.slots);
    } else {
      setTimezone(defaultTimezone());
      setSlots([]);
    }
  }, [platform, queueConfigs]);

  useEffect(() => {
    if (drafts.length === 0) {
      if (draftId !== "") setDraftId("");
      return;
    }
    if (!drafts.some((draft) => draft.id === draftId)) setDraftId(drafts[0]!.id);
  }, [drafts, draftId]);

  const preview = queuePreviews[platform] ?? [];

  const handleAddSlot = () => {
    setSlots((current) => addWeeklySlot(current, { dayOfWeek, hour, minute }));
  };

  const handleRemoveSlot = (slot: WeeklySlot) => {
    setSlots((current) => removeWeeklySlot(current, slot));
  };

  const handleSave = () => {
    if (slots.length === 0) {
      setStatus("queue-status-line", "请至少添加一个每周时段。", "error");
      return;
    }
    void saveQueueConfig({ platform, timezone, slots });
  };

  const handleQueue = () => {
    if (draftId.length === 0) {
      setStatus("queue-status-line", "请先选择草稿。", "error");
      return;
    }
    void queueNextSlot({ draftId, platform });
  };

  return (
    <section id="schedule-queue" className="schedule-queue">
      <div className="section-head">
        <h4>定时队列</h4>
        <span className="muted">配置每周时段，一键占位到下一开放时段</span>
      </div>

      <div className="queue-controls">
        <div className="schedule-field">
          <label htmlFor="queue-platform">平台</label>
          <select
            id="queue-platform"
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
          <label htmlFor="queue-timezone">时区</label>
          <input
            id="queue-timezone"
            className="text-input"
            type="text"
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
          />
        </div>
        <div className="schedule-field">
          <label htmlFor="queue-draft">草稿</label>
          <select
            id="queue-draft"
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
      </div>

      <div className="queue-slot-editor">
        <select
          id="queue-slot-day"
          className="select"
          aria-label="星期"
          value={dayOfWeek}
          onChange={(event) => setDayOfWeek(Number(event.target.value))}
        >
          {WEEKDAY_LABELS.map((label, index) => (
            <option key={label} value={index + 1}>
              {label}
            </option>
          ))}
        </select>
        <input
          id="queue-slot-hour"
          className="text-input queue-slot-number"
          aria-label="小时"
          type="number"
          min={0}
          max={23}
          value={hour}
          onChange={(event) => setHour(clampInt(Number(event.target.value), 0, 23))}
        />
        <span className="queue-slot-colon">:</span>
        <input
          id="queue-slot-minute"
          className="text-input queue-slot-number"
          aria-label="分钟"
          type="number"
          min={0}
          max={59}
          value={minute}
          onChange={(event) => setMinute(clampInt(Number(event.target.value), 0, 59))}
        />
        <button id="btn-queue-add-slot" type="button" className="btn small" onClick={handleAddSlot}>
          添加时段
        </button>
      </div>

      <ul id="queue-slot-list" className="queue-slot-list">
        {slots.length === 0 ? (
          <li className="queue-slot-empty muted">尚未配置时段</li>
        ) : (
          slots.map((slot) => (
            <li
              key={`${slot.dayOfWeek}-${slot.hour}-${slot.minute}`}
              className="queue-slot"
              data-day={slot.dayOfWeek}
              data-hour={slot.hour}
              data-minute={slot.minute}
            >
              <span className="queue-slot-label">{slotLabel(slot)}</span>
              <button
                type="button"
                className="btn small"
                data-action="queue-remove-slot"
                onClick={() => handleRemoveSlot(slot)}
              >
                移除
              </button>
            </li>
          ))
        )}
      </ul>

      <div className="schedule-form-actions">
        <button id="btn-queue-save" type="button" className="btn" onClick={handleSave}>
          保存时段
        </button>
        <button id="btn-queue-draft" type="button" className="btn primary" onClick={handleQueue}>
          加入队列
        </button>
      </div>

      <div className="queue-preview-block">
        <p className="muted">下一时段</p>
        <ol id="queue-preview" className="queue-preview">
          {preview.length === 0 ? (
            <li className="queue-preview-empty">暂无可用时段</li>
          ) : (
            preview.map((slot, index) => (
              <li
                key={slot.plannedAt}
                className="queue-preview-item"
                data-slot-index={index}
                data-planned-at={slot.plannedAt}
                data-weekday={weekdayLabel(slot.dayOfWeek)}
              >
                {upcomingSlotLabel(slot)}
              </li>
            ))
          )}
        </ol>
      </div>

      <StatusLine id="queue-status-line" />
    </section>
  );
}
