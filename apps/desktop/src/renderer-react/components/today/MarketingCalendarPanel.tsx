import { useEffect } from "react";
import type { MarketingNodeView } from "../../../shared/ipc-calendar-types.ts";
import { useCalendarStore } from "../../stores/calendar-store.ts";
import { NODE_KIND_LABEL, formatCountdown, nodeStatusTone } from "../../domain/marketing-calendar.ts";
import { StatusLine } from "../StatusLine.tsx";

const UPCOMING_LIMIT = 12;

function upcomingNodes(nodes: MarketingNodeView[]): MarketingNodeView[] {
  return nodes.filter((node) => node.countdownDays >= 0).slice(0, UPCOMING_LIMIT);
}

export function MarketingCalendarPanel() {
  const nodes = useCalendarStore((state) => state.nodes);
  const templates = useCalendarStore((state) => state.templates);
  const templateId = useCalendarStore((state) => state.templateId);
  const setTemplateId = useCalendarStore((state) => state.setTemplateId);
  const load = useCalendarStore((state) => state.load);
  const createDraft = useCalendarStore((state) => state.createDraft);

  useEffect(() => {
    void load();
  }, [load]);

  const upcoming = upcomingNodes(nodes);

  return (
    <section className="pane-section" id="marketing-calendar">
      <div className="section-head">
        <div>
          <h3>营销日历</h3>
          <p className="section-hint">本地节日、农历与二十四节气；以节点新建草稿，始终 Draft-First。</p>
        </div>
        <button id="btn-calendar-refresh" type="button" className="btn ghost" onClick={() => void load()}>
          刷新
        </button>
      </div>

      <div className="calendar-template-row">
        <label htmlFor="calendar-template" className="calendar-template-label">
          模板
        </label>
        <select
          id="calendar-template"
          className="select"
          value={templateId}
          onChange={(event) => setTemplateId(event.target.value)}
        >
          {templates.length === 0 ? (
            <option value="">暂无模板</option>
          ) : (
            templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))
          )}
        </select>
      </div>

      <ul id="calendar-node-list" className="calendar-node-list">
        {upcoming.length === 0 ? (
          <li className="empty-line">暂无即将到来的营销节点。</li>
        ) : (
          upcoming.map((node) => (
            <li
              key={node.id}
              className="calendar-node"
              data-node-id={node.id}
              data-node-date={node.date}
              data-node-name={node.name}
              data-countdown-number={node.countdownDays}
              data-status={node.status}
            >
              <span className="calendar-node-date">{node.date.slice(5)}</span>
              <span className="calendar-node-name">{node.name}</span>
              <span className="calendar-node-kind">{NODE_KIND_LABEL[node.kind]}</span>
              <span className={`schedule-status ${nodeStatusTone(node.status)}`}>{node.status}</span>
              <span className="calendar-node-countdown">{formatCountdown(node.countdownDays)}</span>
              <button
                type="button"
                className="btn small primary"
                data-action="calendar-create-draft"
                onClick={() => void createDraft(node)}
              >
                以此节点新建草稿
              </button>
            </li>
          ))
        )}
      </ul>

      <StatusLine id="calendar-status" />
    </section>
  );
}
