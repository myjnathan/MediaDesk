import type { BilingualSummary, HandoffJournal, HandoffTarget } from "../../shared/bilingual.ts";

export type WorksFilter = "all" | "media" | "bilingual";

export const WORKS_FILTERS: ReadonlyArray<{ id: WorksFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "media", label: "图文视频" },
  { id: "bilingual", label: "双语版本" },
];

export function workKindBadges(work: { article?: boolean; video?: boolean; count?: number }): string[] {
  if (work.video) return work.count && work.count > 1 ? ["图文", "短片"] : ["短片"];
  if (work.article) return ["文章"];
  return ["图文"];
}

function citedFolders(notice: string): string[] {
  const names = new Set<string>();
  for (const match of notice.matchAll(/授权文件夹《([^》]+)》/g)) names.add(match[1]!);
  return [...names];
}

export function revokedCitationFolders(notice: string, activeFolders: string[] | null): string[] {
  if (!notice || !activeFolders) return [];
  return citedFolders(notice).filter((name) => !activeFolders.includes(name));
}

export function standardItems<T extends { title: string }>(
  filter: WorksFilter,
  items: T[],
  query: string,
): T[] {
  if (filter === "bilingual") return [];
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((row) => row.title.toLowerCase().includes(needle));
}

export function bilingualItems(
  filter: WorksFilter,
  items: BilingualSummary[],
  query: string,
): BilingualSummary[] {
  if (filter === "media") return [];
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items.filter((row) =>
    [row.goal, row.xhs.title, row.x.text].join(" ").toLowerCase().includes(needle),
  );
}

export function worksEmptyVisible(
  filter: WorksFilter,
  standardCount: number,
  bilingualCount: number,
): boolean {
  if (filter === "bilingual" || standardCount > 0) return false;
  return filter === "all" ? bilingualCount === 0 : true;
}

export function approvalLabel(approval: "approved" | "unapproved"): string {
  return approval === "approved" ? "已核对" : "待核对";
}

export function platformRevisions(summary: { xhs: { revision: number }; x: { revision: number } }): string {
  return `小红书 v${summary.xhs.revision} · X v${summary.x.revision}`;
}

const HANDOFF_TARGETS: readonly HandoffTarget[] = ["xiaohongshu-cn", "x-en"];

export function handoffSummary(
  journal: HandoffJournal | null | undefined,
): { label: string; tone: "ok" | "muted" | "warn" } {
  if (!journal) return { label: "模拟交接 · 未开始", tone: "muted" };
  const states = HANDOFF_TARGETS.map((target) => journal.targets[target]?.state ?? "idle");
  const done = states.filter((state) => state === "done").length;
  if (done === HANDOFF_TARGETS.length) return { label: "模拟交接 2/2 完成", tone: "ok" };
  if (states.some((state) => state === "rejected" || state === "pending")) {
    return { label: `模拟交接 ${done}/2 · 待恢复`, tone: "warn" };
  }
  return { label: `模拟交接 ${done}/2`, tone: "muted" };
}
