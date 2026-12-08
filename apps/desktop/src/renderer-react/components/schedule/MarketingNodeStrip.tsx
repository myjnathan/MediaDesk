import { useEffect } from "react";
import type { DraftTargetPlatform } from "../../../shared/ipc-contract.ts";
import type { MarketingNodeView } from "../../../shared/ipc-calendar-types.ts";
import { useCalendarStore } from "../../stores/calendar-store.ts";
import { platformLabel } from "../../domain/labels.ts";
import { formatCountdown, nodeStatusTone } from "../../domain/marketing-calendar.ts";
import { StatusLine } from "../StatusLine.tsx";

const PLATFORM_OPTIONS: DraftTargetPlatform[] = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
];

const UPCOMING_LIMIT = 8;

function upcomingNodes(nodes: MarketingNodeView[]): MarketingNodeView[] {
  return nodes.filter((node) => node.countdownDays >= 0).slice(0, UPCOMING_LIMIT);
}

export function MarketingNodeStrip() {
  const nodes = useCalendarStore((state) => state.nodes);
  const templates = useCalendarStore((state) => state.templates);
  const templateId = useCalendarStore((state) => state.templateId);
  const platform = useCalendarStore((state) => state.platform);
  const setTemplateId = useCalendarStore((state) => state.setTemplateId);
  const setPlatform = useCalendarStore((state) => state.setPlatform);
  const load = useCalendarStore((state) => state.load);
  const scheduleNode = useCalendarStore((state) => state.scheduleNode);

  useEffect(() => {
    void load();
  }, [load]);

  const upcoming = upcomingNodes(nodes);

  return (
    <section id="marketing-node-strip" className="studio-section marketing-node-strip">
      <div className="section-head">
        <div>
          <h4>营销节点</h4>
          <p className="section-hint">把节点草稿排入最近的开放时段，严格早于节点日期减去提前量。</p>
        </div>
        <div className="marketing-node-controls">
          <select
            id="calendar-schedule-template"
            className="select"
            aria-label="节点模板"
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
          <select
            id="calendar-schedule-platform"
            className="select"
            aria-label="排期平台"
            value={platform}
            onChange={(event) => setPlatform(event.target.value as DraftTargetPlatform)}
          >
            {PLATFORM_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {platformLabel(option)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <ul id="marketing-node-list" className="marketing-node-list">
        {upcoming.length === 0 ? (
          <li className="empty-line">暂无即将到来的营销节点。</li>
        ) : (
          upcoming.map((node) => (
            <li
              key={node.id}
              className="marketing-node"
              data-node-id={node.id}
              data-node-date={node.date}
              data-node-name={node.name}
              data-countdown-number={node.countdownDays}
              data-status={node.status}
            >
              <span className="marketing-node-date">{node.date.slice(5)}</span>
              <span className="marketing-node-name">{node.name}</span>
              <span className={`schedule-status ${nodeStatusTone(node.status)}`}>{node.status}</span>
              <span className="marketing-node-countdown">{formatCountdown(node.countdownDays)}</span>
              <button
                type="button"
                className="btn small"
                data-action="calendar-schedule-node"
                onClick={() => void scheduleNode(node)}
              >
                排期到队列
              </button>
            </li>
          ))
        )}
      </ul>

      <StatusLine id="marketing-node-status" />
    </section>
  );
}
