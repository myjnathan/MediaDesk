import {
  splitChannelByDuration,
  type ChannelDurationSplit,
  type ViralDataset,
  type ViralPlatformKey,
  type ViralTopicSuggestion,
} from "../../../../../packages/core/src/viral-topics/index.ts";

export interface ViralPlatformTab {
  key: ViralPlatformKey;
  label: string;
}

export const VIRAL_PLATFORM_TABS: ViralPlatformTab[] = [
  { key: "yt", label: "YouTube" },
  { key: "tt", label: "TikTok" },
  { key: "ch", label: "对标频道" },
  { key: "cm", label: "评论" },
  { key: "rd", label: "Reddit" },
  { key: "x", label: "X" },
  { key: "xhs", label: "小红书" },
  { key: "dy", label: "抖音" },
];

export interface ViralPlatformCardView {
  id: string;
  title: string;
  meta: string;
  url: string;
}

export function formatViralCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(1)}万`;
  return String(Math.round(value));
}

export function viralTotalItems(dataset: ViralDataset): number {
  return (
    dataset.videos.length +
    dataset.comments.length +
    dataset.reddit.length +
    dataset.x.length +
    dataset.cn.length
  );
}

export function viralPlatformCounts(dataset: ViralDataset): Record<ViralPlatformKey, number> {
  const videos = (src: ViralPlatformKey): number =>
    dataset.videos.filter((item) => item.src === src).length;
  return {
    yt: videos("yt"),
    tt: videos("tt"),
    ch: videos("ch"),
    cm: dataset.comments.length,
    rd: dataset.reddit.length,
    x: dataset.x.length,
    xhs: dataset.cn.filter((item) => item.src === "xhs").length,
    dy: dataset.cn.filter((item) => item.src === "dy").length,
  };
}

export function viralPlatformCards(
  dataset: ViralDataset,
  key: ViralPlatformKey,
): ViralPlatformCardView[] {
  if (key === "rd") {
    return dataset.reddit.slice(0, 8).map((item) => ({
      id: item.id,
      title: item.title,
      meta: `r/${item.subreddit || "unknown"} · 分数 ${formatViralCount(item.score)} · 评论 ${formatViralCount(item.comments)}`,
      url: item.url,
    }));
  }
  if (key === "x") {
    return dataset.x.slice(0, 8).map((item) => ({
      id: item.id,
      title: item.text,
      meta: `赞 ${formatViralCount(item.likes)} · 转 ${formatViralCount(item.retweets)} · 回 ${formatViralCount(item.replies)}`,
      url: item.url,
    }));
  }
  if (key === "cm") {
    return dataset.comments.slice(0, 8).map((item) => ({
      id: item.id,
      title: item.text,
      meta: `赞 ${formatViralCount(item.likes)}${item.author ? ` · ${item.author}` : ""}`,
      url: "",
    }));
  }
  if (key === "xhs" || key === "dy") {
    return dataset.cn
      .filter((item) => item.src === key)
      .slice(0, 8)
      .map((item) => ({
        id: item.id,
        title: item.title,
        meta: `${item.author || "未知作者"} · 赞 ${formatViralCount(item.likes)} · 藏 ${formatViralCount(item.collects)}`,
        url: item.url,
      }));
  }
  return dataset.videos
    .filter((item) => item.src === key)
    .slice(0, 8)
    .map((item) => ({
      id: item.id,
      title: item.title,
      meta: `${item.channel || "未知频道"} · 播放 ${formatViralCount(item.views)} · 赞 ${formatViralCount(item.likes)}`,
      url: item.url,
    }));
}

export interface ViralChannelSplitView {
  handle: string;
  split: ChannelDurationSplit;
}

export function viralChannelSplit(
  dataset: ViralDataset,
  youtubeChannel: string,
): ViralChannelSplitView | null {
  let items = dataset.videos.filter((item) => item.src === "ch");
  if (items.length === 0) return null;
  const requested = youtubeChannel.trim().replace(/^@/, "");
  if (requested.length > 0) {
    const wanted = requested.toLowerCase();
    const matched = items.filter((item) => item.channel.toLowerCase().includes(wanted));
    if (matched.length > 0) items = matched;
  }
  const handle = requested || items[0]?.channel || "";
  if (requested.length === 0 && handle.length > 0) {
    items = items.filter((item) => item.channel === handle);
  }
  return { handle, split: splitChannelByDuration(items) };
}

export function topicDraftMarkdown(topic: ViralTopicSuggestion, dataset: ViralDataset): string {
  const lines = [`# ${topic.title}`, ""];
  if (topic.why.length > 0) lines.push("## 为什么值得做", "", topic.why, "");
  if (topic.format.length > 0) lines.push("## 建议形式", "", topic.format, "");
  const videos = dataset.videos.slice(0, 3);
  const reddit = dataset.reddit.slice(0, 2);
  if (videos.length > 0 || reddit.length > 0) {
    lines.push("## 选题证据", "");
    for (const video of videos) {
      lines.push(
        `- ${video.title} · ${video.channel || video.src} · 播放 ${formatViralCount(video.views)}`,
      );
    }
    for (const post of reddit) {
      lines.push(
        `- r/${post.subreddit || "unknown"} · ${post.title} · 分数 ${formatViralCount(post.score)}`,
      );
    }
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

export function viralSourceLabel(source: "live" | "demo" | "empty"): string {
  if (source === "demo") return "离线演示";
  if (source === "live") return "实时采集";
  return "尚未采集";
}
