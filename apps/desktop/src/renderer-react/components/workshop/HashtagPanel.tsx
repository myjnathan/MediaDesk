import { useHashtagStore } from "../../stores/hashtag-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { StatusLine } from "../StatusLine.tsx";

export function HashtagPanel() {
  const open = useHashtagStore((state) => state.open);
  const sets = useHashtagStore((state) => state.sets);
  const profiles = useHashtagStore((state) => state.profiles);
  const activeSetId = useHashtagStore((state) => state.activeSetId);
  const name = useHashtagStore((state) => state.name);
  const platform = useHashtagStore((state) => state.platform);
  const tagsText = useHashtagStore((state) => state.tagsText);
  const rotationCount = useHashtagStore((state) => state.rotationCount);
  const audit = useHashtagStore((state) => state.audit);
  const saving = useHashtagStore((state) => state.saving);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const setName = useHashtagStore((state) => state.setName);
  const setPlatform = useHashtagStore((state) => state.setPlatform);
  const setTagsText = useHashtagStore((state) => state.setTagsText);
  const setRotationCount = useHashtagStore((state) => state.setRotationCount);
  const saveSet = useHashtagStore((state) => state.saveSet);
  const deleteSet = useHashtagStore((state) => state.deleteSet);
  const selectSet = useHashtagStore((state) => state.selectSet);
  const startNew = useHashtagStore((state) => state.startNew);
  const runAudit = useHashtagStore((state) => state.runAudit);
  const insert = useHashtagStore((state) => state.insert);
  const close = useHashtagStore((state) => state.close);

  if (!open) return null;

  const canInsert = Boolean(activeSetId) && Boolean(selectedDraftId) && !saving;

  return (
    <section className="hashtag-panel" id="hashtag-panel">
      <div className="section-head">
        <div>
          <h3>话题标签</h3>
          <p className="section-hint" id="hashtag-hint">
            {`本地话题标签库 · ${sets.length} 套`}
          </p>
        </div>
        <div className="button-row">
          <button id="btn-hashtag-new" type="button" className="btn small" onClick={startNew}>
            新建
          </button>
          <button
            id="btn-hashtag-save"
            type="button"
            className="btn small primary"
            disabled={saving}
            onClick={() => void saveSet()}
          >
            保存标签集
          </button>
          <button id="btn-hashtag-close" type="button" className="btn small ghost" onClick={close}>
            关闭
          </button>
        </div>
      </div>

      <div className="hashtag-editor">
        <label className="hashtag-control" htmlFor="hashtag-name">
          <span className="hashtag-control-label">名称</span>
          <input
            id="hashtag-name"
            className="text-input"
            value={name}
            placeholder="例如：AI 写作 · 干货"
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="hashtag-control" htmlFor="hashtag-platform">
          <span className="hashtag-control-label">平台</span>
          <select
            id="hashtag-platform"
            className="select"
            value={platform}
            onChange={(event) => setPlatform(event.target.value as typeof platform)}
          >
            {profiles.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.label}
              </option>
            ))}
          </select>
        </label>
        <label className="hashtag-control hashtag-control-wide" htmlFor="hashtag-tags">
          <span className="hashtag-control-label">标签（空格或逗号分隔）</span>
          <textarea
            id="hashtag-tags"
            className="text-area hashtag-tags-input"
            value={tagsText}
            placeholder="#AI写作 #提示词 #效率工具"
            onChange={(event) => setTagsText(event.target.value)}
          />
        </label>
      </div>

      <div className="hashtag-actions">
        <label className="hashtag-control hashtag-control-count" htmlFor="hashtag-count">
          <span className="hashtag-control-label">轮换数量</span>
          <input
            id="hashtag-count"
            className="text-input"
            type="number"
            min={1}
            value={rotationCount}
            onChange={(event) => setRotationCount(Number(event.target.value))}
          />
        </label>
        <button
          id="btn-hashtag-insert"
          type="button"
          className="btn small primary"
          disabled={!canInsert}
          onClick={() => void insert(false)}
        >
          插入正文
        </button>
        <button
          id="btn-hashtag-remove"
          type="button"
          className="btn small"
          disabled={!canInsert}
          onClick={() => void insert(true)}
        >
          从正文移除
        </button>
        <button
          id="btn-hashtag-audit"
          type="button"
          className="btn small"
          disabled={!selectedDraftId}
          onClick={() => void runAudit()}
        >
          审阅标签
        </button>
      </div>

      {audit ? (
        <div className="hashtag-audit" id="hashtag-audit">
          <p className="hashtag-audit-summary" id="hashtag-audit-summary">
            {`标签 ${audit.unique} 个 · 建议 ${audit.min}–${audit.max} 个`}
          </p>
          {audit.warnings.length > 0 ? (
            <ul className="hashtag-warnings" id="hashtag-audit-warnings">
              {audit.warnings.map((warning, index) => (
                <li
                  key={`${warning.code}-${index}`}
                  className={`hashtag-warning hashtag-warning-${warning.code}`}
                  data-code={warning.code}
                >
                  {warning.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty-line">标签数量与格式符合建议。</p>
          )}
        </div>
      ) : null}

      <div className="hashtag-set-list" id="hashtag-set-list">
        <span className="hashtag-control-label">已保存标签集</span>
        {sets.length === 0 ? (
          <p className="empty-line">还没有标签集，填写后保存即可复用。</p>
        ) : (
          sets.map((set) => (
            <div
              key={set.id}
              className="hashtag-set"
              data-set-id={set.id}
              data-active={set.id === activeSetId ? "true" : "false"}
            >
              <button
                id={`btn-hashtag-select-${set.id}`}
                type="button"
                className="hashtag-set-name"
                onClick={() => selectSet(set.id)}
              >
                {set.name}
              </button>
              <span className="hashtag-set-tags">{set.tags.join(" ")}</span>
              <div className="button-row">
                <button
                  id={`btn-hashtag-delete-${set.id}`}
                  type="button"
                  className="btn small ghost"
                  onClick={() => void deleteSet(set.id)}
                >
                  删除
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <StatusLine id="hashtag-status" />
    </section>
  );
}
