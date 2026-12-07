import { useEffect, useState } from "react";
import type { DraftTargetPlatform, MixTarget } from "../../../shared/ipc-contract.ts";
import type { WorkspaceDraft } from "../../../shared/ipc-workspace-types.ts";
import { useContentMixStore, defaultMixTargets } from "../../stores/content-mix-store.ts";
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

const WINDOW_OPTIONS = [7, 30];

function targetsOf(plan: MixTarget[]): MixTarget[] {
  return plan.length > 0 ? plan : defaultMixTargets();
}

export function ContentMixPanel({ drafts }: { drafts: WorkspaceDraft[] }) {
  const platform = useContentMixStore((state) => state.platform);
  const windowDays = useContentMixStore((state) => state.windowDays);
  const plan = useContentMixStore((state) => state.plan);
  const report = useContentMixStore((state) => state.report);
  const suggestion = useContentMixStore((state) => state.suggestion);
  const openSlots = useContentMixStore((state) => state.openSlots);
  const setPlatform = useContentMixStore((state) => state.setPlatform);
  const setWindowDays = useContentMixStore((state) => state.setWindowDays);
  const loadMix = useContentMixStore((state) => state.loadMix);
  const saveTargets = useContentMixStore((state) => state.saveTargets);
  const assignCategory = useContentMixStore((state) => state.assignCategory);
  const requestSuggestion = useContentMixStore((state) => state.requestSuggestion);
  const fillGap = useContentMixStore((state) => state.fillGap);

  const [shares, setShares] = useState<Record<string, number>>({});
  const [draftId, setDraftId] = useState("");
  const [categoryId, setCategoryId] = useState("");

  useEffect(() => {
    void loadMix();
  }, [loadMix]);

  useEffect(() => {
    const next: Record<string, number> = {};
    for (const entry of targetsOf(plan)) next[entry.categoryId] = entry.share;
    setShares(next);
  }, [plan]);

  useEffect(() => {
    if (drafts.length === 0) {
      if (draftId !== "") setDraftId("");
      return;
    }
    if (!drafts.some((draft) => draft.id === draftId)) setDraftId(drafts[0]!.id);
  }, [drafts, draftId]);

  const editor = targetsOf(plan);
  useEffect(() => {
    if (editor.length > 0 && !editor.some((entry) => entry.categoryId === categoryId)) {
      setCategoryId(editor[0]!.categoryId);
    }
  }, [editor, categoryId]);

  const handleSave = () => {
    const targets = editor.map((entry) => ({ ...entry, share: shares[entry.categoryId] ?? entry.share }));
    void saveTargets(targets);
  };

  const handleAssign = () => {
    if (draftId.length === 0) return;
    void assignCategory(draftId, categoryId.length > 0 ? categoryId : null);
  };

  return (
    <section id="schedule-content-mix" className="schedule-content-mix">
      <div className="section-head">
        <h4>内容配比</h4>
        <span className="muted">按分类设定目标占比，查看近况缺口并补位到开放时段</span>
      </div>

      <div className="content-mix-controls">
        <div className="schedule-field">
          <label htmlFor="content-mix-platform">平台</label>
          <select
            id="content-mix-platform"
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
          <label htmlFor="content-mix-window">统计窗口</label>
          <select
            id="content-mix-window"
            className="select"
            value={windowDays}
            onChange={(event) => setWindowDays(Number(event.target.value))}
          >
            {WINDOW_OPTIONS.map((option) => (
              <option key={option} value={option}>{`近 ${option} 天`}</option>
            ))}
          </select>
        </div>
      </div>

      <div id="content-mix-targets" className="content-mix-targets">
        {editor.map((entry) => (
          <div key={entry.categoryId} className="schedule-field" data-category-id={entry.categoryId}>
            <label htmlFor={`content-mix-share-${entry.categoryId}`}>{entry.label}</label>
            <input
              id={`content-mix-share-${entry.categoryId}`}
              className="text-input content-mix-share-input"
              type="number"
              min={0}
              max={100}
              value={shares[entry.categoryId] ?? entry.share}
              onChange={(event) =>
                setShares((current) => ({ ...current, [entry.categoryId]: Number(event.target.value) }))
              }
            />
          </div>
        ))}
        <div className="schedule-form-actions">
          <button id="btn-content-mix-save" type="button" className="btn" onClick={handleSave}>
            保存目标
          </button>
        </div>
      </div>

      <div id="content-mix-bars" className="content-mix-bars">
        {(report?.categories ?? []).map((entry) => {
          const suggested = suggestion?.categoryId === entry.categoryId;
          const fillStyle = { width: `${Math.min(100, entry.share)}%` };
          return (
            <div
              key={entry.categoryId}
              className={`content-mix-bar${entry.over ? " is-over" : ""}${entry.under ? " is-under" : ""}${suggested ? " is-suggested" : ""}`}
              data-category-id={entry.categoryId}
              data-share={entry.share}
              data-target={entry.target}
              data-delta={entry.delta}
              data-over={entry.over ? "true" : "false"}
              data-under={entry.under ? "true" : "false"}
              data-suggested={suggested ? "true" : "false"}
            >
              <span className="content-mix-bar-label">{entry.label}</span>
              <span className="content-mix-bar-track">
                <span className="content-mix-bar-fill" style={fillStyle} />
              </span>
              <span className="content-mix-bar-meta">
                {`${entry.share}% / 目标 ${entry.target}%`}
                {entry.over ? <span className="content-mix-flag">偏多</span> : null}
                {entry.under ? <span className="content-mix-flag">偏少</span> : null}
              </span>
            </div>
          );
        })}
        <p id="content-mix-balance" className="muted">
          {`样本 ${report?.total ?? 0} 条 · 平衡度 ${report?.balanceScore ?? 100}`}
        </p>
      </div>

      <div className="content-mix-tag">
        <div className="schedule-field">
          <label htmlFor="content-mix-draft">草稿</label>
          <select
            id="content-mix-draft"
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
          <label htmlFor="content-mix-category">分类</label>
          <select
            id="content-mix-category"
            className="select"
            value={categoryId}
            onChange={(event) => setCategoryId(event.target.value)}
          >
            {editor.map((entry) => (
              <option key={entry.categoryId} value={entry.categoryId}>
                {entry.label}
              </option>
            ))}
          </select>
        </div>
        <button id="btn-content-mix-assign" type="button" className="btn" onClick={handleAssign}>
          标记分类
        </button>
      </div>

      <div className="schedule-form-actions">
        <button id="btn-content-mix-suggest" type="button" className="btn" onClick={() => void requestSuggestion()}>
          补充建议
        </button>
        <button
          id="btn-content-mix-fill"
          type="button"
          className="btn primary"
          disabled={!suggestion || openSlots.length === 0}
          onClick={() => void fillGap()}
        >
          {`填充开放时段${openSlots.length > 0 ? `（${openSlots.length}）` : ""}`}
        </button>
      </div>

      <StatusLine id="content-mix-status-line" />
    </section>
  );
}
