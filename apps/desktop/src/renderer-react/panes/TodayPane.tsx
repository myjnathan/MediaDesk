import { useEffect } from "react";
import { useWorkspaceStore } from "../stores/workspace-store.ts";
import { useWorkshopStore } from "../stores/workshop-store.ts";
import { useAccountsStore } from "../stores/accounts-store.ts";
import { useReviewStore } from "../stores/review-store.ts";
import {
  activeSubagentCount,
  billingText,
  styleCapsuleText,
  styleOf,
  subagentSummary,
  subagentsOf,
  todayOf,
} from "../domain/snapshot.ts";
import { subagentLabel } from "../domain/chat.ts";
import { StatusLine } from "../components/StatusLine.tsx";
import { WritingGoalsPanel } from "../components/today/WritingGoalsPanel.tsx";
import { WeeklyTakeawaysPanel } from "../components/today/WeeklyTakeawaysPanel.tsx";
import { MarketingCalendarPanel } from "../components/today/MarketingCalendarPanel.tsx";
import { IdeaInboxPanel } from "../components/today/IdeaInboxPanel.tsx";
import { ViralTopicsSection } from "../components/today/ViralTopicsSection.tsx";

const MAX_STYLE_LENGTH = 20000;

export function TodayPane() {
  const snapshot = useWorkspaceStore((state) => state.snapshot);
  const today = todayOf(snapshot);
  const records = subagentsOf(snapshot);
  const style = styleOf(snapshot);
  const briefingText = useAccountsStore((state) => state.briefingText);
  const generateBriefing = useAccountsStore((state) => state.generateBriefing);
  const subagentsCollapsed = useWorkshopStore((state) => state.subagentsCollapsed);
  const toggleSubagents = useWorkshopStore((state) => state.toggleSubagents);
  const styleOpen = useWorkshopStore((state) => state.styleOpen);
  const styleDraft = useWorkshopStore((state) => state.styleDraft);
  const toggleStyle = useWorkshopStore((state) => state.toggleStyle);
  const setStyleDraft = useWorkshopStore((state) => state.setStyleDraft);
  const saveStyle = useWorkshopStore((state) => state.saveStyle);
  const cancelSubagent = useWorkshopStore((state) => state.cancelSubagent);
  const reviewDaily = useReviewStore((state) => state.daily);
  const reviewLoading = useReviewStore((state) => state.loading);
  const loadDaily = useReviewStore((state) => state.loadDaily);
  const gradeReview = useReviewStore((state) => state.grade);
  const repurposeReview = useReviewStore((state) => state.repurpose);

  useEffect(() => {
    void loadDaily();
  }, [loadDaily]);

  const styleContent = styleDraft ?? style.content;
  const summary = briefingText ?? today?.latestBriefing?.summary ?? "";

  return (
    <div className="today-bento">
      <div className="today-bento-top">
        <WritingGoalsPanel />
        <IdeaInboxPanel />
      </div>

      <div className="today-bento-featured">
        <ViralTopicsSection />
      </div>

      <div className="today-bento-grid">
        <MarketingCalendarPanel />

        <WeeklyTakeawaysPanel />

        <section className="pane-section today-bento-card">
          <div className="section-head">
            <div>
              <h3>今日概览</h3>
              <p className="section-hint" id="today-date">
                {new Date().toLocaleDateString("zh-CN")}
              </p>
            </div>
            <span id="billing-status" className="badge" data-tone="brand">
              {today ? billingText(today.tier, today.remaining) : ""}
            </span>
          </div>
          <div className="metric-row">
            <span id="today-quota">{today ? `额度：${billingText(today.tier, today.remaining)}` : ""}</span>
            <span id="today-snapshot-count">{`快照 ${today?.snapshots?.length ?? 0} 条`}</span>
          </div>
          <div className="briefing-block">
            <div className="briefing-actions">
              <button
                id="btn-briefing"
                type="button"
                className="btn primary"
                onClick={() => void generateBriefing()}
              >
                生成今日简报
              </button>
            </div>
            <p id="briefing-output" className="briefing-output">
              {summary || "还没有简报，点击上方按钮通过 BYOK 模型生成。"}
            </p>
          </div>
        </section>

        <section className="pane-section today-bento-card" id="today-review">
          <div className="section-head">
            <div>
              <h3>今日回顾</h3>
              <p className="section-hint">每天最多 10 条到期段落，间隔重复帮你重拾好素材。</p>
            </div>
            <span id="review-count" className="badge" data-tone="brand">
              {`${reviewDaily.length} 条`}
            </span>
          </div>
          {reviewDaily.length === 0 ? (
            <p id="review-empty" className="empty-line">
              {reviewLoading
                ? "正在加载今日回顾…"
                : "今天没有到期的回顾素材。在工坊选中段落点击「存为回顾素材」。"}
            </p>
          ) : (
            <ul id="review-queue" className="review-queue">
              {reviewDaily.map((passage) => (
                <li key={passage.id} className="review-item" data-review-id={passage.id}>
                  <p className="review-text">{passage.text}</p>
                  <p className="review-source">{`来源：${passage.draftTitle || "未命名草稿"}`}</p>
                  <div className="review-actions">
                    <button
                      type="button"
                      className="btn small primary review-action"
                      data-action="keep"
                      onClick={() => void gradeReview(passage.id, "keep")}
                    >
                      保留
                    </button>
                    <button
                      type="button"
                      className="btn small review-action"
                      data-action="master"
                      onClick={() => void gradeReview(passage.id, "master")}
                    >
                      已掌握
                    </button>
                    <button
                      type="button"
                      className="btn small review-action"
                      data-action="discard"
                      onClick={() => void gradeReview(passage.id, "discard")}
                    >
                      丢开
                    </button>
                    <button
                      type="button"
                      className="btn small ghost review-action"
                      data-action="repurpose"
                      onClick={() => void repurposeReview(passage)}
                    >
                      接着写
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <StatusLine id="review-status" />
        </section>

        <section className="pane-section today-bento-card">
          <div className="section-head">
            <div>
              <h3>后台子代理</h3>
              <p className="section-hint" id="subagent-count">
                {subagentSummary(records)}
              </p>
            </div>
            <button
              id="btn-subagent-toggle"
              type="button"
              className="btn ghost"
              aria-expanded={!subagentsCollapsed}
              aria-controls="subagent-list"
              onClick={toggleSubagents}
            >
              {subagentsCollapsed ? "展开" : "收起"}
            </button>
          </div>
          <p className="section-hint">运行中 {activeSubagentCount(records)} 个任务</p>
          <ul id="subagent-list" className="subagent-list" hidden={subagentsCollapsed}>
            {records.length === 0 ? (
              <li className="empty-line">暂无子代理任务。</li>
            ) : (
              records.map((record) => {
                const label = subagentLabel(record);
                const progress = Array.isArray(record.progress) ? record.progress : [];
                const active = record.state === "queued" || record.state === "running";
                return (
                  <li key={record.id} className={`subagent-item state-${record.state}`}>
                    <span className="subagent-type">{label.typeText}</span>
                    <span className={`subagent-state ${label.tone}`}>{label.stateText}</span>
                    {progress.length > 0 ? <p className="subagent-progress">{progress[progress.length - 1]}</p> : null}
                    {active ? (
                      <button type="button" className="btn small" onClick={() => void cancelSubagent(record.id)}>
                        取消
                      </button>
                    ) : null}
                  </li>
                );
              })
            )}
          </ul>
        </section>

        <section className="pane-section today-bento-card">
          <div className="section-head">
            <h3>写作风格 STYLE.md</h3>
            <button
              id="style-capsule"
              type="button"
              className="btn ghost"
              aria-expanded={styleOpen}
              aria-controls="style-editor"
              onClick={toggleStyle}
            >
              {styleCapsuleText(style.exists)}
            </button>
          </div>
          <div id="style-editor" className="style-editor" hidden={!styleOpen}>
            <textarea
              id="style-input"
              className="text-area"
              maxLength={MAX_STYLE_LENGTH}
              value={styleContent}
              onChange={(event) => setStyleDraft(event.target.value)}
              placeholder="描述你希望 AI 遵循的写作风格。"
            />
            <div className="row-between">
              <span id="style-count" className="count">
                {`${styleContent.length} / ${MAX_STYLE_LENGTH}`}
              </span>
              <button id="btn-style-save" type="button" className="btn primary" onClick={() => void saveStyle()}>
                保存风格
              </button>
            </div>
            <StatusLine id="style-status" />
          </div>
        </section>
      </div>
    </div>
  );
}
