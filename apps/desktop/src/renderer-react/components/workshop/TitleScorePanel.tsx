import type { TitleScoreReport } from "../../../shared/ipc-studio-types.ts";

const CODE_LABELS: Record<string, string> = {
  TITLE_CLICKBAIT: "诱导",
  TITLE_PUNCT_ABUSE: "标点",
  TITLE_TOO_LONG: "长度",
};

function verdictOf(score: number): string {
  if (score >= 80) return "标题质量良好";
  if (score >= 55) return "还可以再打磨";
  return "建议按提示改进";
}

interface TitleScorePanelProps {
  report: TitleScoreReport | null;
  loading: boolean;
  onSelect(start: number, end: number): void;
}

export function TitleScorePanel({ report, loading, onSelect }: TitleScorePanelProps) {
  const score = report ? report.score : 0;
  const tone = score >= 80 ? "good" : "warn";
  return (
    <section
      className="title-score-panel"
      id="title-score-panel"
      data-title={report ? report.title : ""}
      data-loading={loading ? "true" : "false"}
    >
      <div className="title-score-head">
        <span className="title-score-gauge" data-tone={tone}>
          <span className="title-score-value" id="title-score-value">
            {score}
          </span>
          <span className="title-score-max">/100</span>
        </span>
        <span className="title-score-verdict">{verdictOf(score)}</span>
      </div>
      {report ? (
        <>
          <ul className="title-score-dims">
            {report.dimensions.map((dimension) => {
              const fillStyle = {
                width: `${Math.round((dimension.score / dimension.max) * 100)}%`,
              };
              return (
                <li
                  key={dimension.key}
                  className="title-score-dim"
                  data-key={dimension.key}
                  data-score={dimension.score}
                  data-max={dimension.max}
                >
                  <span className="title-score-dim-label">{dimension.label}</span>
                  <span className="title-score-dim-track">
                    <span className="title-score-dim-fill" style={fillStyle} />
                  </span>
                  <span className="title-score-dim-value">
                    {dimension.score}/{dimension.max}
                  </span>
                </li>
              );
            })}
          </ul>
          {report.findings.length > 0 ? (
            <ul className="title-score-findings">
              {report.findings.map((finding) => (
                <li key={`${finding.code}-${finding.start}-${finding.end}`}>
                  <button
                    type="button"
                    className={`title-finding title-finding--${finding.severity}`}
                    data-code={finding.code}
                    data-tone={finding.severity}
                    data-start={finding.start}
                    data-end={finding.end}
                    title={finding.message}
                    onClick={() => onSelect(finding.start, finding.end)}
                  >
                    <span className="title-finding-code">
                      {CODE_LABELS[finding.code] ?? finding.code}
                    </span>
                    <span className="title-finding-text">{finding.message}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {report.suggestions.length > 0 ? (
            <ul className="title-score-suggestions">
              {report.suggestions.map((suggestion, index) => (
                <li key={`${suggestion.id}-${index}`}>
                  {suggestion.start !== undefined && suggestion.end !== undefined ? (
                    <button
                      type="button"
                      className="title-suggestion"
                      data-id={suggestion.id}
                      onClick={() => onSelect(suggestion.start!, suggestion.end!)}
                    >
                      {suggestion.text}
                    </button>
                  ) : (
                    <span className="title-suggestion is-static" data-id={suggestion.id}>
                      {suggestion.text}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="title-score-empty">标题已具备主要要素。</p>
          )}
        </>
      ) : (
        <p className="title-score-empty">
          {loading ? "正在评分…" : "输入标题后实时评分。"}
        </p>
      )}
    </section>
  );
}
