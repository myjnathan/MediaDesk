import { useState } from "react";
import { CheckCheck } from "lucide-react";
import type { DraftTargetPlatform } from "../../../shared/ipc-contract.ts";
import { useShellStore } from "../../app-state.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useProofreadStore } from "../../stores/proofread-store.ts";
import { useTypographyStore } from "../../stores/typography-store.ts";
import { useTitleScoreStore } from "../../stores/title-score-store.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { platformLabel } from "../../domain/labels.ts";
import { guardrailTone } from "../../domain/studio.ts";
import { StatusLine } from "../StatusLine.tsx";
import { TitleScorePanel } from "./TitleScorePanel.tsx";
import { ProofreadPanel } from "./ProofreadPanel.tsx";
import { TypographyPanel } from "./TypographyPanel.tsx";
import { StyleCheckPanel } from "./StyleCheckPanel.tsx";

const PLATFORMS: readonly DraftTargetPlatform[] = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
];

function selectEditorSpan(start: number, end: number): void {
  const node = document.getElementById("draft-editor") as HTMLTextAreaElement | null;
  if (!node) return;
  node.focus();
  node.setSelectionRange(start, end);
}

function selectTitleSpan(start: number, end: number): void {
  const node = document.getElementById("draft-title") as HTMLInputElement | null;
  if (!node) return;
  node.focus();
  node.setSelectionRange(start, end);
}

export function UnifiedReviewDrawer() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const styleFindings = useWorkshopStore((state) => state.styleFindings);
  const styleStats = useWorkshopStore((state) => state.styleStats);
  const hookSummary = useWorkshopStore((state) => state.hookSummary);
  const styleCheckOpen = useWorkshopStore((state) => state.styleCheckOpen);
  const runStyleCheck = useWorkshopStore((state) => state.runStyleCheck);
  const proofreadOpen = useProofreadStore((state) => state.open);
  const typographyOpen = useTypographyStore((state) => state.open);
  const titleScoreOpen = useTitleScoreStore((state) => state.open);
  const titleScoreReport = useTitleScoreStore((state) => state.report);
  const titleScoreLoading = useTitleScoreStore((state) => state.loading);
  const guardrail = useStudioStore((state) => state.guardrail);
  const runGuardrail = useStudioStore((state) => state.runGuardrail);
  const platform = useShellStore((state) => state.activePlatform);
  const setPlatform = useShellStore((state) => state.setActivePlatform);
  const [busy, setBusy] = useState(false);

  const runAllChecks = async (): Promise<void> => {
    if (!selectedDraftId || busy) return;
    setBusy(true);
    try {
      const tasks: Promise<unknown>[] = [
        runStyleCheck(),
        runGuardrail(platform),
        useProofreadStore.getState().scan(),
        useTypographyStore.getState().runCheck(),
      ];
      if (editorTitle.trim().length > 0) {
        tasks.push(useTitleScoreStore.getState().analyze(editorTitle));
      }
      useProofreadStore.setState({ open: true });
      useTypographyStore.setState({ open: true });
      useTitleScoreStore.setState({ open: true });
      await Promise.allSettled(tasks);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="unified-review-panel" className="pane-section bento-card unified-review-panel">
      <div className="section-head">
        <div>
          <h3>一键审校</h3>
          <p className="section-hint">合并标题、错别字、排版规范、文风与平台合规检查。</p>
        </div>
      </div>

      <div className="unified-review-controls">
        <select
          id="guardrail-platform"
          className="select"
          aria-label="目标平台"
          value={platform}
          onChange={(event) => setPlatform(event.target.value as DraftTargetPlatform)}
        >
          {PLATFORMS.map((item) => (
            <option key={item} value={item}>
              {platformLabel(item)}
            </option>
          ))}
        </select>
        <button
          id="btn-unified-review"
          type="button"
          className="btn primary"
          disabled={!selectedDraftId || busy}
          onClick={() => void runAllChecks()}
        >
          <CheckCheck aria-hidden="true" size={14} strokeWidth={2} />
          {busy ? "审校中…" : "开始审校"}
        </button>
      </div>

      {!selectedDraftId ? (
        <p className="empty-line">请先在左侧选择或新建一篇草稿。</p>
      ) : null}

      <StatusLine id="guardrail-summary" />
      {guardrail !== null ? (
        <div className="unified-review-group">
          <h4>平台合规（{platformLabel(platform)}）</h4>
          <ul id="guardrail-report" className="guardrail-report">
            {guardrail.findings.length === 0 ? (
              <li className="guardrail-ok">未发现合规问题。</li>
            ) : (
              guardrail.findings.map((finding) => (
                <li
                  key={`${finding.code}-${finding.message ?? ""}`}
                  className={`guardrail-finding ${guardrailTone(finding)}`}
                >
                  {finding.message || finding.code || "合规提示"}
                </li>
              ))
            )}
          </ul>
        </div>
      ) : null}

      {titleScoreOpen ? (
        <div className="unified-review-group">
          <TitleScorePanel
            report={titleScoreReport}
            loading={titleScoreLoading}
            onSelect={selectTitleSpan}
          />
          <StatusLine id="title-score-status" />
        </div>
      ) : null}

      {proofreadOpen ? (
        <div className="unified-review-group">
          <ProofreadPanel onSelect={(f) => selectEditorSpan(f.start, f.end)} />
          <StatusLine id="proofread-status" />
        </div>
      ) : null}

      {typographyOpen ? (
        <div className="unified-review-group">
          <TypographyPanel onSelect={(h) => selectEditorSpan(h.start, h.end)} />
          <StatusLine id="typography-status" />
        </div>
      ) : null}

      {styleCheckOpen ? (
        <div className="unified-review-group">
          <StyleCheckPanel
            findings={styleFindings}
            stats={styleStats}
            hookSummary={hookSummary}
            onSelect={(f) => selectEditorSpan(f.start, f.end)}
          />
          <StatusLine id="style-check-status" />
        </div>
      ) : null}
    </section>
  );
}
