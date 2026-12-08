import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useTemplatesStore } from "../../stores/templates-store.ts";
import { useArticleImportStore } from "../../stores/article-import-store.ts";
import { useDraftLibraryStore } from "../../stores/draft-library-store.ts";
import { draftMeta, draftTitle, draftsOf } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";

export function DraftPanel() {
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const chooseDraft = useWorkshopStore((state) => state.chooseDraft);
  const createDraft = useWorkshopStore((state) => state.createDraft);
  const toggleArticleImport = () =>
    useArticleImportStore.getState().setOpen(!useArticleImportStore.getState().open);
  const toggleLibrary = () =>
    useDraftLibraryStore.getState().setOpen(!useDraftLibraryStore.getState().open);
  const drafts = draftsOf(snapshot);

  return (
    <div className="side-block">
      <div className="section-head">
        <h3>草稿</h3>
        <div className="button-row">
          <button
            id="btn-draft-library"
            type="button"
            className="btn small"
            onClick={toggleLibrary}
          >
            总表
          </button>
          <button
            id="btn-article-import"
            type="button"
            className="btn small"
            onClick={toggleArticleImport}
          >
            导入文章
          </button>
          <button
            id="btn-new-from-template"
            type="button"
            className="btn small"
            onClick={() => void useTemplatesStore.getState().createDraftFromTemplate()}
          >
            从模板新建
          </button>
          <button id="btn-new-draft" type="button" className="btn small" onClick={() => void createDraft()}>
            新建草稿
          </button>
        </div>
      </div>
      <ul id="draft-list" className="draft-list">
        {drafts.length === 0 ? (
          <li className="empty-line">暂无导入草稿。</li>
        ) : (
          drafts.map((draft) => (
            <li key={draft.id} className={draft.id === selectedDraftId ? "draft-item selected" : "draft-item"}>
              <button
                type="button"
                className="draft-select"
                data-draft-id={draft.id}
                onClick={() => chooseDraft(draft)}
              >
                {draftTitle(draft)}
              </button>
              <span className="draft-meta">{draftMeta(draft)}</span>
            </li>
          ))
        )}
      </ul>
      <StatusLine id="draft-status-line" />
    </div>
  );
}
