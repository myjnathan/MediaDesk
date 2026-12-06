import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { editorContextLabel } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";

export function EditorPanel() {
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const editorContent = useWorkshopStore((state) => state.editorContent);
  const dirty = useWorkshopStore((state) => state.editorDirty);
  const canUndo = useWorkshopStore((state) => state.canUndo);
  const canRedo = useWorkshopStore((state) => state.canRedo);
  const updateEditor = useWorkshopStore((state) => state.updateEditor);
  const submitEditorAction = useWorkshopStore((state) => state.submitEditorAction);
  const closeEditor = useWorkshopStore((state) => state.closeEditor);

  const selected = selectedDraftId !== null;

  return (
    <section className="pane-section editor-panel bento-card">
      <div className="section-head">
        <div>
          <h3>草稿编辑器</h3>
          <p className="section-hint" id="editor-context">
            {editorContextLabel(selectedDraftId, editorTitle)}
          </p>
        </div>
        <div className="button-row">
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
        className="text-input"
        value={editorTitle}
        placeholder="草稿标题"
        onChange={(event) => updateEditor(editorContent, event.target.value)}
      />
      <textarea
        id="draft-editor"
        className="text-area editor-area"
        value={editorContent}
        placeholder="在此编辑 Markdown 正文。"
        onChange={(event) => updateEditor(event.target.value, editorTitle)}
      />
      <div className="row-between">
        <StatusLine id="editor-status" />
        <span className="count">{dirty ? "未保存" : "已同步"}</span>
      </div>
    </section>
  );
}
