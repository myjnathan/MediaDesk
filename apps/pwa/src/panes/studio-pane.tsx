import { useEffect, useState, type FormEvent } from "react";
import type { RemoteDraft } from "../../../../packages/core/src/contracts/remote-api.ts";
import { usePwaStore } from "../store.ts";
import { CardPreview } from "../card-preview.tsx";

function activeDraftOf(drafts: RemoteDraft[], activeDraftId: string | null): RemoteDraft | null {
  if (drafts.length === 0) return null;
  return drafts.find((draft) => draft.id === activeDraftId) ?? drafts[drafts.length - 1]!;
}

export function StudioPane() {
  const drafts = usePwaStore((state) => state.drafts);
  const activeDraftId = usePwaStore((state) => state.activeDraftId);
  const selectDraft = usePwaStore((state) => state.selectDraft);
  const rewrite = usePwaStore((state) => state.rewrite);
  const pushActiveDraft = usePwaStore((state) => state.pushActiveDraft);
  const rewriteStatus = usePwaStore((state) => state.rewriteStatus);
  const pushStatus = usePwaStore((state) => state.pushStatus);
  const [instruction, setInstruction] = useState("");
  const activeDraft = activeDraftOf(drafts, activeDraftId);

  useEffect(() => {
    if (activeDraft && activeDraft.id !== activeDraftId) selectDraft(activeDraft.id);
  }, [activeDraft, activeDraftId, selectDraft]);

  const submitRewrite = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await rewrite(instruction);
  };

  return (
    <div id="pwa-studio-pane" className="pwa-pane-stack">
      <section className="pwa-section">
        <div className="pwa-section-head">
          <h2>草稿</h2>
          <p>{drafts.length > 0 ? `${drafts.length} 篇草稿，点选后远程审阅` : "桌面端还没有草稿"}</p>
        </div>
        <div id="pwa-draft-list" className="pwa-draft-list">
          {drafts.map((draft) => (
            <button
              key={draft.id}
              type="button"
              className={`pwa-draft${draft.id === activeDraft?.id ? " is-active" : ""}`}
              data-draft-id={draft.id}
              aria-pressed={draft.id === activeDraft?.id}
              onClick={() => selectDraft(draft.id)}
            >
              <span className="pwa-draft-title">{draft.title}</span>
              <span className={`pwa-draft-state is-${draft.status}`}>
                {draft.status === "pushed" ? "已推送" : "草稿"}
              </span>
            </button>
          ))}
        </div>
      </section>

      {activeDraft ? (
        <>
          <section className="pwa-section">
            <div className="pwa-section-head">
              <h2 id="pwa-draft-title">{activeDraft.title}</h2>
              <p>远程改写会直接更新桌面端草稿。</p>
            </div>
            <form className="pwa-form" onSubmit={(event) => void submitRewrite(event)}>
              <label className="pwa-field">
                <span>改写指令</span>
                <input
                  id="pwa-rewrite-input"
                  type="text"
                  placeholder="例如：让第一段更口语化"
                  value={instruction}
                  onChange={(event) => setInstruction(event.target.value)}
                />
              </label>
              <div className="pwa-actions">
                <button id="pwa-rewrite-submit" type="submit" className="pwa-btn pwa-btn-primary">
                  远程改写
                </button>
                <button
                  id="pwa-push-draft"
                  type="button"
                  className="pwa-btn pwa-btn-ghost"
                  onClick={() => void pushActiveDraft()}
                >
                  Draft-First 推送
                </button>
              </div>
              <p id="pwa-rewrite-status" className="pwa-status" role="status">
                {rewriteStatus}
              </p>
              <p id="pwa-push-status" className="pwa-status" role="status">
                {pushStatus}
              </p>
            </form>
            <pre id="pwa-draft-markdown" className="pwa-draft-markdown">
              {activeDraft.markdown}
            </pre>
          </section>

          <section className="pwa-section">
            <div className="pwa-section-head">
              <h2>3:4 卡片预览</h2>
              <p>与桌面端同一排版引擎生成的 iPhone 预览。</p>
            </div>
            <CardPreview markdown={activeDraft.markdown} title={activeDraft.title} />
          </section>
        </>
      ) : null}
    </div>
  );
}
