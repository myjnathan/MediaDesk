import { useState } from "react";
import type { DraftTargetPlatform, StudioTheme } from "../../../shared/ipc-contract.ts";
import { useShellStore } from "../../app-state.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { hasPendingVariant, useVariantStore } from "../../stores/variant-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useScheduleStore } from "../../stores/schedule-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { platformLabel } from "../../domain/labels.ts";
import { draftBatchStatus, draftBatchSummary } from "../../domain/schedule.ts";
import { StatusLine } from "../StatusLine.tsx";
import { ChannelVariantsSection } from "./ChannelVariantsSection.tsx";
import { PlatformCapabilities } from "./PlatformCapabilities.tsx";
import { LocalVideoCheck } from "./LocalVideoCheck.tsx";
import { VideoReelSection } from "./VideoReelSection.tsx";
import { WechatLayoutSection } from "./WechatLayoutSection.tsx";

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

export function StudioPanel() {
  const theme = useStudioStore((state) => state.theme);
  const scale = useStudioStore((state) => state.scale);
  const cardPages = useStudioStore((state) => state.cardPages);
  const batchBusy = useStudioStore(state => state.batchBusy);
  const batchResults = useStudioStore((state) => state.batchResults);
  const exportPath = useStudioStore((state) => state.exportPath);
  const setTheme = useStudioStore((state) => state.setTheme);
  const setScale = useStudioStore((state) => state.setScale);
  const renderCard = useStudioStore((state) => state.renderCard);
  const exportCards = useStudioStore((state) => state.exportCards);
  const revealExport = useStudioStore((state) => state.revealExport);
  const pushToDrafts = useStudioStore((state) => state.pushToDrafts);
  const pushBatch = useStudioStore((state) => state.pushBatch);
  const copyCompliantTweet = useStudioStore((state) => state.copyCompliantTweet);
  const batchEntry = useWorkspaceStore((state) => state.statuses["push-batch-status"]);
  const variantValidation = useVariantStore((state) => state.validation);
  const pushPlatform = useShellStore((state) => state.activePlatform);
  const setPushPlatform = useShellStore((state) => state.setActivePlatform);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const setStatus = useWorkspaceStore((state) => state.setStatus);
  const setActiveTab = useShellStore((state) => state.setActiveTab);

  const [selectedBatch, setSelectedBatch] = useState<DraftTargetPlatform[]>(["wechat-mp"]);

  const pending = useVariantStore(state => hasPendingVariant(state, selectedDraftId, pushPlatform));
  const batchPending = useVariantStore(state => selectedBatch.some(target => hasPendingVariant(state, selectedDraftId, target)));
  const unavailable = useVariantStore(state => state.failed || state.busy || state.platform !== pushPlatform || state.draftId !== selectedDraftId);
  const pushBlocked = unavailable || pending || !variantValidation.ok;

  const scheduleCurrentDraft = async (): Promise<void> => {
    if (!selectedDraftId) return;
    await useScheduleStore.getState().createSchedule({ draftId: selectedDraftId, platform: pushPlatform, plannedAt: null });
    setStatus("push-status", `已加入 ${platformLabel(pushPlatform)} 排期（不自动发布）`, "ok");
  };

  const toggleBatchPlatform = (platform: DraftTargetPlatform) => {
    setSelectedBatch((prev) =>
      prev.includes(platform)
        ? prev.length > 1
          ? prev.filter((item) => item !== platform)
          : prev
        : [...prev, platform],
    );
  };

  return (
    <section className="pane-section studio-panel bento-card">
      <div className="section-head">
        <h3>排版与导出</h3>
        <div className="button-row">
          <label className="field-inline">
            主题
            <select
              id="card-theme"
              className="select"
              value={theme}
              onChange={(event) => setTheme(event.target.value as StudioTheme)}
            >
              <option value="apple">Apple</option>
              <option value="paper">Paper</option>
              <option value="ink">Ink</option>
            </select>
          </label>
          <label className="field-inline">
            倍率
            <select
              id="card-scale"
              className="select"
              value={String(scale)}
              onChange={(event) => setScale(event.target.value === "2" ? 2 : 1)}
            >
              <option value="1">1x</option>
              <option value="2">2x</option>
            </select>
          </label>
        </div>
      </div>

      <div className="button-row wrap">
        <button id="btn-render-card" type="button" className="btn small" onClick={() => void renderCard()}>
          预览卡片
        </button>
        <button id="btn-export-png" type="button" className="btn small" onClick={() => void exportCards("png")}>
          导出 PNG
        </button>
        <button id="btn-export-zip" type="button" className="btn small" onClick={() => void exportCards("zip")}>
          导出 ZIP
        </button>
        <button
          id="btn-open-export"
          type="button"
          className="btn small ghost"
          disabled={!exportPath}
          onClick={() => void revealExport()}
        >
          打开目录
        </button>
      </div>
      <StatusLine id="card-status" />
      <StatusLine id="export-status" />

      {cardPages.length > 0 ? (
        <div id="card-preview" className="card-pages">
          {cardPages.map((page) =>
            page.pngDataUrl ? (
              <figure key={page.index} className="card-page-figure">
                <img className="card-page" src={page.pngDataUrl} alt={`卡片第 ${page.index + 1} 页`} />
              </figure>
            ) : (
              <div key={page.index} className="card-page-placeholder">
                {`第 ${page.index + 1} 页（PNG 需桌面运行）`}
              </div>
            ),
          )}
        </div>
      ) : null}

      <LocalVideoCheck />
      <VideoReelSection />

      <WechatLayoutSection />

      <div className="studio-subhead">
        <h4>推入平台草稿箱（不自动发布）</h4>
      </div>
      <PlatformCapabilities targets={PLATFORM_OPTIONS} />
      <div className="button-row wrap">
        <select
          id="push-platform"
          className="select"
          value={pushPlatform}
          onChange={(event) => {
            setStatus("push-status", "");
            setStatus("tweet-status", "");
            setPushPlatform(event.target.value as DraftTargetPlatform);
          }}
        >
          {PLATFORM_OPTIONS.map((platform) => (
            <option key={platform} value={platform}>
              {platformLabel(platform)}
            </option>
          ))}
        </select>
        {pushPlatform !== "x" && <button
          id="btn-push-drafts"
          type="button"
          className="btn small primary"
          disabled={batchBusy || pushBlocked}
          onClick={() => void pushToDrafts(pushPlatform)}
        >
          推入草稿箱
        </button>}
        <button id="btn-workshop-schedule" type="button" className="btn small" disabled={!selectedDraftId} onClick={() => void scheduleCurrentDraft()}>
          加入排期
        </button>
        <button id="btn-workshop-view-schedule" type="button" className="btn small ghost" onClick={() => setActiveTab("schedule")}>
          查看排期
        </button>
        {pushPlatform === "x" ? (
          <button id="btn-copy-tweet" disabled={pushBlocked} type="button" className="btn small" onClick={() => void copyCompliantTweet()}>
            复制 X 文本
          </button>
        ) : null}
      </div>
      <ChannelVariantsSection platform={pushPlatform} />
      <StatusLine id="push-status" />
      <StatusLine id="tweet-status" />

      <details className="studio-batch-disclosure">
        <summary>多平台批量推入草稿箱</summary>
        <div className="platform-pill-group" role="group" aria-label="选择批量推送平台">
          {PLATFORM_OPTIONS.map((platform) => {
            const active = selectedBatch.includes(platform);
            return (
              <button
                key={platform}
                type="button"
                className={`platform-pill${active ? " is-selected" : ""}`}
                aria-pressed={active}
                onClick={() => toggleBatchPlatform(platform)}
              >
                {platformLabel(platform)}
              </button>
            );
          })}
        </div>
        <button
          id="btn-push-drafts-batch"
          type="button"
          className="btn small"
          disabled={batchBusy || batchPending || unavailable}
          onClick={() => void pushBatch(selectedBatch)}
        >
          {batchBusy ? "正在推入…" : `批量推入 (${selectedBatch.length})`}
        </button>
        {batchPending && <p className="status-line">请先保存所选平台的改动。</p>}
        <div id="push-batch-status" className="batch-results" data-tone={batchEntry?.tone ?? ""}>
          {batchResults.length === 0 ? (
            batchEntry?.text ? <p className="status-line">{batchEntry.text}</p> : null
          ) : (
            <>
              <p className="batch-summary">{draftBatchSummary(batchResults)}</p>
              {batchResults.map((result) => {
                const status = draftBatchStatus(result.status);
                return (
                  <div key={result.platform} className="batch-result" data-status={result.status}>
                    <span className="batch-platform">{platformLabel(result.platform)}</span>
                    <span className={`batch-status ${status.tone}`}>{status.text}</span>
                    {result.errorCode ? <span className="batch-code">{result.errorCode}</span> : null}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </details>
    </section>
  );
}
