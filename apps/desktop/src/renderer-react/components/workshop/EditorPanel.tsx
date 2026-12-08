import { useEffect, useRef } from "react";
import type { StyleFinding } from "../../../shared/ipc-contract.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useLinksStore } from "../../stores/links-store.ts";
import { useTitleScoreStore } from "../../stores/title-score-store.ts";
import { useOutlineStore } from "../../stores/outline-store.ts";
import { useTemplatesStore } from "../../stores/templates-store.ts";
import { editorContextLabel } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";
import { EditorToolbar } from "./EditorToolbar.tsx";
import { StyleCheckPanel } from "./StyleCheckPanel.tsx";
import { BacklinksPanel } from "./BacklinksPanel.tsx";
import { QuoteCardPanel } from "./QuoteCardPanel.tsx";
import { CodeCardPanel } from "./CodeCardPanel.tsx";
import { ChartCardPanel } from "./ChartCardPanel.tsx";
import { ThreadComposerPanel } from "./ThreadComposerPanel.tsx";
import { TitleScorePanel } from "./TitleScorePanel.tsx";
import { GoalPacePanel } from "./GoalPacePanel.tsx";
import { VersionHistoryPanel } from "./VersionHistoryPanel.tsx";
import { OutlinePanel } from "./OutlinePanel.tsx";
import { TemplatePanel } from "./TemplatePanel.tsx";
import { IllustrationPanel } from "./IllustrationPanel.tsx";

export function EditorPanel() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const dirty = useWorkshopStore((state) => state.editorDirty);
  const styleCheckOpen = useWorkshopStore((state) => state.styleCheckOpen);
  const styleFindings = useWorkshopStore((state) => state.styleFindings);
  const styleStats = useWorkshopStore((state) => state.styleStats);
  const updateEditor = useWorkshopStore((state) => state.updateEditor);
  const titleScoreOpen = useTitleScoreStore((state) => state.open);
  const titleScoreReport = useTitleScoreStore((state) => state.report);
  const titleScoreLoading = useTitleScoreStore((state) => state.loading);
  const outlineOpen = useOutlineStore((state) => state.open);
  const backlinksOpen = useLinksStore((state) => state.open);
  const templateCaret = useTemplatesStore((state) => state.caretRequest);
  const clearTemplateCaret = useTemplatesStore((state) => state.clearCaret);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!templateCaret) return;
    const node = editorRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(templateCaret.start, templateCaret.end);
    clearTemplateCaret();
  }, [templateCaret, editorContent, clearTemplateCaret]);

  useEffect(() => {
    if (useLinksStore.getState().open) void useLinksStore.getState().refresh();
  }, [selectedDraftId]);

  useEffect(() => {
    if (!titleScoreOpen) return;
    if (editorTitle.trim().length === 0) {
      useTitleScoreStore.getState().clear();
      return;
    }
    void useTitleScoreStore.getState().analyze(editorTitle);
  }, [titleScoreOpen, editorTitle, selectedDraftId]);

  useEffect(() => {
    if (!outlineOpen) return;
    void useOutlineStore.getState().refresh(editorContent);
  }, [outlineOpen, editorContent, selectedDraftId]);

  const selectStyleFinding = (finding: StyleFinding): void => {
    const node = editorRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(finding.start, finding.end);
  };

  const selectTitleSpan = (start: number, end: number): void => {
    const node = titleRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(start, end);
  };

  const selectOutlineHeading = (start: number, end: number): void => {
    const node = editorRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(start, end);
  };

  return (
    <section className="pane-section editor-panel bento-card">
      <div className="section-head">
        <div>
          <h3>草稿编辑器</h3>
          <p className="section-hint" id="editor-context">
            {editorContextLabel(selectedDraftId, editorTitle)}
          </p>
        </div>
        <EditorToolbar editorRef={editorRef} />
      </div>
      <input
        id="draft-title"
        ref={titleRef}
        className="text-input"
        value={editorTitle}
        placeholder="草稿标题"
        onChange={(event) => updateEditor(editorContent, event.target.value)}
      />
      <textarea
        id="draft-editor"
        ref={editorRef}
        className="text-area editor-area"
        value={editorContent}
        placeholder="在此编辑 Markdown 正文。"
        onChange={(event) => updateEditor(event.target.value, editorTitle)}
      />
      <StatusLine id="review-save-status" />
      {titleScoreOpen ? (
        <>
          <TitleScorePanel
            report={titleScoreReport}
            loading={titleScoreLoading}
            onSelect={selectTitleSpan}
          />
          <StatusLine id="title-score-status" />
        </>
      ) : null}
      {styleCheckOpen ? (
        <>
          <StyleCheckPanel
            findings={styleFindings}
            stats={styleStats}
            onSelect={selectStyleFinding}
          />
          <StatusLine id="style-check-status" />
        </>
      ) : null}
      {backlinksOpen ? <BacklinksPanel /> : null}
      <OutlinePanel onSelect={selectOutlineHeading} />
      <IllustrationPanel />
      <TemplatePanel />
      <VersionHistoryPanel />
      <QuoteCardPanel />
      <CodeCardPanel />
      <ChartCardPanel />
      <ThreadComposerPanel />
      <GoalPacePanel />
      <div className="row-between">
        <StatusLine id="editor-status" />
        <span className="count">{dirty ? "未保存" : "已同步"}</span>
      </div>
    </section>
  );
}
