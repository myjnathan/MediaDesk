import { Fragment, useEffect, useState } from "react";
import type {
  DraftGroupField,
  DraftRow,
  DraftRowStatus,
  DraftSortField,
  DraftTargetPlatform,
} from "../../../shared/ipc-contract.ts";
import { platformLabel } from "../../domain/labels.ts";
import { draftsOf } from "../../domain/snapshot.ts";
import { libraryStatusLabel, useDraftLibraryStore } from "../../stores/draft-library-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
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

const STATUS_OPTIONS: { value: DraftRowStatus; label: string }[] = [
  { value: "unscheduled", label: "待排期" },
  { value: "scheduled", label: "已排期" },
  { value: "pushed", label: "已推送" },
];

const DEADLINE_OPTIONS = [
  { value: "", label: "全部" },
  { value: "3", label: "3 天内" },
  { value: "7", label: "7 天内" },
  { value: "30", label: "30 天内" },
];

function dateOf(value: string | null): string {
  return typeof value === "string" && value.length >= 10 ? value.slice(0, 10) : "—";
}

function openDraft(draftId: string): void {
  const draft = draftsOf(useWorkspaceStore.getState().snapshot).find((entry) => entry.id === draftId);
  if (draft) useWorkshopStore.getState().chooseDraft(draft);
}

function SortHeader({ field, label }: { field: DraftSortField; label: string }) {
  const sort = useDraftLibraryStore((state) => state.sort);
  const toggleSort = useDraftLibraryStore((state) => state.toggleSort);
  const head = sort[0];
  const active = head?.field === field;
  const marker = active ? (head.direction === "asc" ? " ↑" : " ↓") : "";
  return (
    <button
      id={`library-sort-${field}`}
      type="button"
      data-sort-field={field}
      className={active ? "library-sort is-active" : "library-sort"}
      onClick={() => toggleSort(field)}
    >
      {label}
      {marker}
    </button>
  );
}

export function DraftLibraryPanel() {
  const open = useDraftLibraryStore((state) => state.open);
  const busy = useDraftLibraryStore((state) => state.busy);
  const activeViewId = useDraftLibraryStore((state) => state.activeViewId);
  const filter = useDraftLibraryStore((state) => state.filter);
  const groupBy = useDraftLibraryStore((state) => state.groupBy);
  const builtIns = useDraftLibraryStore((state) => state.builtIns);
  const views = useDraftLibraryStore((state) => state.views);
  const rows = useDraftLibraryStore((state) => state.rows);
  const groups = useDraftLibraryStore((state) => state.groups);
  const total = useDraftLibraryStore((state) => state.total);
  const selected = useDraftLibraryStore((state) => state.selected);
  const setOpen = useDraftLibraryStore((state) => state.setOpen);
  const applyView = useDraftLibraryStore((state) => state.applyView);
  const loadRows = useDraftLibraryStore((state) => state.loadRows);
  const setFilter = useDraftLibraryStore((state) => state.setFilter);
  const setGroupBy = useDraftLibraryStore((state) => state.setGroupBy);
  const toggleSelected = useDraftLibraryStore((state) => state.toggleSelected);
  const selectAll = useDraftLibraryStore((state) => state.selectAll);
  const clearSelected = useDraftLibraryStore((state) => state.clearSelected);
  const saveView = useDraftLibraryStore((state) => state.saveView);
  const deleteView = useDraftLibraryStore((state) => state.deleteView);
  const queueSelection = useDraftLibraryStore((state) => state.queueSelection);
  const [viewName, setViewName] = useState("");

  useEffect(() => {
    if (!open) return;
    void useDraftLibraryStore.getState().ensureLoaded();
  }, [open]);

  if (!open) return null;

  const tabs = [...builtIns, ...views];
  const isSavedView = views.some((view) => view.id === activeViewId);

  const renderRow = (row: DraftRow) => {
    const checked = selected.includes(row.draftId);
    return (
      <tr
        key={row.draftId}
        className={checked ? "library-row is-selected" : "library-row"}
        data-draft-id={row.draftId}
        data-status={row.status}
        data-word-count={row.wordCount}
        data-platform={row.platform ?? ""}
      >
        <td className="library-cell-check">
          <input
            type="checkbox"
            className="library-row-select"
            checked={checked}
            aria-label={`选择 ${row.title || "未命名"}`}
            onChange={() => toggleSelected(row.draftId)}
          />
        </td>
        <td>
          <button type="button" className="library-row-open" onClick={() => openDraft(row.draftId)}>
            {row.title.length > 0 ? row.title : "未命名"}
          </button>
          <span className="library-row-category">{row.categoryLabel}</span>
        </td>
        <td>{row.platform ? platformLabel(row.platform) : "—"}</td>
        <td>
          <span className="library-status" data-status={row.status}>
            {libraryStatusLabel(row.status)}
          </span>
        </td>
        <td className="library-num">{row.wordCount}</td>
        <td className="library-num">{dateOf(row.deadline)}</td>
        <td className="library-num">{dateOf(row.updatedAt)}</td>
      </tr>
    );
  };

  return (
    <div id="draft-library-panel" className="side-block draft-library">
      <div className="section-head">
        <h3>稿件总表</h3>
        <div className="button-row">
          <button
            id="btn-library-refresh"
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void loadRows()}
          >
            刷新
          </button>
          <button
            id="btn-library-close"
            type="button"
            className="btn small"
            onClick={() => setOpen(false)}
          >
            关闭
          </button>
        </div>
      </div>
      <p className="draft-library-hint">
        本地属性表：平台、排期、类别、字数与截止日期。批量加入队列只写入排期，不推送、不发布。
      </p>
      <div id="library-view-tabs" className="library-view-tabs">
        {tabs.map((view) => (
          <button
            key={view.id}
            type="button"
            className={view.id === activeViewId ? "library-view-tab is-active" : "library-view-tab"}
            data-view-id={view.id}
            onClick={() => void applyView(view)}
          >
            {view.name}
            {view.builtIn ? null : <span className="library-view-tab-dot" aria-hidden="true" />}
          </button>
        ))}
      </div>
      <div className="library-filters">
        <label className="library-field">
          <span>平台</span>
          <select
            id="library-filter-platform"
            value={filter.platform ?? ""}
            onChange={(event) =>
              setFilter({ platform: (event.target.value || undefined) as DraftTargetPlatform | undefined })
            }
          >
            <option value="">全部</option>
            {PLATFORM_OPTIONS.map((platform) => (
              <option key={platform} value={platform}>
                {platformLabel(platform)}
              </option>
            ))}
          </select>
        </label>
        <label className="library-field">
          <span>状态</span>
          <select
            id="library-filter-status"
            value={filter.status ?? ""}
            onChange={(event) =>
              setFilter({ status: (event.target.value || undefined) as DraftRowStatus | undefined })
            }
          >
            <option value="">全部</option>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="library-field">
          <span>截止</span>
          <select
            id="library-filter-deadline"
            value={filter.deadlineWithinDays ? String(filter.deadlineWithinDays) : ""}
            onChange={(event) =>
              setFilter({
                deadlineWithinDays: event.target.value ? Number(event.target.value) : undefined,
              })
            }
          >
            {DEADLINE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="library-field">
          <span>分组</span>
          <select
            id="library-group-by"
            value={groupBy ?? ""}
            onChange={(event) =>
              setGroupBy(event.target.value === "" ? null : (event.target.value as DraftGroupField))
            }
          >
            <option value="">不分组</option>
            <option value="status">按状态</option>
            <option value="platform">按平台</option>
            <option value="category">按类别</option>
          </select>
        </label>
        <label className="library-field library-field--grow">
          <span>搜索</span>
          <input
            id="library-filter-text"
            type="search"
            placeholder="按标题搜索"
            value={filter.text ?? ""}
            onChange={(event) => setFilter({ text: event.target.value })}
          />
        </label>
      </div>
      <div className="library-bulk">
        <span id="library-total" className="library-total">
          共 {total} 篇 · 已选 {selected.length}
        </span>
        <div className="button-row">
          <button
            id="library-select-all"
            type="button"
            className="btn small"
            disabled={rows.length === 0 || busy}
            onClick={selectAll}
          >
            全选可见
          </button>
          <button
            id="library-clear-selection"
            type="button"
            className="btn small"
            disabled={selected.length === 0}
            onClick={clearSelected}
          >
            清除选择
          </button>
          <button
            id="btn-library-queue"
            type="button"
            className="btn small library-queue-btn"
            disabled={selected.length === 0 || busy}
            onClick={() => void queueSelection()}
          >
            批量加入队列
          </button>
        </div>
      </div>
      <div className="library-table-wrap">
        <table id="library-table" className="library-table">
          <thead>
            <tr>
              <th className="library-cell-check" aria-label="选择" />
              <th>
                <SortHeader field="title" label="标题" />
              </th>
              <th>
                <SortHeader field="platform" label="平台" />
              </th>
              <th>
                <SortHeader field="status" label="状态" />
              </th>
              <th>
                <SortHeader field="wordCount" label="字数" />
              </th>
              <th>
                <SortHeader field="deadline" label="截止" />
              </th>
              <th>
                <SortHeader field="updatedAt" label="更新" />
              </th>
            </tr>
          </thead>
          <tbody>
            {groupBy === null
              ? rows.map(renderRow)
              : groups.map((group) => (
                  <Fragment key={group.key}>
                    <tr className="library-group-row">
                      <td colSpan={7}>
                        <span className="library-group-head" data-group-key={group.key}>
                          {group.label} · {group.rows.length}
                        </span>
                      </td>
                    </tr>
                    {group.rows.map(renderRow)}
                  </Fragment>
                ))}
          </tbody>
        </table>
      </div>
      {total === 0 ? (
        <p id="library-empty" className="empty-line">
          当前视图没有匹配的草稿。
        </p>
      ) : null}
      <div className="button-row library-save">
        <input
          id="library-view-name"
          type="text"
          placeholder="视图名称"
          value={viewName}
          maxLength={40}
          onChange={(event) => setViewName(event.target.value)}
        />
        <button
          id="btn-library-save-view"
          type="button"
          className="btn small"
          disabled={busy || viewName.trim().length === 0}
          onClick={() => void saveView(viewName)}
        >
          保存视图
        </button>
        {isSavedView ? (
          <button
            id="btn-library-delete-view"
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void deleteView(activeViewId)}
          >
            删除视图
          </button>
        ) : null}
      </div>
      <StatusLine id="draft-library-status-line" />
    </div>
  );
}
