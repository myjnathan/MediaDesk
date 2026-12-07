import { useEffect, useState } from "react";
import type { DraftTargetPlatform } from "../../../shared/ipc-contract.ts";
import type { WorkspaceDraft } from "../../../shared/ipc-workspace-types.ts";
import { useScheduleStore } from "../../stores/schedule-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import {
  evergreenCooldownLabel,
  evergreenLastQueuedLabel,
  evergreenSummary,
} from "../../domain/evergreen.ts";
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

const MIN_INTERVAL_DAYS = 7;
const MAX_INTERVAL_DAYS = 365;

function clampInterval(value: number): number {
  if (!Number.isFinite(value)) return MIN_INTERVAL_DAYS;
  return Math.min(MAX_INTERVAL_DAYS, Math.max(MIN_INTERVAL_DAYS, Math.trunc(value)));
}

export function EvergreenPanel({ drafts }: { drafts: WorkspaceDraft[] }) {
  const entries = useScheduleStore((state) => state.evergreenEntries);
  const loadEvergreen = useScheduleStore((state) => state.loadEvergreen);
  const saveEvergreen = useScheduleStore((state) => state.saveEvergreen);
  const removeEvergreen = useScheduleStore((state) => state.removeEvergreen);
  const recycleEvergreen = useScheduleStore((state) => state.recycleEvergreen);
  const setStatus = useWorkspaceStore((state) => state.setStatus);

  const [platform, setPlatform] = useState<DraftTargetPlatform>("wechat-mp");
  const [draftId, setDraftId] = useState("");
  const [intervalDays, setIntervalDays] = useState(MIN_INTERVAL_DAYS);

  useEffect(() => {
    void loadEvergreen();
  }, [loadEvergreen]);

  useEffect(() => {
    if (drafts.length === 0) {
      if (draftId !== "") setDraftId("");
      return;
    }
    if (!drafts.some((draft) => draft.id === draftId)) setDraftId(drafts[0]!.id);
  }, [drafts, draftId]);

  const titleOf = (targetId: string): string =>
    drafts.find((draft) => draft.id === targetId)?.title || targetId;

  const handleSave = () => {
    if (draftId.length === 0) {
      setStatus("evergreen-status-line", "请先选择草稿。", "error");
      return;
    }
    if (
      !Number.isInteger(intervalDays) ||
      intervalDays < MIN_INTERVAL_DAYS ||
      intervalDays > MAX_INTERVAL_DAYS
    ) {
      setStatus("evergreen-status-line", "冷却天数需在 7-365 之间。", "error");
      return;
    }
    void saveEvergreen({ draftId, platform, intervalDays });
  };

  const handleRemove = (targetId: string, targetPlatform: DraftTargetPlatform) => {
    void removeEvergreen({ draftId: targetId, platform: targetPlatform });
  };

  return (
    <section id="schedule-evergreen" className="schedule-evergreen">
      <div className="section-head">
        <h4>常青库</h4>
        <span className="muted">{evergreenSummary(entries)} · 冷却到期后自动补位到开放时段</span>
      </div>

      <div className="evergreen-controls">
        <div className="schedule-field">
          <label htmlFor="evergreen-platform">平台</label>
          <select
            id="evergreen-platform"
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
          <label htmlFor="evergreen-draft">草稿</label>
          <select
            id="evergreen-draft"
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
          <label htmlFor="evergreen-interval">冷却天数</label>
          <input
            id="evergreen-interval"
            className="text-input evergreen-interval-input"
            type="number"
            min={MIN_INTERVAL_DAYS}
            max={MAX_INTERVAL_DAYS}
            value={intervalDays}
            onChange={(event) => setIntervalDays(clampInterval(Number(event.target.value)))}
          />
        </div>
      </div>

      <div className="schedule-form-actions">
        <button id="btn-evergreen-save" type="button" className="btn" onClick={handleSave}>
          标记常青
        </button>
        <button
          id="btn-evergreen-recycle"
          type="button"
          className="btn primary"
          onClick={() => void recycleEvergreen(platform)}
        >
          回收补位
        </button>
      </div>

      <ul id="evergreen-list" className="evergreen-list">
        {entries.length === 0 ? (
          <li className="evergreen-empty muted">尚未加入常青草稿</li>
        ) : (
          entries.map((entry) => (
            <li
              key={`${entry.draftId}-${entry.platform}`}
              className="evergreen-entry"
              data-draft-id={entry.draftId}
              data-platform={entry.platform}
            >
              <div className="evergreen-entry-body">
                <span className="evergreen-entry-title">{titleOf(entry.draftId)}</span>
                <span className="evergreen-entry-meta">
                  {`${platformLabel(entry.platform)} · ${evergreenCooldownLabel(entry.intervalDays)} · ${evergreenLastQueuedLabel(entry)}`}
                </span>
              </div>
              <button
                type="button"
                className="btn small"
                data-action="evergreen-remove"
                data-draft-id={entry.draftId}
                onClick={() => handleRemove(entry.draftId, entry.platform)}
              >
                移出
              </button>
            </li>
          ))
        )}
      </ul>

      <StatusLine id="evergreen-status-line" />
    </section>
  );
}
