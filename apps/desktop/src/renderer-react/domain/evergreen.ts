import type { EvergreenEntry } from "../../shared/ipc-contract.ts";

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function evergreenCooldownLabel(intervalDays: number): string {
  return `冷却 ${intervalDays} 天`;
}

export function evergreenLastQueuedLabel(entry: EvergreenEntry): string {
  if (!entry.lastQueuedAt) return "尚未回收";
  const date = new Date(entry.lastQueuedAt);
  if (Number.isNaN(date.getTime())) return "尚未回收";
  return `上次回收 ${pad2(date.getMonth() + 1)}/${pad2(date.getDate())} · 共 ${entry.recycleCount} 次`;
}

export function evergreenSummary(entries: EvergreenEntry[]): string {
  return `常青 ${entries.length} 篇`;
}

export function isEvergreen(
  entries: EvergreenEntry[],
  draftId: string,
  platform: string,
): boolean {
  return entries.some(
    (entry) => entry.draftId === draftId && entry.platform === platform && entry.enabled,
  );
}
