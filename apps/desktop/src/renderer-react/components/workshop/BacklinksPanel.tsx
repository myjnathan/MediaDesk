import { useLinksStore } from "../../stores/links-store.ts";
import { StatusLine } from "../StatusLine.tsx";

function titleOf(value: string): string {
  return value.trim().length > 0 ? value : "未命名草稿";
}

export function BacklinksPanel() {
  const backlinks = useLinksStore((state) => state.backlinks);
  const unlinkedMentions = useLinksStore((state) => state.unlinkedMentions);
  const loading = useLinksStore((state) => state.loading);
  const jumpToDraft = useLinksStore((state) => state.jumpToDraft);
  const convertMention = useLinksStore((state) => state.convertMention);

  return (
    <div className="backlinks-panel" id="backlinks-panel">
      <section className="backlinks-section">
        <h4 className="backlinks-heading">
          链接提及 <span className="backlinks-count">{backlinks.length}</span>
        </h4>
        {backlinks.length === 0 ? (
          <p className="backlinks-empty">暂无链接提及。</p>
        ) : (
          <ul className="backlinks-list">
            {backlinks.map((mention, index) => (
              <li key={`backlink-${mention.draftId}-${mention.start}-${index}`}>
                <button
                  type="button"
                  className="backlink-entry"
                  data-draft-id={mention.draftId}
                  data-start={mention.start}
                  title={mention.context}
                  onClick={() => jumpToDraft(mention.draftId)}
                >
                  <span className="backlinks-entry-title">{titleOf(mention.draftTitle)}</span>
                  <span className="backlinks-context">{mention.context}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="backlinks-section">
        <h4 className="backlinks-heading">
          未链接提及 <span className="backlinks-count">{unlinkedMentions.length}</span>
        </h4>
        {unlinkedMentions.length === 0 ? (
          <p className="backlinks-empty">暂无未链接提及。</p>
        ) : (
          <ul className="backlinks-list">
            {unlinkedMentions.map((mention, index) => (
              <li key={`unlinked-${mention.draftId}-${mention.start}-${index}`}>
                <div
                  className="unlinked-entry"
                  data-draft-id={mention.draftId}
                  data-start={mention.start}
                >
                  <span className="backlinks-entry-title">{titleOf(mention.draftTitle)}</span>
                  <span className="backlinks-context">{mention.context}</span>
                  <button
                    type="button"
                    className="btn small"
                    data-convert-mention={mention.draftId}
                    onClick={() => void convertMention(mention)}
                  >
                    转为链接
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {loading ? <p className="backlinks-loading">正在计算关联…</p> : null}
      <StatusLine id="backlinks-status" />
    </div>
  );
}
