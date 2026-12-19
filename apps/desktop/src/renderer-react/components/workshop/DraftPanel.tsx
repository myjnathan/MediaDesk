import { useLayoutEffect, useRef } from "react";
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
  const strip = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const list = strip.current;
    const item = list?.querySelector(".selected");
    if (!list || !item) return;
    const box = list.getBoundingClientRect();
    const selected = item.getBoundingClientRect();
    if (selected.left < box.left) list.scrollLeft += selected.left - box.left;
    else if (selected.right > box.right) list.scrollLeft += selected.right - box.right;
  }, [selectedDraftId, drafts.length]);

  return (
    <div className={`side-block draft-strip${drafts.length === 0 ? " is-empty" : ""}`}>
      <div className="draft-strip-bar">
        <span className="draft-strip-label">草稿</span>
        <ul ref={strip} id="draft-list" className="draft-list draft-pill-strip">
          {drafts.length === 0 ? (
            <li className="empty-line draft-empty-inline">还没有草稿</li>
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
                  <span className="draft-meta">{draft.source === "local" && draft.status === "draft" ? "本机" : draftMeta(draft)}</span>
                </li>
              );
            })
          )}
        </ul>
        <button id="btn-new-draft" type="button" className="btn small primary draft-new-btn" onClick={() => void createDraft()}>
          <Plus aria-hidden="true" size={13} strokeWidth={2} />
          新建草稿
        </button>
      </div>
      <StatusLine id="draft-status-line" />
    </div>
  );
}
