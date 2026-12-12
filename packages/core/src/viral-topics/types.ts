export type ViralPlatformKey = "yt" | "tt" | "ch" | "cm" | "rd" | "x" | "xhs" | "dy";

export type ViralTikTokRange = "" | "this-week" | "this-month" | "this-year";

export interface ViralTopicForm {
  me: string;
  keywords: string;
  tiktokRange: ViralTikTokRange;
  youtubeChannel: string;
  subreddits: string;
  xHandles: string;
  xhsKeywords: string;
  douyinKeywords: string;
  deepTranscripts: boolean;
}

export const EMPTY_VIRAL_FORM: ViralTopicForm = {
  me: "",
  keywords: "",
  tiktokRange: "",
  youtubeChannel: "",
  subreddits: "",
  xHandles: "",
  xhsKeywords: "",
  douyinKeywords: "",
  deepTranscripts: false,
};

export interface ViralJobSpec {
  src: ViralPlatformKey;
  label: string;
  provider: string;
  endpoint: string;
  input: Record<string, unknown>;
  paid?: number;
  query?: string;
  handle?: string;
}

export interface ViralPlanEstimate {
  jobs: ViralJobSpec[];
  deepCalls: number;
  freeCalls: number;
  paidCalls: number;
  maxUsd: number;
}

export interface ViralVideoItem {
  kind: "video";
  src: ViralPlatformKey;
  id: string;
  title: string;
  url: string;
  views: number;
  likes: number;
  comments: number;
  durationSec: number;
  channel: string;
  publishedAt: string;
  transcript?: string;
}

export interface ViralCommentItem {
  kind: "comment";
  src: ViralPlatformKey;
  id: string;
  videoId: string;
  text: string;
  likes: number;
  author: string;
}

export interface ViralRedditItem {
  kind: "reddit";
  id: string;
  title: string;
  subreddit: string;
  score: number;
  comments: number;
  url: string;
  selftext?: string;
}

export interface ViralXItem {
  kind: "x";
  id: string;
  text: string;
  likes: number;
  retweets: number;
  replies: number;
  url: string;
}

export interface ViralCnSocialItem {
  kind: "cn";
  src: "xhs" | "dy";
  id: string;
  title: string;
  author: string;
  likes: number;
  collects: number;
  comments: number;
  url: string;
}

export interface ViralRunRecord {
  src: ViralPlatformKey;
  label: string;
  provider: string;
  endpoint: string;
  ok: boolean;
  costUsd: number;
  itemCount: number;
  error?: string;
}

export interface ViralDataset {
  videos: ViralVideoItem[];
  comments: ViralCommentItem[];
  reddit: ViralRedditItem[];
  x: ViralXItem[];
  cn: ViralCnSocialItem[];
  runs: ViralRunRecord[];
}

export interface ViralTopicSuggestion {
  title: string;
  why: string;
  format: string;
}

export type ViralCoverSizeKey = "16:9" | "9:16" | "3:4" | "4:3" | "1:1" | "2.35:1" | "5:2";

export interface ViralCoverSize {
  key: ViralCoverSizeKey;
  label: string;
  width: number;
  height: number;
}

export function emptyViralDataset(): ViralDataset {
  return { videos: [], comments: [], reddit: [], x: [], cn: [], runs: [] };
}
