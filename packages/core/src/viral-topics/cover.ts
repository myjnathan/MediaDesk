import type {
  ViralCoverSize,
  ViralCoverSizeKey,
  ViralTopicSuggestion,
} from "./types.ts";

export const VIRAL_COVER_SIZES: Record<ViralCoverSizeKey, ViralCoverSize> = {
  "16:9": { key: "16:9", label: "横版 16:9", width: 1536, height: 864 },
  "9:16": { key: "9:16", label: "竖版 9:16", width: 864, height: 1536 },
  "3:4": { key: "3:4", label: "小红书 3:4", width: 1152, height: 1536 },
  "4:3": { key: "4:3", label: "方屏 4:3", width: 1536, height: 1152 },
  "1:1": { key: "1:1", label: "方形 1:1", width: 1024, height: 1024 },
  "2.35:1": { key: "2.35:1", label: "电影 2.35:1", width: 1888, height: 800 },
  "5:2": { key: "5:2", label: "长横幅 5:2", width: 2000, height: 800 },
};

export function defaultCoverSizeForFormat(format: string): ViralCoverSizeKey {
  const text = typeof format === "string" ? format.toLowerCase() : "";
  if (/小红书|rednote|xiaohongshu|xhs|种草/.test(text)) return "3:4";
  if (/抖音|tiktok|shorts|reels|竖屏|9:16/.test(text)) return "9:16";
  if (/长图|banner|横幅|5:2/.test(text)) return "5:2";
  if (/电影|cinema|2\.35/.test(text)) return "2.35:1";
  if (/方形|1:1|头像/.test(text)) return "1:1";
  if (/4:3|方屏/.test(text)) return "4:3";
  return "16:9";
}

export function buildCoverPrompt(
  topic: Pick<ViralTopicSuggestion, "title" | "why" | "format">,
  size: ViralCoverSize,
): string {
  const lines = [
    `为一篇内容创作 ${size.label} 封面，画幅 ${size.width}x${size.height}。`,
    `主题标题：${topic.title}`,
  ];
  if (topic.why.length > 0) lines.push(`核心卖点：${topic.why}`);
  if (topic.format.length > 0) lines.push(`内容形式：${topic.format}`);
  lines.push(
    "风格：现代编辑设计、留白克制、主体清晰、强对比，适合中文社媒封面。",
    "画面中如需文字，只使用标题本身，确保中文字形准确；不要添加水印、二维码或额外标语。",
  );
  return lines.join("\n");
}

export function isAllowedMonidOverflowUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) return false;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  return host === "sfs.monid.ai" || (host.startsWith("sfs.") && host.endsWith(".monid.ai"));
}
