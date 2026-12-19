import type { StyleCheckCode, StyleFinding, StyleStats } from "../../../shared/ipc-contract.ts";
import type { OpeningHookReport } from "../../../shared/ipc-studio-types.ts";

const CODE_LABELS: Record<StyleCheckCode, string> = {
  CLICHE: "陈词",
  FILLER: "填充",
  REDUNDANT_COLLOCATION: "重复",
  LONG_SENTENCE: "长句",
  REPEATED_OPENER: "句式",
};

const VERDICT_LABELS: Record<OpeningHookReport["verdict"], string> = {
  strong: "强",
  moderate: "中",
  weak: "弱",
};

interface StyleCheckPanelProps {
  findings: StyleFinding[];
  stats: StyleStats | null;
  hookSummary?: OpeningHookReport | null;
  onSelect(finding: StyleFinding): void;
}

export function StyleCheckPanel({ findings, stats, hookSummary, onSelect }: StyleCheckPanelProps) {
  return (
    <div className="style-check-panel" id="style-check-panel">
      {hookSummary ? (
        <div className="style-hook-summary" id="style-hook-summary" data-verdict={hookSummary.verdict}>
          <span>{`前 110 字钩子分：${hookSummary.score}/100 · ${VERDICT_LABELS[hookSummary.verdict]}`}</span>
          <span>{`张力信号：${hookSummary.hasTensionSignal ? "有" : "缺"}`}</span>
          {hookSummary.suggestedCutPct > 0 ? (
            <span>{`建议删减约 ${hookSummary.suggestedCutPct}% 冗余`}</span>
          ) : null}
          {hookSummary.suggestions.length > 0 ? (
            <ul className="style-hook-suggestions">
              {hookSummary.suggestions.map((suggestion, index) => (
                <li key={`${index}-${suggestion}`}>{suggestion}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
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
