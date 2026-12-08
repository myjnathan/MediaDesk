import { useEffect, useMemo, useRef } from "react";
import type { StyleFinding, TypographyHunk } from "../../../shared/ipc-contract.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useProofreadStore } from "../../stores/proofread-store.ts";
import { useLinksStore } from "../../stores/links-store.ts";
import { useTitleScoreStore } from "../../stores/title-score-store.ts";
import { useTypographyStore } from "../../stores/typography-store.ts";
import { useOutlineStore } from "../../stores/outline-store.ts";
import { useTemplatesStore } from "../../stores/templates-store.ts";
import { editorContextLabel } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";
import { EditorToolbar } from "./EditorToolbar.tsx";
import { StyleCheckPanel } from "./StyleCheckPanel.tsx";
import { ProofreadPanel } from "./ProofreadPanel.tsx";
import { TypographyPanel } from "./TypographyPanel.tsx";
import { BacklinksPanel } from "./BacklinksPanel.tsx";
import { QuoteCardPanel } from "./QuoteCardPanel.tsx";
import { FollowCardPanel } from "./FollowCardPanel.tsx";
import { CodeCardPanel } from "./CodeCardPanel.tsx";
import { ChartCardPanel } from "./ChartCardPanel.tsx";
import { BrandKitPanel } from "./BrandKitPanel.tsx";
import { HashtagPanel } from "./HashtagPanel.tsx";
import { ThreadComposerPanel } from "./ThreadComposerPanel.tsx";
import { TitleScorePanel } from "./TitleScorePanel.tsx";
import { GoalPacePanel } from "./GoalPacePanel.tsx";
import { VersionHistoryPanel } from "./VersionHistoryPanel.tsx";
import { OutlinePanel } from "./OutlinePanel.tsx";
import { TemplatePanel } from "./TemplatePanel.tsx";
import { IllustrationPanel } from "./IllustrationPanel.tsx";
import { splitFocusSegments } from "../../domain/focus-mode.ts";
import { useFocusModeStore } from "../../stores/focus-mode-store.ts";

export function EditorPanel() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const dirty = useWorkshopStore((state) => state.editorDirty);
  const styleCheckOpen = useWorkshopStore((state) => state.styleCheckOpen);
  const styleFindings = useWorkshopStore((state) => state.styleFindings);
  const styleStats = useWorkshopStore((state) => state.styleStats);
  const proofreadOpen = useProofreadStore((state) => state.open);
  const updateEditor = useWorkshopStore((state) => state.updateEditor);
  const titleScoreOpen = useTitleScoreStore((state) => state.open);
  const typographyOpen = useTypographyStore((state) => state.open);
  const titleScoreReport = useTitleScoreStore((state) => state.report);
  const titleScoreLoading = useTitleScoreStore((state) => state.loading);
  const outlineOpen = useOutlineStore((state) => state.open);
  const backlinksOpen = useLinksStore((state) => state.open);
  const templateCaret = useTemplatesStore((state) => state.caretRequest);
  const clearTemplateCaret = useTemplatesStore((state) => state.clearCaret);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const focusMode = useFocusModeStore((state) => state.mode);
  const focusComposing = useFocusModeStore((state) => state.composing);
  const focusCaret = useFocusModeStore((state) => state.caret);
  const focusActive = focusMode !== "off" && !focusComposing;
  const focusSplit = useMemo(
    () => splitFocusSegments(editorContent, focusCaret, focusMode),
    [editorContent, focusCaret, focusMode],
  );

  const syncFocusCaret = (): void => {
    const node = editorRef.current;
    if (node) useFocusModeStore.getState().setCaret(node.selectionStart);
  };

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

  // Rescan proofreading when the draft changes while the panel is open.
  useEffect(() => {
    if (useProofreadStore.getState().open) void useProofreadStore.getState().scan();
  }, [selectedDraftId]);

  // Seed the caret whenever Focus Mode turns on or the draft changes.
  useEffect(() => {
    syncFocusCaret();
  }, [focusMode, selectedDraftId]);

  // Every caret/selection move re-derives the active segment.
  useEffect(() => {
    const onSelectionChange = (): void => {
      if (document.activeElement === editorRef.current) syncFocusCaret();
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, []);

  // ⌘⇧F toggles Focus Mode from anywhere in the Workshop.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      useFocusModeStore.getState().toggle();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Keep the overlay pinned to the textarea's wrap/scroll position.
  useEffect(() => {
    const node = editorRef.current;
    const mirror = mirrorRef.current;
    if (!node || !mirror) return;
    const syncScroll = (): void => {
      mirror.scrollTop = node.scrollTop;
      mirror.scrollLeft = node.scrollLeft;
    };
    syncScroll();
    node.addEventListener("scroll", syncScroll);
    return () => node.removeEventListener("scroll", syncScroll);
  }, [focusActive, focusSplit]);

  const selectStyleFinding = (finding: StyleFinding): void => {
    const node = editorRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(finding.start, finding.end);
  };

  const selectProofreadFinding = (finding: { start: number; end: number }): void => {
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

  const selectTypographyHunk = (hunk: TypographyHunk): void => {
    const node = editorRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(hunk.start, hunk.end);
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
      <div className="focus-editor-shell">
        {focusActive ? (
          <div id="focus-mirror" ref={mirrorRef} className="focus-mirror" aria-hidden="true">
            {focusSplit.segments.map((segment, index) => (
              <span
                key={index}
                className={segment.active ? "focus-active" : "focus-dim"}
                data-focus-active={segment.active ? "" : undefined}
              >
                {editorContent.slice(segment.start, segment.end)}
              </span>
            ))}
          </div>
        ) : null}
        <textarea
          id="draft-editor"
          ref={editorRef}
          className={`text-area editor-area${focusActive ? " focus-editor-ghost" : ""}`}
          value={editorContent}
          placeholder="在此编辑 Markdown 正文。"
          onChange={(event) => updateEditor(event.target.value, editorTitle)}
          onSelect={syncFocusCaret}
          onClick={syncFocusCaret}
          onKeyUp={syncFocusCaret}
          onMouseUp={syncFocusCaret}
          onCompositionStart={() => useFocusModeStore.getState().setComposing(true)}
          onCompositionEnd={(event) => {
            syncFocusCaret();
            useFocusModeStore.getState().setComposing(false);
            useFocusModeStore.getState().setCaret(event.currentTarget.selectionStart);
          }}
        />
      </div>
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
      {proofreadOpen ? (
        <>
          <ProofreadPanel onSelect={selectProofreadFinding} />
          <StatusLine id="proofread-status" />
        </>
      ) : null}
      {typographyOpen ? (
        <>
          <TypographyPanel onSelect={selectTypographyHunk} />
          <StatusLine id="typography-status" />
        </>
      ) : null}
      {backlinksOpen ? <BacklinksPanel /> : null}
      <OutlinePanel onSelect={selectOutlineHeading} />
      <IllustrationPanel />
      <TemplatePanel />
      <VersionHistoryPanel />
      <QuoteCardPanel />
      <FollowCardPanel />
      <CodeCardPanel />
      <ChartCardPanel />
      <BrandKitPanel />
      <HashtagPanel />
      <ThreadComposerPanel />
      <GoalPacePanel />
      <div className="row-between">
        <StatusLine id="editor-status" />
        <span className="count">{dirty ? "未保存" : "已同步"}</span>
      </div>
    </section>
  );
}
