import { Plus } from "lucide-react";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { draftMeta, draftTitle, draftsOf } from "../../domain/snapshot.ts";
import { StatusLine } from "../StatusLine.tsx";

export function DraftPanel() {
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorTitle = useWorkshopStore((state) => state.editorTitle);
  const chooseDraft = useWorkshopStore((state) => state.chooseDraft);
  const createDraft = useWorkshopStore((state) => state.createDraft);
  const drafts = draftsOf(snapshot);

  return (
    <div className="side-block draft-strip">
      <div className="section-head">
        <h3>草稿</h3>
        <button id="btn-new-draft" type="button" className="btn small primary" onClick={() => void createDraft()}>
          <Plus aria-hidden="true" size={13} strokeWidth={2} />
          新建草稿
        </button>
      </div>
      <ul id="draft-list" className="draft-list draft-pill-strip">
        {drafts.length === 0 ? (
          <li className="empty-line">暂无草稿，点右上角新建或从今日爆款选题一键生成。</li>
        ) : (
          drafts.map((draft) => {
            const liveTitle = draft.id === selectedDraftId && editorTitle.trim().length > 0;
            return (
              <li key={draft.id} className={draft.id === selectedDraftId ? "draft-item selected" : "draft-item"}>
                <button
                  type="button"
                  className="draft-select"
                  data-draft-id={draft.id}
                  onClick={() => chooseDraft(draft)}
                >
                  {liveTitle ? editorTitle : draftTitle(draft)}
                </button>
                <span className="draft-meta">{draftMeta(draft)}</span>
              </li>
            );
          })
        )}
      </ul>
      <StatusLine id="draft-status-line" />
    </div>
  );
}
