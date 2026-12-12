import { buildTopicsMarkdown } from "../../../../../../packages/core/src/viral-topics/index.ts";
import { useViralTopicsStore } from "../../stores/viral-topics-store.ts";
import { useWorkspaceStore } from "../../stores/workspace-store.ts";
import {
  formatViralCount,
  viralChannelSplit,
  viralPlatformCounts,
  viralSourceLabel,
  viralTotalItems,
  VIRAL_PLATFORM_TABS,
} from "../../domain/viral-topics.ts";
import { ViralPlatformCards } from "./ViralPlatformCards.tsx";
import { ViralTopicCard } from "./ViralTopicCard.tsx";

function formatUsd(value: number): string {
  return `$${value.toFixed(5)}`;
}

function setStatus(text: string, tone = ""): void {
  useWorkspaceStore.getState().setStatus("viral-status", text, tone);
}

export function ViralTopicsResults() {
  const state = useViralTopicsStore((store) => store.state);
  const formDraft = useViralTopicsStore((store) => store.formDraft);
  const busy = useViralTopicsStore((store) => store.busy);
  const activePlatform = useViralTopicsStore((store) => store.activePlatform);
  const coverPreview = useViralTopicsStore((store) => store.coverPreview);
  const setActivePlatform = useViralTopicsStore((store) => store.setActivePlatform);
  const sendToIdea = useViralTopicsStore((store) => store.sendToIdea);
  const createDraft = useViralTopicsStore((store) => store.createDraft);
  const generateCover = useViralTopicsStore((store) => store.generateCover);

  if (!state) return null;
  const items = viralTotalItems(state.dataset);
  if (items === 0 && state.topics.length === 0 && state.runs.length === 0) return null;

  const counts = viralPlatformCounts(state.dataset);
  const split = viralChannelSplit(state.dataset, formDraft.youtubeChannel);

  const copyMarkdown = async (): Promise<void> => {
    const markdown = buildTopicsMarkdown(state.topics);
    try {
      if (!navigator.clipboard) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(markdown);
      setStatus(`已复制 ${state.topics.length} 个选题的 Markdown 清单。`, "ok");
    } catch {
      setStatus("复制失败，请检查剪贴板权限。", "error");
    }
  };

  return (
    <div className="viral-results" id="viral-results" data-source={state.source}>
      <div
        className="viral-summary"
        id="viral-summary"
        data-items={items}
        data-topics={state.topics.length}
        data-cost={state.totalCostUsd}
      >
        <span className="viral-pill" id="viral-summary-items">{`素材 ${items} 条`}</span>
        <span className="viral-pill" id="viral-summary-topics">{`选题 ${state.topics.length} 个`}</span>
        <span className="viral-pill" id="viral-summary-cost">{`已用 ${formatUsd(state.totalCostUsd)}`}</span>
        <span className="viral-pill" id="viral-summary-balance">
          {state.balanceUsd !== null ? `余额 ${formatUsd(state.balanceUsd)}` : "余额未知"}
        </span>
        <span className="viral-pill" data-tone="brand">{viralSourceLabel(state.source)}</span>
      </div>

      {split ? (
        <div
          id="viral-channel-split"
          className="viral-channel-split"
          data-short-count={split.split.shortCount}
          data-long-count={split.split.longCount}
        >
          <div className="viral-channel-col">
            <span className="viral-channel-label">{`对标频道 @${split.handle}`}</span>
            <span className="viral-channel-hint">短视频与长视频的播放中位数对比</span>
          </div>
          <div className="viral-channel-col">
            <span className="viral-channel-value">{`短视频 ${split.split.shortCount} 条`}</span>
            <span className="viral-channel-meta">{`中位播放 ${formatViralCount(split.split.shortMedianViews)}`}</span>
          </div>
          <div className="viral-channel-col">
            <span className="viral-channel-value">{`长视频 ${split.split.longCount} 条`}</span>
            <span className="viral-channel-meta">{`中位播放 ${formatViralCount(split.split.longMedianViews)}`}</span>
          </div>
        </div>
      ) : null}

      <div className="viral-platform-tabs" role="tablist" aria-label="平台素材">
        {VIRAL_PLATFORM_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activePlatform === tab.key}
            className={`viral-platform-tab${activePlatform === tab.key ? " is-active" : ""}`}
            data-platform={tab.key}
            onClick={() => setActivePlatform(tab.key)}
          >
            <span>{tab.label}</span>
            <span className="viral-platform-count">{counts[tab.key]}</span>
          </button>
        ))}
      </div>

      <ViralPlatformCards dataset={state.dataset} platform={activePlatform} />

      {state.topics.length > 0 ? (
        <div className="viral-topic-block">
          <div className="section-head">
            <div>
              <h4>AI 提炼选题</h4>
              <p className="section-hint">
                每条选题都可一键转入灵感收件箱、新建草稿或生成封面。
              </p>
            </div>
            <button
              id="btn-viral-copy-md"
              type="button"
              className="btn small ghost"
              onClick={() => void copyMarkdown()}
            >
              复制 Markdown
            </button>
          </div>
          <ol id="viral-topic-list" className="viral-topic-list">
            {state.topics.map((topic, index) => (
              <ViralTopicCard
                key={`${index}-${topic.title}`}
                topic={topic}
                index={index}
                busy={busy !== null}
                coverPreview={coverPreview}
                onSendToIdea={sendToIdea}
                onCreateDraft={createDraft}
                onGenerateCover={generateCover}
              />
            ))}
          </ol>
        </div>
      ) : (
        <p className="empty-line">还没有 AI 选题。先采集数据，再点击「生成 10 个选题」。</p>
      )}

      <div className="viral-billing">
        <div className="section-head">
          <h4>请求与费用</h4>
          <span className="section-hint">{`共 ${state.runs.length} 次调用`}</span>
        </div>
        <div id="viral-billing-log" className="viral-billing-log">
          {state.runs.length === 0 ? (
            <p className="empty-line">还没有调用记录。</p>
          ) : (
            state.runs.map((run, index) => (
              <div
                key={`${run.src}-${run.endpoint}-${index}`}
                className="viral-billing-row"
                data-ok={run.ok}
                data-src={run.src}
              >
                <span className="viral-billing-label">{run.label}</span>
                <span className="viral-billing-cost">
                  {run.costUsd > 0 ? formatUsd(run.costUsd) : "免费"}
                </span>
                {run.ok ? (
                  <span className="viral-billing-count">{`${run.itemCount} 条`}</span>
                ) : (
                  <span className="viral-billing-error">{run.error ?? "失败"}</span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
