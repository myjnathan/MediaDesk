import { useEffect, useMemo } from "react";
import { buildViralPlan } from "../../../../../../packages/core/src/viral-topics/index.ts";
import type { ViralTikTokRange } from "../../../../../../packages/core/src/viral-topics/index.ts";
import { useViralTopicsStore } from "../../stores/viral-topics-store.ts";
import { viralSourceLabel } from "../../domain/viral-topics.ts";
import { StatusLine } from "../StatusLine.tsx";
import { ViralTopicsResults } from "./ViralTopicsResults.tsx";

export function ViralTopicsSection() {
  const state = useViralTopicsStore((store) => store.state);
  const loading = useViralTopicsStore((store) => store.loading);
  const busy = useViralTopicsStore((store) => store.busy);
  const formDraft = useViralTopicsStore((store) => store.formDraft);
  const keyInput = useViralTopicsStore((store) => store.keyInput);
  const load = useViralTopicsStore((store) => store.load);
  const setFormField = useViralTopicsStore((store) => store.setFormField);
  const setKeyInput = useViralTopicsStore((store) => store.setKeyInput);
  const saveKey = useViralTopicsStore((store) => store.saveKey);
  const checkBalance = useViralTopicsStore((store) => store.checkBalance);
  const loadDemo = useViralTopicsStore((store) => store.loadDemo);
  const collect = useViralTopicsStore((store) => store.collect);
  const synthesize = useViralTopicsStore((store) => store.synthesize);

  useEffect(() => {
    void load();
  }, [load]);

  const quote = useMemo(() => buildViralPlan(formDraft), [formDraft]);
  const busyNow = busy !== null;
  const keyConfigured = state?.keyConfigured ?? false;

  return (
    <section className="pane-section" id="viral-topics">
      <div className="section-head">
        <div>
          <h3>爆款选题工作台</h3>
          <p className="section-hint">
            跨平台采集公开爆款数据，用 AI 提炼选题；素材与选题全程本地保存，不自动发布。
          </p>
        </div>
        <span id="viral-source-badge" className="badge" data-tone="brand">
          {state ? viralSourceLabel(state.source) : loading ? "读取中" : "尚未采集"}
        </span>
      </div>

      <div className="viral-key-row">
        <label className="stack-field viral-key-field" htmlFor="viral-key">
          <span>Monid API Key</span>
          <input
            id="viral-key"
            className="text-input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="只写入加密 Vault，不落明文"
            value={keyInput}
            onChange={(event) => setKeyInput(event.target.value)}
          />
        </label>
        <button
          id="btn-viral-save-key"
          type="button"
          className="btn primary"
          disabled={busyNow || keyInput.trim().length === 0}
          onClick={() => void saveKey()}
        >
          保存 Key
        </button>
        <button
          id="btn-viral-check-balance"
          type="button"
          className="btn ghost"
          disabled={busyNow || (!keyConfigured && keyInput.trim().length === 0)}
          onClick={() => void checkBalance()}
        >
          查余额
        </button>
        <span id="viral-key-state" className="viral-key-state" data-configured={keyConfigured}>
          {keyConfigured ? `已配置 ${state?.keyPreview ?? ""}` : "未配置"}
        </span>
        <span id="viral-balance" className="viral-balance">
          {state?.balanceUsd !== null && state?.balanceUsd !== undefined
            ? `余额 $${state.balanceUsd.toFixed(2)}`
            : "余额未知"}
        </span>
      </div>

      <div className="viral-form-grid">
        <label className="stack-field" htmlFor="viral-me">
          <span>创作者定位</span>
          <input
            id="viral-me"
            className="text-input"
            type="text"
            maxLength={200}
            placeholder="例如：面向独立开发者的 AI 工具频道"
            value={formDraft.me}
            onChange={(event) => setFormField("me", event.target.value)}
          />
        </label>
        <label className="stack-field viral-field-wide" htmlFor="viral-keywords">
          <span>关键词（逗号或换行分隔）</span>
          <textarea
            id="viral-keywords"
            className="text-area viral-keywords"
            rows={2}
            maxLength={2000}
            placeholder="AI video, ai editing"
            value={formDraft.keywords}
            onChange={(event) => setFormField("keywords", event.target.value)}
          />
        </label>
        <label className="stack-field" htmlFor="viral-youtube-channel">
          <span>对标 YouTube 频道</span>
          <input
            id="viral-youtube-channel"
            className="text-input"
            type="text"
            maxLength={200}
            placeholder="@TheoreticallyMedia"
            value={formDraft.youtubeChannel}
            onChange={(event) => setFormField("youtubeChannel", event.target.value)}
          />
        </label>
        <label className="stack-field" htmlFor="viral-tiktok-range">
          <span>TikTok 时间范围</span>
          <select
            id="viral-tiktok-range"
            className="select viral-range"
            value={formDraft.tiktokRange}
            onChange={(event) =>
              setFormField("tiktokRange", event.target.value as ViralTikTokRange)
            }
          >
            <option value="">不限</option>
            <option value="this-week">本周</option>
            <option value="this-month">本月</option>
            <option value="this-year">今年</option>
          </select>
        </label>
        <label className="stack-field" htmlFor="viral-subreddits">
          <span>Reddit 子版</span>
          <input
            id="viral-subreddits"
            className="text-input"
            type="text"
            maxLength={500}
            placeholder="r/aivideo, r/videography"
            value={formDraft.subreddits}
            onChange={(event) => setFormField("subreddits", event.target.value)}
          />
        </label>
        <label className="stack-field" htmlFor="viral-xhandles">
          <span>X 账号</span>
          <input
            id="viral-xhandles"
            className="text-input"
            type="text"
            maxLength={500}
            placeholder="@handle"
            value={formDraft.xHandles}
            onChange={(event) => setFormField("xHandles", event.target.value)}
          />
        </label>
        <label className="stack-field" htmlFor="viral-xhs-keywords">
          <span>小红书关键词</span>
          <input
            id="viral-xhs-keywords"
            className="text-input"
            type="text"
            maxLength={1000}
            placeholder="AI 视频, 剪辑"
            value={formDraft.xhsKeywords}
            onChange={(event) => setFormField("xhsKeywords", event.target.value)}
          />
        </label>
        <label className="stack-field" htmlFor="viral-douyin-keywords">
          <span>抖音关键词</span>
          <input
            id="viral-douyin-keywords"
            className="text-input"
            type="text"
            maxLength={1000}
            placeholder="AI 视频, 数字人"
            value={formDraft.douyinKeywords}
            onChange={(event) => setFormField("douyinKeywords", event.target.value)}
          />
        </label>
        <label className="field-inline viral-deep" htmlFor="viral-deep-transcripts">
          <input
            id="viral-deep-transcripts"
            type="checkbox"
            checked={formDraft.deepTranscripts}
            onChange={(event) => setFormField("deepTranscripts", event.target.checked)}
          />
          <span>深度模式：转写 3 条 TikTok + 抓取 3 条 YouTube 评论</span>
        </label>
      </div>

      <div
        id="viral-cost-quote"
        className="viral-quote"
        data-free={quote.freeCalls}
        data-paid={quote.paidCalls}
        data-max-usd={quote.maxUsd}
      >
        {quote.paidCalls === 0
          ? `本次计划全部免费：${quote.freeCalls} 次请求。`
          : `免费 ${quote.freeCalls} 次 · 付费 ${quote.paidCalls} 次 · 预算上限 $${quote.maxUsd.toFixed(5)}；只有点击「开始采集」才会产生费用。`}
      </div>

      <div className="inline-controls viral-actions">
        <button
          id="btn-viral-collect"
          type="button"
          className="btn primary"
          disabled={busyNow || !keyConfigured}
          title={keyConfigured ? "" : "请先保存 Monid API Key"}
          onClick={() => void collect()}
        >
          开始采集
        </button>
        <button
          id="btn-viral-synthesize"
          type="button"
          className="btn"
          disabled={busyNow}
          onClick={() => void synthesize()}
        >
          生成 10 个选题
        </button>
        <button
          id="btn-viral-demo"
          type="button"
          className="btn ghost"
          disabled={busyNow}
          onClick={() => void loadDemo()}
        >
          载入演示数据（离线）
        </button>
      </div>

      <StatusLine id="viral-status" />
      <ViralTopicsResults />
    </section>
  );
}
