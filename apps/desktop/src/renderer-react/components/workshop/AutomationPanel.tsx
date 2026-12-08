import { useEffect } from "react";
import type {
  AutomationActionId,
  AutomationExecution,
} from "../../../shared/ipc-automation-types.ts";
import { AUTOMATION_ACTIONS, AUTOMATION_ACTION_IDS } from "../../../shared/ipc-automation-types.ts";
import { useAutomationStore } from "../../stores/automation-store.ts";
import { useWorkshopStore } from "../../stores/workshop-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import { StatusLine } from "../StatusLine.tsx";

const STATUS_LABELS: Record<AutomationExecution["status"], string> = {
  success: "成功",
  partial: "部分成功",
  failed: "失败",
  deduped: "已去重",
  skipped: "已跳过",
};

const ACTION_STATUS_LABELS: Record<"ok" | "failed" | "skipped", string> = {
  ok: "完成",
  failed: "失败",
  skipped: "跳过",
};

function ExecutionRow({ execution }: { execution: AutomationExecution }) {
  return (
    <article
      className="automation-run"
      data-rule={execution.ruleId}
      data-status={execution.status}
      data-dry-run={execution.dryRun ? "true" : "false"}
    >
      <div className="automation-run-head">
        <strong className="automation-run-title">{execution.ruleName}</strong>
        <span className="automation-run-status" data-status={execution.status}>
          {execution.dryRun ? "预览" : STATUS_LABELS[execution.status]}
        </span>
      </div>
      <p className="automation-run-meta">{execution.draftTitle || execution.draftId}</p>
      <div className="automation-run-actions">
        {execution.actions.length === 0 ? (
          <span className="automation-run-empty">
            {execution.deduped ? "内容未变化，已跳过重复执行。" : "没有可执行的动作。"}
          </span>
        ) : (
          execution.actions.map((action) => (
            <span
              key={action.action}
              className="automation-run-action"
              data-action={action.action}
              data-status={action.status}
              title={action.detail ?? ""}
            >
              {`${action.label} · ${ACTION_STATUS_LABELS[action.status]}`}
            </span>
          ))
        )}
      </div>
    </article>
  );
}

export function AutomationPanel() {
  const rules = useAutomationStore((state) => state.rules);
  const executions = useAutomationStore((state) => state.executions);
  const previewExecutions = useAutomationStore((state) => state.previewExecutions);
  const name = useAutomationStore((state) => state.name);
  const actions = useAutomationStore((state) => state.actions);
  const categories = useAutomationStore((state) => state.categories);
  const keywords = useAutomationStore((state) => state.keywords);
  const saving = useAutomationStore((state) => state.saving);
  const refresh = useAutomationStore((state) => state.refresh);
  const refreshLog = useAutomationStore((state) => state.refreshLog);
  const setName = useAutomationStore((state) => state.setName);
  const toggleAction = useAutomationStore((state) => state.toggleAction);
  const setCategories = useAutomationStore((state) => state.setCategories);
  const setKeywords = useAutomationStore((state) => state.setKeywords);
  const saveRule = useAutomationStore((state) => state.saveRule);
  const toggleRule = useAutomationStore((state) => state.toggleRule);
  const deleteRule = useAutomationStore((state) => state.deleteRule);
  const preview = useAutomationStore((state) => state.preview);
  const selectedDraftId = useWorkshopStore((state) => state.selectedDraftId);
  const saveEpoch = useWorkshopStore((state) => state.saveEpoch);
  const draftVersion = useWorkspaceStore((state) =>
    state.snapshot
      ? state.snapshot.drafts.map((draft) => `${draft.id}:${draft.updatedAt}`).join("|")
      : "",
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refreshLog();
  }, [draftVersion, saveEpoch, refreshLog]);

  return (
    <section id="automation-panel" className="pane-section automation-panel bento-card">
      <div className="section-head">
        <div>
          <h3>自动化流程</h3>
          <p className="section-hint">
            草稿保存后自动执行本地检查与卡片生成，只排入队列、不推送发布。
          </p>
        </div>
        <div className="button-row">
          <button
            id="btn-automation-preview"
            type="button"
            className="btn small"
            disabled={!selectedDraftId}
            onClick={() => selectedDraftId && void preview(selectedDraftId)}
          >
            预览当前草稿
          </button>
        </div>
      </div>

      <div className="automation-form" id="automation-rule-form">
        <label className="automation-field" htmlFor="automation-rule-name">
          <span className="automation-label">规则名称</span>
          <input
            id="automation-rule-name"
            className="text-input"
            placeholder="例如：保存后检查并发卡片"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="automation-field" htmlFor="automation-category">
          <span className="automation-label">分类条件（可选，逗号分隔）</span>
          <input
            id="automation-category"
            className="text-input"
            placeholder="例如：职场, 效率"
            value={categories}
            onChange={(event) => setCategories(event.target.value)}
          />
        </label>
        <label className="automation-field" htmlFor="automation-keywords">
          <span className="automation-label">关键词条件（可选，逗号分隔）</span>
          <input
            id="automation-keywords"
            className="text-input"
            placeholder="例如：复盘, 方法"
            value={keywords}
            onChange={(event) => setKeywords(event.target.value)}
          />
        </label>

        <div className="automation-field">
          <span className="automation-label">动作（按勾选顺序执行）</span>
          <div className="automation-action-grid">
            {AUTOMATION_ACTION_IDS.map((id) => (
              <label key={id} className="automation-check" htmlFor={`automation-action-${id}`}>
                <input
                  id={`automation-action-${id}`}
                  type="checkbox"
                  checked={actions.includes(id)}
                  onChange={() => toggleAction(id)}
                />
                <span>{AUTOMATION_ACTIONS[id].label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="button-row automation-form-actions">
          <button
            id="btn-automation-save-rule"
            type="button"
            className="btn small primary"
            disabled={saving}
            onClick={() => void saveRule()}
          >
            保存规则
          </button>
          <StatusLine id="automation-status" />
        </div>
      </div>

      <div className="automation-rules" id="automation-rules">
        {rules.length === 0 ? (
          <p className="empty-line">还没有自动化规则。</p>
        ) : (
          rules.map((rule) => (
            <div className="automation-rule" key={rule.id} data-rule-id={rule.id}>
              <label className="automation-rule-toggle" htmlFor={`automation-toggle-${rule.id}`}>
                <input
                  id={`automation-toggle-${rule.id}`}
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(event) => void toggleRule(rule.id, event.target.checked)}
                />
                <strong>{rule.name}</strong>
              </label>
              <span className="automation-rule-actions">
                {rule.actions
                  .map((action: AutomationActionId) => AUTOMATION_ACTIONS[action].label)
                  .join(" → ")}
              </span>
              <button
                id={`automation-delete-${rule.id}`}
                type="button"
                className="btn small ghost"
                onClick={() => void deleteRule(rule.id)}
              >
                删除
              </button>
            </div>
          ))
        )}
      </div>

      {previewExecutions.length > 0 ? (
        <div className="automation-preview" id="automation-preview">
          <span className="automation-label">预览结果（不会写入素材或排期）</span>
          {previewExecutions.map((execution) => (
            <ExecutionRow key={execution.id} execution={execution} />
          ))}
        </div>
      ) : null}

      <div className="automation-run-log" id="automation-run-log">
        <span className="automation-label">执行记录</span>
        {executions.length === 0 ? (
          <p className="empty-line">保存草稿后这里会显示执行结果。</p>
        ) : (
          executions.map((execution) => (
            <ExecutionRow key={execution.id} execution={execution} />
          ))
        )}
      </div>
    </section>
  );
}
