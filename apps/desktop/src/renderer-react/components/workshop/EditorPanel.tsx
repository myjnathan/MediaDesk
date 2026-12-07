import { useEffect, useRef } from "react";
import type { StyleFinding } from "../../../shared/ipc-contract.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { useReviewStore } from "../../stores/review-store.ts";
import { useLinksStore } from "../../stores/links-store.ts";
import { useQuoteCardStore } from "../../stores/quote-card-store.ts";
import { useCodeCardStore } from "../../stores/code-card-store.ts";
import { useCoverStore } from "../../stores/cover-store.ts";
import { useCollageStore } from "../../stores/collage-store.ts";
import { useMockupStore } from "../../stores/mockup-store.ts";
import { useTitleScoreStore } from "../../stores/title-score-store.ts";
import { useThreadStore } from "../../stores/thread-store.ts";
import { useOutlineStore } from "../../stores/outline-store.ts";
import { useTemplatesStore } from "../../stores/templates-store.ts";
import { editorContextLabel } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";
import { StyleCheckPanel } from "./StyleCheckPanel.tsx";
import { BacklinksPanel } from "./BacklinksPanel.tsx";
import { QuoteCardPanel } from "./QuoteCardPanel.tsx";
import { CodeCardPanel } from "./CodeCardPanel.tsx";
import { ThreadComposerPanel } from "./ThreadComposerPanel.tsx";
import { TitleScorePanel } from "./TitleScorePanel.tsx";
import { GoalPacePanel } from "./GoalPacePanel.tsx";
import { VersionHistoryPanel } from "./VersionHistoryPanel.tsx";
import { OutlinePanel } from "./OutlinePanel.tsx";
import { TemplatePanel } from "./TemplatePanel.tsx";

export function EditorPanel() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const dirty = useWorkshopStore((state) => state.editorDirty);
  const canUndo = useWorkshopStore((state) => state.canUndo);
  const canRedo = useWorkshopStore((state) => state.canRedo);
  const styleCheckOpen = useWorkshopStore((state) => state.styleCheckOpen);
  const styleFindings = useWorkshopStore((state) => state.styleFindings);
  const styleStats = useWorkshopStore((state) => state.styleStats);
  const updateEditor = useWorkshopStore((state) => state.updateEditor);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);
  const runStyleCheck = useWorkshopStore((state) => state.runStyleCheck);
  const savePassage = useReviewStore((state) => state.savePassage);
  const closeEditor = useWorkshopStore((state) => state.closeEditor);
  const openMediaLibrary = useMediaStore((state) => state.openDrawer);
  const backlinksOpen = useLinksStore((state) => state.open);
  const toggleBacklinks = useLinksStore((state) => state.toggle);
  const titleScoreOpen = useTitleScoreStore((state) => state.open);
  const titleScoreReport = useTitleScoreStore((state) => state.report);
  const titleScoreLoading = useTitleScoreStore((state) => state.loading);
  const toggleTitleScore = useTitleScoreStore((state) => state.toggle);
  const historyOpen = useWorkshopStore((state) => state.historyOpen);
  const toggleHistory = useWorkshopStore((state) => state.toggleHistory);
  const outlineOpen = useOutlineStore((state) => state.open);
  const toggleOutline = useOutlineStore((state) => state.toggle);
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

  const selected = selectedDraftId !== null;

  const selectStyleFinding = (finding: StyleFinding): void => {
    const node = editorRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(finding.start, finding.end);
  };

  const saveSelectedPassage = (): void => {
    const node = editorRef.current;
    if (!node || !selectedDraftId) return;
    void savePassage({
      draftId: selectedDraftId,
      markdown: editorContent,
      start: node.selectionStart,
      end: node.selectionEnd,
      title: editorTitle,
    });
  };

  const openQuoteCard = (): void => {
    const node = editorRef.current;
    const text = node
      ? editorContent.slice(node.selectionStart, node.selectionEnd)
      : "";
    useQuoteCardStore.getState().openFromSelection(text);
  };

  const openCodeCard = (): void => {
    const node = editorRef.current;
    const text = node
      ? editorContent.slice(node.selectionStart, node.selectionEnd)
      : "";
    useCodeCardStore.getState().openFromSelection(text, selectedDraftId);
  };

  const openCover = (): void => {
    useCoverStore.getState().openPanel(editorTitle);
  };

  const openCollage = (): void => {
    useCollageStore.getState().openPanel();
  };

  const openMockup = (): void => {
    useMockupStore.getState().openPanel();
  };

  const openThreadComposer = (): void => {
    const node = editorRef.current;
    const selection =
      node && node.selectionStart !== node.selectionEnd
        ? editorContent.slice(node.selectionStart, node.selectionEnd)
        : editorContent;
    useThreadStore.getState().openPanel(selection, selectedDraftId);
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
        <div className="button-row wrap">
          <button
            id="btn-open-media-library"
            type="button"
            className="btn small"
            onClick={openMediaLibrary}
          >
            插入素材
          </button>
          <button
            id="btn-style-check"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={() => void runStyleCheck()}
          >
            文风检查
          </button>
          <button
            id="btn-title-score"
            type="button"
            className="btn small"
            aria-pressed={titleScoreOpen}
            disabled={!selected}
            onClick={toggleTitleScore}
          >
            标题评分
          </button>
          <button
            id="btn-quote-card"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={openQuoteCard}
          >
            生成金句卡片
          </button>
          <button
            id="btn-code-card"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={openCodeCard}
          >
            生成代码卡片
          </button>
          <button
            id="btn-thread-split"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={openThreadComposer}
          >
            拆分为 X 串推
          </button>
          <button
            id="btn-open-cover"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={openCover}
          >
            封面
          </button>
          <button
            id="btn-open-collage"
            type="button"
            className="btn small"
            onClick={openCollage}
          >
            拼版
          </button>
          <button
            id="btn-open-mockup"
            type="button"
            className="btn small"
            onClick={openMockup}
          >
            样机
          </button>
          <button
            id="btn-version-history"
            type="button"
            className="btn small"
            aria-pressed={historyOpen}
            disabled={!selected}
            onClick={toggleHistory}
          >
            版本历史
          </button>
          <button
            id="btn-backlinks"
            type="button"
            className="btn small"
            aria-pressed={backlinksOpen}
            disabled={!selected}
            onClick={toggleBacklinks}
          >
            关联
          </button>
          <button
            id="btn-outline"
            type="button"
            className="btn small"
            aria-pressed={outlineOpen}
            disabled={!selected}
            onClick={toggleOutline}
          >
            大纲
          </button>
          <button
            id="btn-save-review"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={saveSelectedPassage}
          >
            存为回顾素材
          </button>
          <button
            id="btn-save-template"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={() => void useTemplatesStore.getState().saveFromEditor()}
          >
            保存为模板
          </button>
          <button
            id="btn-insert-template"
            type="button"
            className="btn small"
            disabled={!selected}
            onClick={() => {
              const node = editorRef.current;
              const start = node ? node.selectionStart : editorContent.length;
              const end = node ? node.selectionEnd : editorContent.length;
              useTemplatesStore.getState().openInsert(start, end);
            }}
          >
            插入模板
          </button>
          <button
            id="btn-editor-save"
            type="button"
            className="btn small primary"
            disabled={!selected}
            onClick={() => void submitEditorAction("save")}
          >
            保存
          </button>
          <button
            id="btn-editor-undo"
            type="button"
            className="btn small"
            disabled={!selected || !canUndo}
            onClick={() => void submitEditorAction("undo")}
          >
            撤销
          </button>
          <button
            id="btn-editor-redo"
            type="button"
            className="btn small"
            disabled={!selected || !canRedo}
            onClick={() => void submitEditorAction("redo")}
          >
            重做
          </button>
          <button
            id="btn-editor-close"
            type="button"
            className="btn small ghost"
            disabled={!selected}
            onClick={closeEditor}
          >
            关闭
          </button>
        </div>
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
      <TemplatePanel />
      <VersionHistoryPanel />
      <QuoteCardPanel />
      <CodeCardPanel />
      <ThreadComposerPanel />
      <GoalPacePanel />
      <div className="row-between">
        <StatusLine id="editor-status" />
        <span className="count">{dirty ? "未保存" : "已同步"}</span>
      </div>
    </section>
  );
}
