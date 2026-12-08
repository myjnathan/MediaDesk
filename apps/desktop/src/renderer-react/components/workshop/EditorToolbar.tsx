import type { RefObject } from "react";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useMediaStore } from "../../stores/media-store.ts";
import { useReviewStore } from "../../stores/review-store.ts";
import { useLinksStore } from "../../stores/links-store.ts";
import { useQuoteCardStore } from "../../stores/quote-card-store.ts";
import { useFollowCardStore } from "../../stores/follow-card-store.ts";
import { useCodeCardStore } from "../../stores/code-card-store.ts";
import { useChartCardStore } from "../../stores/chart-card-store.ts";
import { useBrandKitStore } from "../../stores/brand-kit-store.ts";
import { useHashtagStore } from "../../stores/hashtag-store.ts";
import { useProofreadStore } from "../../stores/proofread-store.ts";
import { useCoverStore } from "../../stores/cover-store.ts";
import { useCollageStore } from "../../stores/collage-store.ts";
import { useMockupStore } from "../../stores/mockup-store.ts";
import { useTitleScoreStore } from "../../stores/title-score-store.ts";
import { useTypographyStore } from "../../stores/typography-store.ts";
import { useThreadStore } from "../../stores/thread-store.ts";
import { useOutlineStore } from "../../stores/outline-store.ts";
import { useIllustrationStore } from "../../stores/illustration-store.ts";
import { useTemplatesStore } from "../../stores/templates-store.ts";
import { useBulkCreateStore } from "../../stores/bulk-create-store.ts";
import { useIdeasStore } from "../../stores/ideas-store.ts";
import { useFocusModeStore } from "../../stores/focus-mode-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";

export function EditorToolbar({
  editorRef,
}: {
  editorRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const canUndo = useWorkshopStore((state) => state.canUndo);
  const canRedo = useWorkshopStore((state) => state.canRedo);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);
  const runStyleCheck = useWorkshopStore((state) => state.runStyleCheck);
  const closeEditor = useWorkshopStore((state) => state.closeEditor);
  const historyOpen = useWorkshopStore((state) => state.historyOpen);
  const toggleHistory = useWorkshopStore((state) => state.toggleHistory);
  const openMediaLibrary = useMediaStore((state) => state.openDrawer);
  const backlinksOpen = useLinksStore((state) => state.open);
  const toggleBacklinks = useLinksStore((state) => state.toggle);
  const titleScoreOpen = useTitleScoreStore((state) => state.open);
  const toggleTitleScore = useTitleScoreStore((state) => state.toggle);
  const typographyOpen = useTypographyStore((state) => state.open);
  const toggleTypography = useTypographyStore((state) => state.toggle);
  const outlineOpen = useOutlineStore((state) => state.open);
  const toggleOutline = useOutlineStore((state) => state.toggle);
  const illustrationOpen = useIllustrationStore((state) => state.open);
  const toggleIllustration = useIllustrationStore((state) => state.toggle);
  const openBulkCreate = useBulkCreateStore((state) => state.openPanel);
  const focusMode = useFocusModeStore((state) => state.mode);
  const toggleFocusMode = useFocusModeStore((state) => state.toggle);
  const setFocusMode = useFocusModeStore((state) => state.setMode);
  const hashtagOpen = useHashtagStore((state) => state.open);
  const proofreadOpen = useProofreadStore((state) => state.open);
  const selected = selectedDraftId !== null;

  const saveSelectedPassage = (): void => {
    const node = editorRef.current;
    if (!node || !selectedDraftId) return;
    void useReviewStore.getState().savePassage({
      draftId: selectedDraftId,
      markdown: editorContent,
      start: node.selectionStart,
      end: node.selectionEnd,
      title: editorTitle,
    });
  };

  const saveAsIdea = (): void => {
    const node = editorRef.current;
    const selection = node ? editorContent.slice(node.selectionStart, node.selectionEnd) : "";
    const note = (selection.length > 0 ? selection : editorContent).trim().slice(0, 4000);
    const title = (editorTitle.trim() || note.split("\n")[0]?.trim() || "").slice(0, 200);
    void useIdeasStore
      .getState()
      .create({ title, note })
      .then((ok) => {
        if (ok) {
          useWorkspaceStore
            .getState()
            .setStatus("draft-status-line", "已存为灵感，可在「今日」的灵感收件箱查看。", "ok");
        }
      });
  };

  const openQuoteCard = (): void => {
    const node = editorRef.current;
    const text = node ? editorContent.slice(node.selectionStart, node.selectionEnd) : "";
    useQuoteCardStore.getState().openFromSelection(text);
  };

  const openFollowCard = (): void => {
    useFollowCardStore.getState().openPanel();
  };

  const openCodeCard = (): void => {
    const node = editorRef.current;
    const text = node ? editorContent.slice(node.selectionStart, node.selectionEnd) : "";
    useCodeCardStore.getState().openFromSelection(text, selectedDraftId);
  };

  const openChartCard = (): void => {
    useChartCardStore.getState().openPanel(selectedDraftId);
  };

  const openBrandKit = (): void => {
    useBrandKitStore.getState().openPanel();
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

  const openTemplateInsert = (): void => {
    const node = editorRef.current;
    const start = node ? node.selectionStart : editorContent.length;
    const end = node ? node.selectionEnd : editorContent.length;
    useTemplatesStore.getState().openInsert(start, end);
  };

  return (
    <div className="button-row wrap">
      <button
        id="btn-focus-mode"
        type="button"
        className="btn small"
        aria-pressed={focusMode !== "off"}
        disabled={!selected}
        title="专注模式 (⌘⇧F)"
        onClick={toggleFocusMode}
      >
        专注模式
      </button>
      {focusMode !== "off" ? (
        <select
          id="focus-mode-kind"
          className="select"
          aria-label="专注范围"
          value={focusMode}
          onChange={(event) =>
            setFocusMode(event.target.value === "sentence" ? "sentence" : "paragraph")
          }
        >
          <option value="paragraph">整段</option>
          <option value="sentence">单句</option>
        </select>
      ) : null}
      <button id="btn-open-media-library" type="button" className="btn small" onClick={openMediaLibrary}>插入素材</button>
      <button
        id="btn-style-check"
        type="button"
        className="btn small"
        disabled={!selected}
        onClick={() => void runStyleCheck()}
      >
        文风检查
      </button>
      <button id="btn-proofread" type="button" className="btn small" aria-pressed={proofreadOpen} disabled={!selected} onClick={() => useProofreadStore.getState().toggle()}>校对</button>
      <button
        id="btn-typography"
        type="button"
        className="btn small"
        aria-pressed={typographyOpen}
        disabled={!selected}
        onClick={toggleTypography}
      >
        排版规范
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
        id="btn-follow-card"
        type="button"
        className="btn small"
        onClick={openFollowCard}
      >
        关注卡片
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
        id="btn-chart-card"
        type="button"
        className="btn small"
        onClick={openChartCard}
      >
        数据图表
      </button>
      <button id="btn-brand-kit" type="button" className="btn small" onClick={openBrandKit}>
        品牌资料
      </button>
      <button id="btn-hashtag" type="button" className="btn small" aria-pressed={hashtagOpen} disabled={!selected} onClick={() => useHashtagStore.getState().toggle()}>
        话题标签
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
        id="btn-bulk-create"
        type="button"
        className="btn small"
        onClick={openBulkCreate}
      >
        批量卡片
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
        id="btn-illustration"
        type="button"
        className="btn small"
        aria-pressed={illustrationOpen}
        disabled={!selected}
        onClick={toggleIllustration}
      >
        智能配图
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
        id="btn-save-idea"
        type="button"
        className="btn small"
        disabled={!selected}
        onClick={saveAsIdea}
      >
        存为灵感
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
        onClick={openTemplateInsert}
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
  );
}
