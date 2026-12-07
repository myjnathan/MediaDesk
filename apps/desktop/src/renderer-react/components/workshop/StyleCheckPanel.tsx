import type { StyleCheckCode, StyleFinding, StyleStats } from "../../../shared/ipc-contract.ts";

const CODE_LABELS: Record<StyleCheckCode, string> = {
  CLICHE: "陈词",
  FILLER: "填充",
  REDUNDANT_COLLOCATION: "重复",
  LONG_SENTENCE: "长句",
  REPEATED_OPENER: "句式",
};

interface StyleCheckPanelProps {
  findings: StyleFinding[];
  stats: StyleStats | null;
  onSelect(finding: StyleFinding): void;
}

export function StyleCheckPanel({ findings, stats, onSelect }: StyleCheckPanelProps) {
  return (
    <div className="style-check-panel" id="style-check-panel">
      <div className="style-check-stats">
        <span>字数 {stats ? stats.characters : 0}</span>
        <span>句子 {stats ? stats.sentences : 0}</span>
        <span>平均 {stats ? stats.averageSentenceLength.toFixed(1) : "0.0"} 字/句</span>
        <span>长句占比 {stats ? Math.round(stats.longSentenceRatio * 100) : 0}%</span>
      </div>
      {findings.length === 0 ? (
        <p className="style-check-empty">未发现文风问题。</p>
      ) : (
        <ul className="style-check-list">
          {findings.map((finding, index) => (
            <li key={`${finding.code}-${finding.start}-${finding.end}-${index}`}>
              <button
                type="button"
                className={`style-finding style-finding--${finding.severity}`}
                data-code={finding.code}
                data-severity={finding.severity}
                data-start={finding.start}
                data-end={finding.end}
                title={finding.message}
                onClick={() => onSelect(finding)}
              >
                <span className="style-finding-code">{CODE_LABELS[finding.code]}</span>
                <span className="style-finding-text">{finding.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
