const DRAFT_TARGETS = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
] as const;

export type DraftTargetPlatform = (typeof DRAFT_TARGETS)[number];
export function isDraftTarget(value: unknown): value is DraftTargetPlatform {
  return typeof value === "string" && (DRAFT_TARGETS as readonly string[]).includes(value);
}
