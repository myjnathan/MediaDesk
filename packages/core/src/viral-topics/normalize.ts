import { emptyViralDataset } from "./types.ts";
import type {
  ViralCnSocialItem,
  ViralCommentItem,
  ViralDataset,
  ViralJobSpec,
  ViralRedditItem,
  ViralRunRecord,
  ViralVideoItem,
  ViralXItem,
} from "./types.ts";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/,/g, "");
  if (text.length === 0) return null;
  const unit = text.at(-1);
  const scale =
    unit === "万" ? 10_000 : unit === "亿" ? 100_000_000 : unit === "K" ? 1_000 : unit === "M" ? 1_000_000 : 1;
  const numeric = Number(scale === 1 ? text : text.slice(0, -1));
  return Number.isFinite(numeric) ? Math.max(0, numeric * scale) : null;
}

function pickNumber(record: Record<string, unknown>, keys: readonly string[]): number {
  for (const key of keys) {
    const found = asNumber(record[key]);
    if (found !== null) return found;
  }
  return 0;
}

function pickString(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const found = asString(record[key]);
    if (found.length > 0) return found;
  }
  return "";
}

function parseDuration(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value);
  if (typeof value !== "string") return 0;
  const text = value.trim();
  const iso = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(text);
  if (iso) {
    return Number(iso[1] ?? 0) * 3600 + Number(iso[2] ?? 0) * 60 + Number(iso[3] ?? 0);
  }
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  const parts = text.split(":").map((part) => Number(part));
  if (parts.length >= 2 && parts.every((part) => Number.isFinite(part))) {
    return parts.reduce((total, part) => total * 60 + part, 0);
  }
  return 0;
}

const ARRAY_KEYS = [
  "videos",
  "items",
  "results",
  "posts",
  "comments",
  "tweets",
  "notes",
  "data",
  "list",
] as const;

function findArrayNode(value: unknown, depth = 0): unknown[] | null {
  if (Array.isArray(value)) return value;
  if (depth > 4) return null;
  const record = asRecord(value);
  if (!record) return null;
  for (const key of ARRAY_KEYS) {
    const candidate = record[key];
    if (Array.isArray(candidate)) return candidate;
  }
  for (const candidate of Object.values(record)) {
    if (candidate === value) continue;
    const nested = findArrayNode(candidate, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function itemsOf(output: unknown): unknown[] {
  return findArrayNode(output) ?? [];
}

function normalizeVideo(item: unknown, src: ViralJobSpec["src"]): ViralVideoItem | null {
  const record = asRecord(item);
  if (!record) return null;
  const author = asRecord(record.author) ?? asRecord(record.channel) ?? asRecord(record.user);
  const id = pickString(record, ["id", "videoId", "video_id", "aweme_id", "note_id"]);
  const title = pickString(record, ["title", "desc", "name", "caption", "description"]);
  if (title.length === 0) return null;
  const channel =
    pickString(record, ["channel", "channelTitle", "channel_name"]) ||
    (author ? pickString(author, ["title", "name", "nickname", "uniqueId", "unique_id"]) : "");
  const url =
    pickString(record, ["url", "webVideoUrl", "web_video_url", "share_url", "link"]) ||
    (id ? `https://www.youtube.com/watch?v=${id}` : "");
  if (url.length === 0) return null;
  return {
    kind: "video",
    src,
    id: id || url,
    title,
    url,
    views: pickNumber(record, ["views", "viewCount", "view_count", "playCount", "play_count"]),
    likes: pickNumber(record, ["likes", "likeCount", "like_count", "diggCount", "digg_count"]),
    comments: pickNumber(record, ["comments", "commentCount", "comment_count"]),
    durationSec: parseDuration(record.durationSec ?? record.duration ?? record.video_duration),
    channel,
    publishedAt: pickString(record, ["publishedAt", "published_at", "createTime", "uploadDate"]),
  };
}

function normalizeReddit(item: unknown): ViralRedditItem | null {
  const record = asRecord(item);
  if (!record) return null;
  const id = pickString(record, ["id", "name"]);
  const title = pickString(record, ["title"]);
  if (title.length === 0) return null;
  const permalink = pickString(record, ["permalink", "url"]);
  return {
    kind: "reddit",
    id: id || permalink || title,
    title,
    subreddit: pickString(record, ["subreddit"]),
    score: pickNumber(record, ["score", "ups", "upvotes"]),
    comments: pickNumber(record, ["comments", "num_comments", "numComments"]),
    url: permalink.startsWith("http") ? permalink : `https://www.reddit.com${permalink}`,
    selftext: pickString(record, ["selftext", "body"]).slice(0, 800),
  };
}

function normalizeX(item: unknown): ViralXItem | null {
  const record = asRecord(item);
  if (!record) return null;
  const metrics = asRecord(record.public_metrics) ?? {};
  const id = pickString(record, ["id", "id_str"]);
  const text = pickString(record, ["text", "full_text", "content"]);
  if (text.length === 0) return null;
  return {
    kind: "x",
    id: id || text.slice(0, 32),
    text,
    likes: pickNumber({ ...metrics, ...record }, ["like_count", "likes", "favorite_count"]),
    retweets: pickNumber({ ...metrics, ...record }, ["retweet_count", "retweets"]),
    replies: pickNumber({ ...metrics, ...record }, ["reply_count", "replies"]),
    url: id ? `https://x.com/i/web/status/${id}` : "https://x.com",
  };
}

function normalizeCn(item: unknown, src: "xhs" | "dy"): ViralCnSocialItem | null {
  const outer = asRecord(item);
  if (!outer) return null;
  const business = asRecord(outer.business_data);
  const nested = business ? asRecord(business.aweme_info) : null;
  const record = nested ?? asRecord(outer.aweme_info) ?? outer;
  const noteCard = asRecord(record.note_card) ?? record;
  const interact =
    asRecord(noteCard.interact_info) ?? asRecord(record.statistics) ?? record;
  const user = asRecord(noteCard.user) ?? asRecord(record.author) ?? {};
  const id = pickString(noteCard, ["note_id", "noteId", "aweme_id", "id"]);
  const title = pickString(noteCard, ["display_title", "title", "desc"]);
  if (title.length === 0) return null;
  const url =
    pickString(record, ["share_url", "url", "note_url"]) ||
    (id ? (src === "xhs" ? `https://www.xiaohongshu.com/explore/${id}` : `https://www.douyin.com/video/${id}`) : "");
  if (url.length === 0) return null;
  return {
    kind: "cn",
    src,
    id: id || url,
    title,
    author: pickString(user, ["nickname", "name", "unique_id"]),
    likes: pickNumber(interact, ["liked_count", "likedCount", "likes", "digg_count", "like_count"]),
    collects: pickNumber(interact, ["collected_count", "collectedCount", "collect_count", "collects"]),
    comments: pickNumber(interact, ["comment_count", "commentCount", "comments"]),
    url,
  };
}

function normalizeComment(item: unknown, src: ViralJobSpec["src"]): ViralCommentItem | null {
  const record = asRecord(item);
  if (!record) return null;
  const text = pickString(record, ["text", "content", "comment", "body"]);
  if (text.length === 0) return null;
  const authorRecord = asRecord(record.author);
  const id = pickString(record, ["id", "commentId", "comment_id"]);
  return {
    kind: "comment",
    src,
    id: id || `${src}:${text.slice(0, 24)}`,
    videoId: pickString(record, ["videoId", "video_id"]),
    text,
    likes: pickNumber(record, ["likes", "likeCount", "like_count"]),
    author: pickString(record, ["author", "authorName", "authorDisplayName"]) ||
      (authorRecord ? pickString(authorRecord, ["name", "nickname"]) : ""),
  };
}

export function normalizePlatformOutput(job: ViralJobSpec, output: unknown): ViralDataset {
  const dataset = emptyViralDataset();
  const items = itemsOf(output);
  for (const item of items) {
    if (job.src === "rd") {
      const reddit = normalizeReddit(item);
      if (reddit) dataset.reddit.push(reddit);
    } else if (job.src === "x") {
      const tweet = normalizeX(item);
      if (tweet) dataset.x.push(tweet);
    } else if (job.src === "xhs" || job.src === "dy") {
      const social = normalizeCn(item, job.src);
      if (social) dataset.cn.push(social);
    } else if (job.src === "cm") {
      const comment = normalizeComment(item, job.src);
      if (comment) dataset.comments.push(comment);
    } else {
      const video = normalizeVideo(item, job.src);
      if (video) dataset.videos.push(video);
    }
  }
  return dataset;
}

function mergeRuns(runs: readonly ViralRunRecord[]): ViralRunRecord[] {
  return runs.map((run) => ({ ...run }));
}

export function dedupeAndSortDataset(dataset: ViralDataset): ViralDataset {
  const videos = new Map<string, ViralVideoItem>();
  for (const item of dataset.videos) videos.set(`${item.src}:${item.id}`, item);
  const comments = new Map<string, ViralCommentItem>();
  for (const item of dataset.comments) comments.set(`${item.src}:${item.id}`, item);
  const reddit = new Map<string, ViralRedditItem>();
  for (const item of dataset.reddit) reddit.set(item.id, item);
  const x = new Map<string, ViralXItem>();
  for (const item of dataset.x) x.set(item.id, item);
  const cn = new Map<string, ViralCnSocialItem>();
  for (const item of dataset.cn) cn.set(`${item.src}:${item.id}`, item);
  return {
    videos: [...videos.values()].sort((a, b) => b.views - a.views),
    comments: [...comments.values()].sort((a, b) => b.likes - a.likes),
    reddit: [...reddit.values()].sort((a, b) => b.score - a.score),
    x: [...x.values()].sort((a, b) => b.likes - a.likes),
    cn: [...cn.values()].sort((a, b) => b.likes - a.likes),
    runs: mergeRuns(dataset.runs),
  };
}

export function translateMonidError(message: string): string {
  const text = typeof message === "string" ? message.trim() : "";
  const minutes = /rate\s*limit[^\d]*(\d+)\s*(?:minute|min|分钟)/i.exec(text);
  if (minutes) return `Monid 免费额度已限流，请约 ${minutes[1]} 分钟后再试。`;
  if (/rate\s*limit|too many requests|429/i.test(text)) return "Monid 接口请求过于频繁，请稍后再试。";
  if (/temporarily unavailable|service unavailable|503/i.test(text)) return "Monid 服务暂时不可用，请稍后重试。";
  if (/timed?\s*out|timeout|408/i.test(text)) return "Monid 请求超时，请稍后重试。";
  if (/nothing found|no results|not found|empty/i.test(text)) return "没有找到相关内容，换个关键词试试。";
  return text.length > 0 ? text : "Monid 请求失败，请稍后重试。";
}
