import type {
  StudioTypographyCheckResponse,
  TypographyHunk,
} from "../../../shared/ipc-studio-types.ts";
import { useTypographyStore } from "../../stores/typography-store.ts";

function labelMap(report: StudioTypographyCheckResponse | null): Map<string, string> {
  const map = new Map<string, string>();
  for (const rule of report?.rules ?? []) map.set(rule.id, rule.label);
  return map;
}

export function TypographyPanel({ onSelect }: { onSelect(hunk: TypographyHunk): void }) {
  const open = useTypographyStore((state) => state.open);
  const loading = useTypographyStore((state) => state.loading);
  const report = useTypographyStore((state) => state.report);
  const enabled = useTypographyStore((state) => state.enabled);
  const accepted = useTypographyStore((state) => state.accepted);
  const runCheck = useTypographyStore((state) => state.runCheck);
  const setRule = useTypographyStore((state) => state.setRule);
  const toggleHunk = useTypographyStore((state) => state.toggleHunk);
  const applySelected = useTypographyStore((state) => state.applySelected);

  if (!open) return null;
  const labels = labelMap(report);
  const selectedCount = report
    ? report.hunks.filter((hunk) => accepted[hunk.id] !== false).length
    : 0;

  return (
    <section
      className="typography-panel"
      id="typography-panel"
      data-hunks={report ? report.hunks.length : 0}
    >
      <div className="typography-head">
        <h4>排版规范</h4>
        <div className="button-row wrap">
          <button
            id="btn-typography-check"
            type="button"
            className="btn small"
            disabled={loading}
            onClick={() => void runCheck()}
          >
            {loading ? "检查中…" : "检查"}
          </button>
          <button
            id="btn-typography-apply"
            type="button"
            className="btn small primary"
            disabled={selectedCount === 0}
            onClick={() => void applySelected()}
          >
            应用选中修改
          </button>
        </div>
      </div>
      {report ? (
        <ul className="typography-rules">
          {report.rules.map((rule) => {
            const count = report.counts[rule.id] ?? 0;
            return (
              <li
                key={rule.id}
                className="typography-rule"
                data-rule={rule.id}
                data-count={count}
                title={rule.description}
              >
                <label className="typography-rule-toggle">
                  <input
                    type="checkbox"
                    data-rule-toggle={rule.id}
                    checked={enabled[rule.id] !== false}
                    onChange={(event) => void setRule(rule.id, event.target.checked)}
                  />
                  <span>{rule.label}</span>
                </label>
                <span className="typography-rule-count">{count}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {report && report.hunks.length > 0 ? (
        <ul className="typography-hunks" id="typography-hunks">
          {report.hunks.map((hunk) => (
            <li
              key={hunk.id}
              className="typography-hunk"
              data-hunk-rule={hunk.rule}
              data-hunk-kind={hunk.kind}
              data-start={hunk.start}
              data-end={hunk.end}
            >
              <label className="typography-hunk-toggle">
                <input
                  type="checkbox"
                  data-hunk-id={hunk.id}
                  checked={accepted[hunk.id] !== false}
                  onChange={() => toggleHunk(hunk.id)}
                />
                <span className="typography-hunk-rule">{labels.get(hunk.rule) ?? hunk.rule}</span>
              </label>
              <button
                type="button"
                className="typography-hunk-span"
                title="在编辑器中定位"
                onClick={() => onSelect(hunk)}
              >
                <span className="typography-hunk-before">
                  {hunk.before === "" ? "插入" : hunk.before}
                </span>
                <span className="typography-hunk-arrow">→</span>
                <span className="typography-hunk-after">
                  {hunk.after === "" ? "删除" : hunk.after}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="typography-empty" id="typography-empty">
          {report ? "未发现需要规范的排版。" : "点击「检查」生成排版建议。"}
        </p>
      )}
    </section>
  );
}
