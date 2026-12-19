import { ArrowUpRight, Plus } from "lucide-react";
import { useShellStore } from "../app-state.ts";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { draftMeta, draftTitle, draftsOf } from "../domain/snapshot.ts";
import { WritingGoalsPanel } from "../components/today/WritingGoalsPanel.tsx";
import { TodayHealthBanner } from "../components/today/TodayHealthBanner.tsx";
import { IdeaInboxPanel } from "../components/today/IdeaInboxPanel.tsx";
import { ViralTopicsSection } from "../components/today/ViralTopicsSection.tsx";

export function TodayPane() {
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const setActiveTab = useShellStore((state) => state.setActiveTab);
  const chooseDraft = useWorkshopStore((state) => state.chooseDraft);
  const createDraft = useWorkshopStore((state) => state.createDraft);
  const recentDrafts = draftsOf(snapshot).slice(0, 6);

  const openDraft = (draft: (typeof recentDrafts)[number]) => {
    chooseDraft(draft);
    setActiveTab("workshop");
  };

  const startNewDraft = async () => {
    await createDraft();
    setActiveTab("workshop");
  };

  return (
    <div className="today-bento">
      <TodayHealthBanner />
      <div className="today-bento-top">
        <WritingGoalsPanel />
        <IdeaInboxPanel />
      </div>

      <div className="today-bento-featured">
        <ViralTopicsSection />
      </div>

      <section className="pane-section today-recent-drafts" id="today-recent-drafts">
        <div className="section-head">
          <h3>最近草稿</h3>
          <button
            id="btn-today-new-draft"
            type="button"
            className="btn small"
            onClick={() => void startNewDraft()}
          >
            <Plus aria-hidden="true" size={13} strokeWidth={2} />
            新建草稿
          </button>
        </div>

        {recentDrafts.length === 0 ? (
          <p className="empty-line">还没有草稿，点右上角「新建草稿」或从上方爆款选题一键生成。</p>
        ) : (
          <div className="recent-draft-grid">
            {recentDrafts.map((draft) => (
              <button
                key={draft.id}
                type="button"
                className="recent-draft-card"
                onClick={() => openDraft(draft)}
              >
                <div className="recent-draft-head">
                  <span className="recent-draft-title">{draftTitle(draft)}</span>
                  <ArrowUpRight aria-hidden="true" size={14} strokeWidth={1.8} />
                </div>
                <span className="recent-draft-meta">{draftMeta(draft)}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
