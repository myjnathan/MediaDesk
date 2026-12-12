import { splitChannelByDuration } from "./plan.ts";
import type { ViralDataset, ViralTopicSuggestion } from "./types.ts";

const MAX_DIGEST_CHARS = 6000;

function count(value: number): string {
  if (value >= 100_000_000) return `${(value / 100_000_000).toFixed(1)}亿`;
  if (value >= 10_000) return `${(value / 10_000).toFixed(1)}万`;
  return String(Math.round(value));
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function normalizeHandle(value: string): string {
  return value.trim().replace(/^@/, "").toLowerCase();
}

function clampDigest(lines: readonly string[]): string {
  const text = lines.join("\n").trim();
  return text.length <= MAX_DIGEST_CHARS ? text : `${text.slice(0, MAX_DIGEST_CHARS - 1)}…`;
}

export function buildTopicDigest(dataset: ViralDataset, youtubeChannel = ""): string {
  const lines: string[] = [];
  const videos = dataset.videos.slice(0, 15);
  if (videos.length > 0) {
    lines.push("## 热门视频");
    videos.forEach((item, index) => {
      const channel = item.channel ? ` · ${item.channel}` : "";
      lines.push(
        `${index + 1}. [${item.src}] ${item.title} · 播放 ${count(item.views)} · 点赞 ${count(item.likes)} · 评论 ${count(item.comments)}${channel}`,
      );
    });
  }

  const reddit = dataset.reddit.slice(0, 5);
  if (reddit.length > 0) {
    lines.push("## Reddit 热帖");
    reddit.forEach((item, index) => {
      lines.push(
        `${index + 1}. r/${item.subreddit || "unknown"} ${item.title} · 分数 ${count(item.score)} · 评论 ${count(item.comments)}`,
      );
    });
  }

  const tweets = dataset.x.slice(0, 5);
  if (tweets.length > 0) {
    lines.push("## X 热帖");
    tweets.forEach((item, index) => {
      lines.push(
        `${index + 1}. ${item.text.slice(0, 160)} · 赞 ${count(item.likes)} · 转 ${count(item.retweets)}`,
      );
    });
  }

  const cn = dataset.cn.slice(0, 6);
  if (cn.length > 0) {
    lines.push("## 小红书 / 抖音");
    cn.forEach((item, index) => {
      const platform = item.src === "xhs" ? "小红书" : "抖音";
      lines.push(
        `${index + 1}. [${platform}] ${item.title} · 赞 ${count(item.likes)} · 藏 ${count(item.collects)} · 评 ${count(item.comments)}`,
      );
    });
  }

  const comments = dataset.comments.slice(0, 6);
  if (comments.length > 0) {
    lines.push("## 高赞评论");
    comments.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.text.slice(0, 140)} · 赞 ${count(item.likes)}`);
    });
  }

  const handle = normalizeHandle(youtubeChannel);
  if (handle.length > 0) {
    const channelItems = dataset.videos.filter((item) =>
      normalizeHandle(item.channel).includes(handle),
    );
    if (channelItems.length > 0) {
      const split = splitChannelByDuration(channelItems);
      lines.push("## 对标频道");
      lines.push(
        `@${handle}: 短视频 ${split.shortCount} 条（中位播放 ${count(split.shortMedianViews)}），长视频 ${split.longCount} 条（中位播放 ${count(split.longMedianViews)}）`,
      );
    }
  }

  return clampDigest(lines);
}

export function buildTopicSynthesisPrompt(me: string, digest: string): string {
  const positioning = me.trim() || "面向中文创作者的内容账号";
  return [
    `你是资深内容策划。创作者定位：${positioning}。`,
    "请基于下面的跨平台爆款数据，提炼 10 个可以直接开写的选题。",
    "要求：",
    "1. 标题具体、有张力，避免空泛大词，25 字以内。",
    "2. why 说明数据依据与目标受众，60 字以内。",
    "3. format 给出适合的形式（短视频/长视频/图文/推文串等）与平台。",
    "4. 只输出 JSON 数组，不要 Markdown 代码块或解释。",
    '数组元素格式：{"title":"...","why":"...","format":"..."}',
    "数据摘要：",
    digest,
  ].join("\n");
}

function stripFences(raw: string): string {
  return raw
    .replace(/```[a-zA-Z0-9_-]*\s*/g, "")
    .replace(/```/g, "")
    .trim();
}

function extractArray(text: string): string {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
}

function parseArray(text: string): unknown[] | null {
  const candidates = [text, text.replace(/'/g, '"')];
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Try the next candidate; models sometimes emit single-quoted arrays.
    }
  }
  return null;
}

export function parseViralTopics(raw: string): ViralTopicSuggestion[] {
  if (typeof raw !== "string" || raw.trim().length === 0) return [];
  const cleaned = stripFences(raw);
  const parsed = parseArray(extractArray(cleaned));
  if (!parsed) return [];
  const topics: ViralTopicSuggestion[] = [];
  for (const entry of parsed) {
    if (topics.length >= 10) break;
    if (typeof entry === "string") {
      const title = entry.trim();
      if (title.length > 0) topics.push({ title, why: "", format: "" });
      continue;
    }
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const title = textOf(record.title) || textOf(record.name) || textOf(record.topic);
    if (title.length === 0) continue;
    topics.push({
      title,
      why: textOf(record.why) || textOf(record.reason) || textOf(record.rationale),
      format: textOf(record.format) || textOf(record.type) || textOf(record.platform),
    });
  }
  return topics;
}

export function buildTopicsMarkdown(topics: readonly ViralTopicSuggestion[]): string {
  const lines = ["# 爆款选题清单", ""];
  topics.forEach((topic, index) => {
    lines.push(`${index + 1}. **${topic.title}**`);
    if (topic.why.length > 0) lines.push(`   - 为什么：${topic.why}`);
    if (topic.format.length > 0) lines.push(`   - 形式：${topic.format}`);
    lines.push("");
  });
  return lines.join("\n").trimEnd();
}
