import { useEffect, useMemo, useRef } from "react";
import { Eye, FileDown, MessageCircle, PenLine } from "lucide-react";
import { useShellStore } from "../../app-state.ts";
import { useStudioStore } from "../../stores/studio-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useArticleImportStore } from "../../stores/article-import-store.ts";
import { useOutlineStore } from "../../stores/outline-store.ts";
import { useFocusModeStore } from "../../stores/focus-mode-store.ts";
import { editorContextLabel } from "../../domain/snapshot.ts";
import { splitFocusSegments } from "../../domain/focus-mode.ts";
import { StatusLine } from "../StatusLine.tsx";
import { EditorToolbar } from "./EditorToolbar.tsx";
import { OutlinePanel } from "./OutlinePanel.tsx";
import { PublicationPreview } from "./PublicationPreview.tsx";
import { VersionHistoryPanel } from "./VersionHistoryPanel.tsx";

export function EditorPanel() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const dirty = useWorkshopStore((state) => state.editorDirty);
  const updateEditor = useWorkshopStore((state) => state.updateEditor);
  const viewMode = useStudioStore((state) => state.viewMode);
  const setViewMode = useStudioStore((state) => state.setViewMode);
  const focusConversation = () => {
    const shell = useShellStore.getState();
    if (shell.sidebarCollapsed) shell.toggleSidebar();
    requestAnimationFrame(() => document.getElementById("chat-input")?.focus());
  };
  const setWorkshopDrawer = useShellStore((state) => state.setWorkshopDrawer);
  const outlineOpen = useOutlineStore((state) => state.open);
  const editorRef = useRef<HTMLTextAreaElement>(null);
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
    if (!outlineOpen) return;
    void useOutlineStore.getState().refresh(editorContent);
  }, [outlineOpen, editorContent, selectedDraftId]);

  useEffect(() => {
    syncFocusCaret();
  }, [focusMode, selectedDraftId]);

  useEffect(() => {
    const onSelectionChange = (): void => {
      if (document.activeElement === editorRef.current) syncFocusCaret();
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, []);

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

  const selectOutlineHeading = (start: number, end: number): void => {
    const node = editorRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(start, end);
  };

  const openArticleImport = (): void => {
    useArticleImportStore.getState().setOpen(true);
    setWorkshopDrawer("import");
  };

  if (selectedDraftId === null) {
    return (
      <section className="pane-section editor-panel editor-empty-canvas bento-card">
        <div className="editor-empty-body">
          <h3 className="editor-empty-title">今天想写什么？</h3>
          <p className="editor-empty-hint">
            说出主题和发布平台，初稿会在这里打开。你可以直接编辑，也可以让 Muse 继续修改。
          </p>
          <div className="button-row">
            <button
              id="btn-editor-empty-chat"
              type="button"
              className="btn primary"
              onClick={focusConversation}
            >
              <MessageCircle aria-hidden="true" size={14} strokeWidth={2} />
              和 Muse 开始创作
            </button>
            <button
              id="btn-editor-empty-import"
              type="button"
              className="btn"
              onClick={openArticleImport}
            >
              <FileDown aria-hidden="true" size={14} strokeWidth={1.8} />
              导入文章
            </button>
          </div>
        </div>
        <StatusLine id="editor-status" />
      </section>
    );
  }

  if (viewMode === "preview") {
    return <PublicationPreview />;
  }

  return (
    <section className="pane-section editor-panel bento-card">
      <div className="section-head">
        <div>
          <h3>草稿编辑器</h3>
          <p className="sr-only" id="editor-context">
            {editorContextLabel(selectedDraftId, editorTitle)}
          </p>
        </div>
        <div className="editor-head-actions">
          <div className="segmented-control pub-mode-toggle" role="group" aria-label="视图模式">
            <button
              id="btn-mode-preview"
              type="button"
              className="segmented-item"
              aria-pressed="false"
              onClick={() => setViewMode("preview")}
            >
              <Eye aria-hidden="true" size={13} strokeWidth={1.9} />
              成品预览
            </button>
            <button
              id="btn-mode-edit"
              type="button"
              className="segmented-item is-active"
              aria-pressed="true"
              onClick={() => setViewMode("edit")}
            >
              <PenLine aria-hidden="true" size={13} strokeWidth={1.9} />
              编辑原文
            </button>
          </div>
          <EditorToolbar />
        </div>
      </div>

      <input
        id="draft-title"
        className="text-input"
        value={editorTitle}
        placeholder="输入标题…"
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
          placeholder="在此编辑 Markdown 正文…"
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

      <OutlinePanel onSelect={selectOutlineHeading} />
      <VersionHistoryPanel />

      <div className="row-between">
        <StatusLine id="editor-status" />
        <span className="count">{dirty ? "未保存" : "已保存到本机"}</span>
      </div>
    </section>
  );
}
