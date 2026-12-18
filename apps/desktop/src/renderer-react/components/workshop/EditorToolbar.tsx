import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useOutlineStore } from "../../stores/outline-store.ts";
import { useFocusModeStore } from "../../stores/focus-mode-store.ts";
import { useShellStore } from "../../app-state.ts";

export function EditorToolbar() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const canUndo = useWorkshopStore((state) => state.canUndo);
  const canRedo = useWorkshopStore((state) => state.canRedo);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);
  const closeEditor = useWorkshopStore((state) => state.closeEditor);
  const historyOpen = useWorkshopStore((state) => state.historyOpen);
  const toggleHistory = useWorkshopStore((state) => state.toggleHistory);
  const outlineOpen = useOutlineStore((state) => state.open);
  const toggleOutline = useOutlineStore((state) => state.toggle);
  const focusMode = useFocusModeStore((state) => state.mode);
  const toggleFocusMode = useFocusModeStore((state) => state.toggle);
  const setFocusMode = useFocusModeStore((state) => state.setMode);
  const workshopDrawer = useShellStore((state) => state.workshopDrawer);
  const setWorkshopDrawer = useShellStore((state) => state.setWorkshopDrawer);
  const selected = selectedDraftId !== null;
  const wide = workshopDrawer === null;

  return (
    <div className="editor-toolbar">
      <div className="editor-toolbar-primary">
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
          id="btn-editor-wide"
          type="button"
          className="btn small"
          aria-pressed={wide}
          aria-label={wide ? "退出宽画布，展开工具抽屉" : "宽画布，收起工具抽屉"}
          title="宽画布：收起右侧工具抽屉"
          onClick={() => setWorkshopDrawer(wide ? "export" : null)}
        >
          宽画布
        </button>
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
            onChange={(event) => setFocusMode(event.target.value === "sentence" ? "sentence" : "paragraph")}
          >
            <option value="paragraph">整段</option>
            <option value="sentence">单句</option>
          </select>
        ) : null}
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
          id="btn-version-history"
          type="button"
          className="btn small"
          aria-pressed={historyOpen}
          disabled={!selected}
          onClick={toggleHistory}
        >
          历史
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
  );
}
