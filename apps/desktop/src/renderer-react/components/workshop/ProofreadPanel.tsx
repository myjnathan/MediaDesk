import type { ProofreadFinding } from "../../../shared/ipc-contract.ts";
import { useProofreadStore } from "../../stores/proofread-store.ts";

interface ProofreadPanelProps {
  onSelect(finding: ProofreadFinding): void;
}

export function ProofreadPanel({ onSelect }: ProofreadPanelProps) {
  const findings = useProofreadStore((state) => state.findings);
  const total = useProofreadStore((state) => state.total);
  const loading = useProofreadStore((state) => state.loading);
  const applying = useProofreadStore((state) => state.applying);
  const scan = useProofreadStore((state) => state.scan);
  const apply = useProofreadStore((state) => state.apply);
  const ignore = useProofreadStore((state) => state.ignore);
  const close = useProofreadStore((state) => state.close);

  return (
    <section className="proofread-panel" id="proofread-panel">
      <div className="section-head">
        <div>
          <h3>
            校对
            <span className="proofread-count" id="proofread-count" data-total={total}>
              {total}
            </span>
          </h3>
          <p className="section-hint" id="proofread-hint">
            本地错别字与易混词 · 点击定位
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-proofread-rescan"
            type="button"
            className="btn small"
            disabled={loading}
            onClick={() => void scan()}
          >
            {loading ? "检测中" : "重新检测"}
          </button>
          <button id="btn-proofread-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      {findings.length === 0 ? (
        <p className="empty-line" id="proofread-empty">
          未发现错别字或易混词。
        </p>
      ) : (
        <ul className="proofread-list" id="proofread-list">
          {findings.map((finding) => (
            <li
              key={finding.id}
              className="proofread-item"
              data-finding-id={finding.id}
              data-rule-id={finding.ruleId}
            >
              <button
                type="button"
                className="proofread-finding"
                data-start={finding.start}
                data-end={finding.end}
                title={finding.message}
                onClick={() => onSelect(finding)}
              >
                <span className="proofread-pair">
                  <span className="proofread-before">{finding.before}</span>
                  <span className="proofread-arrow">→</span>
                  <span className="proofread-after">{finding.suggestion}</span>
                </span>
                <span className="proofread-message">{finding.message}</span>
              </button>
              <div className="proofread-actions">
                <button
                  type="button"
                  className="btn small primary"
                  data-action="apply"
                  disabled={applying}
                  onClick={() => void apply(finding)}
                >
                  应用
                </button>
                <button
                  type="button"
                  className="btn small ghost"
                  data-action="ignore"
                  onClick={() => void ignore(finding)}
                >
                  忽略
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
