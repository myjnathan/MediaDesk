import { useState } from "react";
import type { DraftTargetPlatform, StudioTheme } from "../../../shared/ipc-contract.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { platformLabel } from "../../domain/labels.ts";
import {
  draftBatchStatus,
  draftBatchSummary,
} from "../../domain/schedule.ts";
import { guardrailTone } from "../../domain/studio.ts";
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

export function StudioPanel() {
  const theme = useStudioStore((state) => state.theme);
  const scale = useStudioStore((state) => state.scale);
  const cardPages = useStudioStore((state) => state.cardPages);
  const wechatHtml = useStudioStore((state) => state.wechatHtml);
  const guardrail = useStudioStore((state) => state.guardrail);
  const batchResults = useStudioStore((state) => state.batchResults);
  const exportPath = useStudioStore((state) => state.exportPath);
  const setTheme = useStudioStore((state) => state.setTheme);
  const setScale = useStudioStore((state) => state.setScale);
  const renderCard = useStudioStore((state) => state.renderCard);
  const renderWechat = useStudioStore((state) => state.renderWechat);
  const copyWechatSource = useStudioStore((state) => state.copyWechatSource);
  const copyWechatRich = useStudioStore((state) => state.copyWechatRich);
  const exportCards = useStudioStore((state) => state.exportCards);
  const revealExport = useStudioStore((state) => state.revealExport);
  const runGuardrail = useStudioStore((state) => state.runGuardrail);
  const pushToDrafts = useStudioStore((state) => state.pushToDrafts);
  const pushBatch = useStudioStore((state) => state.pushBatch);
  const copyCompliantTweet = useStudioStore((state) => state.copyCompliantTweet);
  const batchEntry = useWorkspaceStore((state) => state.statuses["push-batch-status"]);

  const [guardrailPlatform, setGuardrailPlatform] = useState<DraftTargetPlatform>("wechat-mp");
  const [pushPlatform, setPushPlatform] = useState<DraftTargetPlatform>("wechat-mp");
  const [batchPlatforms, setBatchPlatforms] = useState<DraftTargetPlatform[]>(["wechat-mp"]);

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
        <button id="btn-render-card" type="button" className="btn" onClick={() => void renderCard()}>
          预览卡片
        </button>
        <button id="btn-export-png" type="button" className="btn" onClick={() => void exportCards("png")}>
          导出 PNG
        </button>
        <button id="btn-export-zip" type="button" className="btn" onClick={() => void exportCards("zip")}>
          导出 ZIP
        </button>
        <button
          id="btn-open-export"
          type="button"
          className="btn"
          disabled={!exportPath}
          onClick={() => void revealExport()}
        >
          打开导出目录
        </button>
      </div>
      <StatusLine id="card-status" />
      <StatusLine id="export-status" />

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

      <div className="studio-subhead">
        <h4>公众号排版</h4>
        <div className="button-row wrap">
          <button id="btn-render-wechat" type="button" className="btn small" onClick={() => void renderWechat()}>
            生成 HTML
          </button>
          <button id="btn-copy-wechat" type="button" className="btn small" onClick={() => void copyWechatSource()}>
            复制源码
          </button>
          <button
            id="btn-copy-wechat-rich"
            type="button"
            className="btn small"
            onClick={() => void copyWechatRich()}
          >
            复制排版
          </button>
        </div>
      </div>
      <textarea
        id="wechat-output"
        className="text-area code-area"
        readOnly
        value={wechatHtml}
        placeholder="生成后可复制带内联样式的公众号 HTML。"
      />
      <StatusLine id="wechat-status" />

      <div className="studio-subhead">
        <h4>合规预检</h4>
        <div className="button-row">
          <select
            id="guardrail-platform"
            className="select"
            value={guardrailPlatform}
            onChange={(event) => setGuardrailPlatform(event.target.value as DraftTargetPlatform)}
          >
            {PLATFORM_OPTIONS.map((platform) => (
              <option key={platform} value={platform}>
                {platformLabel(platform)}
              </option>
            ))}
          </select>
          <button
            id="btn-guardrail"
            type="button"
            className="btn small"
            onClick={() => void runGuardrail(guardrailPlatform)}
          >
            运行预检
          </button>
        </div>
      </div>
      <StatusLine id="guardrail-summary" />
      <ul id="guardrail-report" className="guardrail-report">
        {guardrail === null ? null : guardrail.findings.length === 0 ? (
          <li className="guardrail-ok">未发现合规问题。</li>
        ) : (
          guardrail.findings.map((finding) => (
            <li key={`${finding.code}-${finding.message ?? ""}`} className={`guardrail-finding ${guardrailTone(finding)}`}>
              {finding.message || finding.code || "合规提示"}
            </li>
          ))
        )}
      </ul>

      <div className="studio-subhead">
        <h4>草稿箱推送（不自动发布）</h4>
      </div>
      <div className="button-row">
        <select
          id="push-platform"
          className="select"
          value={pushPlatform}
          onChange={(event) => setPushPlatform(event.target.value as DraftTargetPlatform)}
        >
          {PLATFORM_OPTIONS.map((platform) => (
            <option key={platform} value={platform}>
              {platformLabel(platform)}
            </option>
          ))}
        </select>
        <button
          id="btn-push-drafts"
          type="button"
          className="btn small"
          onClick={() => void pushToDrafts(pushPlatform)}
        >
          推入草稿箱
        </button>
        <button id="btn-copy-tweet" type="button" className="btn small" onClick={() => void copyCompliantTweet()}>
          复制 X 合规文本
        </button>
      </div>
      <StatusLine id="push-status" />
      <StatusLine id="tweet-status" />

      <div className="button-row wrap">
        <select
          id="push-platforms"
          className="select"
          multiple
          value={batchPlatforms}
          onChange={(event) =>
            setBatchPlatforms(
              Array.from(event.currentTarget.selectedOptions).map(
                (option) => option.value as DraftTargetPlatform,
              ),
            )
          }
        >
          {PLATFORM_OPTIONS.map((platform) => (
            <option key={platform} value={platform}>
              {platformLabel(platform)}
            </option>
          ))}
        </select>
        <button
          id="btn-push-drafts-batch"
          type="button"
          className="btn small"
          onClick={() => void pushBatch(batchPlatforms)}
        >
          批量推入草稿箱
        </button>
      </div>
      <div id="push-batch-status" className="batch-results" data-tone={batchEntry?.tone ?? ""}>
        {batchResults.length === 0 ? (
          <p className="status-line">{batchEntry?.text ?? "尚未批量推送。"}</p>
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
                  {result.warningCount > 0 ? (
                    <span className="batch-warning">{`提醒 ${result.warningCount} 项`}</span>
                  ) : null}
                </div>
              );
            })}
          </>
        )}
      </div>
    </section>
  );
}
