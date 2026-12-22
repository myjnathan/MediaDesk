const DRAFT_TARGETS = ["xiaohongshu", "x"] as const;

export type DraftTargetPlatform = (typeof DRAFT_TARGETS)[number];
export function isDraftTarget(value: unknown): value is DraftTargetPlatform {
  return typeof value === "string" && (DRAFT_TARGETS as readonly string[]).includes(value);
}
