import type { IllustrationTarget } from "../../../shared/ipc-contract.ts";
import { useIllustrationStore } from "../../stores/illustration-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const TARGET_OPTIONS: ReadonlyArray<{ value: IllustrationTarget; label: string }> = [
  { value: "wechat-body", label: "公众号正文（横版）" },
  { value: "xhs", label: "小红书（3:4）" },
  { value: "wechat-cover", label: "公众号封面（≥2.35:1）" },
];

export function IllustrationPanel() {
  const open = useIllustrationStore((state) => state.open);
  const target = useIllustrationStore((state) => state.target);
  const limit = useIllustrationStore((state) => state.limit);
  const allowRepeat = useIllustrationStore((state) => state.allowRepeat);
  const loading = useIllustrationStore((state) => state.loading);
  const suggestions = useIllustrationStore((state) => state.suggestions);
  const choices = useIllustrationStore((state) => state.choices);
  const applied = useIllustrationStore((state) => state.applied);
  const setTarget = useIllustrationStore((state) => state.setTarget);
  const setLimit = useIllustrationStore((state) => state.setLimit);
  const setAllowRepeat = useIllustrationStore((state) => state.setAllowRepeat);
  const generate = useIllustrationStore((state) => state.generate);
  const insert = useIllustrationStore((state) => state.insert);
  const insertAll = useIllustrationStore((state) => state.insertAll);
  const swap = useIllustrationStore((state) => state.swap);
  const close = useIllustrationStore((state) => state.close);

  if (!open) return null;

  const pending = suggestions.filter((item) => !applied.includes(item.sectionIndex));

  return (
    <section className="illustration-panel" id="illustration-panel" data-loading={String(loading)}>
      <div className="section-head">
        <div>
          <h3>智能配图</h3>
          <p className="section-hint" id="illustration-summary">
            {loading
              ? "正在匹配素材…"
              : `${suggestions.length} 个章节 · ${applied.length} 张已插入`}
          </p>
        </div>
        <div className="button-row">
          <button id="btn-illustration-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="illustration-controls">
        <label className="illustration-field">
          <span className="illustration-field-label">平台画幅</span>
          <select
            id="illustration-target"
            className="select"
            value={target}
            onChange={(event) => setTarget(event.target.value as IllustrationTarget)}
          >
            {TARGET_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="illustration-field">
          <span className="illustration-field-label">章节上限</span>
          <input
            id="illustration-limit"
            className="text-input illustration-limit-input"
            type="number"
            min={1}
            max={20}
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          />
        </label>
        <label className="illustration-checkbox">
          <input
            id="illustration-allow-repeat"
            type="checkbox"
            checked={allowRepeat}
            onChange={(event) => setAllowRepeat(event.target.checked)}
          />
          允许重复用图
        </label>
        <div className="button-row">
          <button
            id="btn-generate-illustration"
            type="button"
            className="btn small primary"
            disabled={loading}
            onClick={() => void generate()}
          >
            生成配图建议
          </button>
          <button
            id="btn-insert-all-illustrations"
            type="button"
            className="btn small"
            disabled={pending.length === 0}
            onClick={insertAll}
          >
            全部插入
          </button>
        </div>
      </div>

      <StatusLine id="illustration-status" />

      {suggestions.length === 0 && !loading ? (
        <p className="section-hint" id="illustration-empty">
          点击「生成配图建议」按章节匹配本地素材。
        </p>
      ) : (
        <ul id="illustration-suggestions" className="illustration-list">
          {suggestions.map((suggestion) => {
            const index = choices[suggestion.sectionIndex] ?? 0;
            const pick = suggestion.picks[index] ?? suggestion.picks[0];
            const inserted = applied.includes(suggestion.sectionIndex);
            return (
              <li
                key={`${suggestion.sectionIndex}-${suggestion.sectionStart}`}
                className={inserted ? "illustration-card is-inserted" : "illustration-card"}
                data-section-index={suggestion.sectionIndex}
                data-asset-id={pick?.assetId ?? ""}
                data-applied={String(inserted)}
              >
                {pick ? (
                  <img
                    className="illustration-thumb"
                    src={pick.fileUrl}
                    alt={pick.alt}
                    loading="lazy"
                  />
                ) : null}
                <div className="illustration-meta">
                  <span className="illustration-heading">
                    {suggestion.heading || "（全文）"}
                  </span>
                  <span className="illustration-reason" data-reason={pick?.reason ?? ""}>
                    {pick?.reason ?? "无可用素材"}
                  </span>
                  <span
                    className="illustration-dims"
                    data-asset-dims={pick ? `${pick.width}×${pick.height}` : ""}
                  >
                    {pick ? `${pick.alt || pick.assetId} · ${pick.width}×${pick.height}` : ""}
                  </span>
                  <div className="button-row">
                    <button
                      type="button"
                      className="btn small illustration-insert"
                      data-insert-illustration={suggestion.sectionIndex}
                      disabled={inserted || !pick}
                      onClick={() => insert(suggestion.sectionIndex)}
                    >
                      {inserted ? "已插入" : "插入"}
                    </button>
                    <button
                      type="button"
                      className="btn small ghost illustration-swap"
                      data-swap-illustration={suggestion.sectionIndex}
                      disabled={suggestion.picks.length <= 1}
                      onClick={() => swap(suggestion.sectionIndex)}
                    >
                      换一张
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
