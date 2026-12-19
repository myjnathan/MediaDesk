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
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const editorDirty = useWorkshopStore((state) => state.editorDirty);
  const recentDrafts = draftsOf(snapshot).slice(0, 6);
  const canResume = Boolean(selectedDraftId) || recentDrafts.length > 0;

  const openMediaDrawer = () => {
    setActiveTab("workshop");
    useShellStore.getState().setWorkshopDrawer("media");
  };

  const openExportDrawer = () => {
    setActiveTab("workshop");
    useShellStore.getState().setWorkshopDrawer("export");
  };

  const openDraft = (draft: (typeof recentDrafts)[number]) => {
    if (draft.id !== selectedDraftId) {
      if (editorDirty) return;
      chooseDraft(draft);
    }
    openExportDrawer();
  };

  const resumeDraft = () => {
    if (!selectedDraftId) {
      const draft = recentDrafts[0];
      if (!draft || editorDirty) return;
      chooseDraft(draft);
    }
    openExportDrawer();
  };

  const startNewDraft = async () => {
    if (editorDirty) return;
    await createDraft();
    openExportDrawer();
  };

  return (
    <div className="today-bento">
      <section className="pane-section today-quick-actions">
        <div className="section-head">
          <h3>开始创作</h3>
          <div className="button-row wrap">
            <button
              id="btn-today-media"
              type="button"
              className="btn small"
              onClick={openMediaDrawer}
            >
              导入素材
            </button>
            {canResume ? (
              <button
                id="btn-today-resume"
                type="button"
                className="btn small primary"
                onClick={resumeDraft}
              >
                继续创作
              </button>
            ) : null}
            <button
              id="btn-today-new-draft"
              type="button"
              className="btn small"
              disabled={editorDirty}
              onClick={() => void startNewDraft()}
            >
              <Plus aria-hidden="true" size={13} strokeWidth={2} />
              新建草稿
            </button>
          </div>
        </div>
        {editorDirty ? (
          <p className="empty-line" role="status">
            当前草稿尚未保存。点「继续创作」返回编辑，保存后可新建或切换草稿。
          </p>
        ) : null}
      </section>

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
        </div>

        {recentDrafts.length === 0 ? (
          <p className="empty-line">还没有草稿，点顶部「新建草稿」或从上方爆款选题一键生成。</p>
        ) : (
          <div className="recent-draft-grid">
            {recentDrafts.map((draft) => (
              <button
                key={draft.id}
                type="button"
                className="recent-draft-card"
                disabled={editorDirty && draft.id !== selectedDraftId}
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
