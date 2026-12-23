import type {
  BilingualSummary,
  HandoffJournal,
  HandoffRecord,
  HandoffState,
} from "../../shared/bilingual.ts";

export type WorkKind = "bilingual";
export type WorkFormatKind = "mixed" | "gallery" | "thread" | "single";

export interface WorkFormat {
  kind: WorkFormatKind;
  short: string;
  label: string;
}

export interface WorkRowModel {
  key: string;
  kind: WorkKind;
  id: string;
  title: string;
  meta: string;
  search: string;
  status: string;
  ok: boolean;
  sortKey: number;
  format: WorkFormat;
}

function workKey(kind: WorkKind, id: string): string {
  return `${kind}:${id}`;
}

export function parseWorkKey(raw: string | null): { kind: WorkKind; id: string } | null {
  if (!raw) return null;
  if (raw.startsWith("bilingual:")) return { kind: "bilingual", id: raw.slice("bilingual:".length) };
  return null;
}

export function handoffStateLabel(state: HandoffState | undefined): string {
  if (state === "done") return "已核对回执";
  if (state === "pending") return "待核实";
  if (state === "rejected") return "已拒绝";
  return "未分发";
}

export function recordLabel(record: HandoffRecord | undefined): string {
  if (!record) return "尚无本地交接记录";
  return `${handoffStateLabel(record.state)} · ${record.message}`;
}

export function formatWorkTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("zh-CN", { hour12: false });
}

function bilingualStatus(item: BilingualSummary, journal?: HandoffJournal): { label: string; ok: boolean } {
  const approved = item.xhs.approval === "approved" && item.x.approval === "approved";
  if (!approved) return { label: "待审核", ok: false };
  const records = [journal?.targets["xiaohongshu-cn"], journal?.targets["x-en"]].filter(
    (record): record is HandoffRecord => Boolean(record),
  );
  if (records.some((record) => record.state === "done")) return { label: "草稿已回读", ok: true };
  if (records.some((record) => record.state === "pending")) return { label: "待核实", ok: false };
  return { label: "已审核 · 待分发", ok: true };
}

export function describeBilingual(item: BilingualSummary, journal?: HandoffJournal): WorkRowModel {
  const status = bilingualStatus(item, journal);
  const title = item.xhs.title || item.goal || "双语作品";
  const goal = item.goal ? `${truncatePreview(item.goal, 42)} · ` : "";
  const meta = `${goal}小红书 v${item.xhs.revision} · X v${item.x.revision} · ${item.xhs.cards} 张图卡`;
  return {
    key: workKey("bilingual", item.id),
    kind: "bilingual",
    id: item.id,
    title,
    meta,
    search: `${title} ${item.goal} ${item.xhs.title} ${item.x.text}`,
    status: status.label,
    ok: status.ok,
    sortKey: Date.parse(item.updatedAt) || 0,
    format: describeWorkFormat(item),
  };
}

function normalizedCount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
}

export function describeWorkFormat(item: Pick<BilingualSummary, "xhs" | "x">): WorkFormat {
  const cards = normalizedCount(item.xhs.cards);
  const posts = normalizedCount(item.x.posts);
  const kind: WorkFormatKind = cards > 1
    ? (posts > 1 ? "mixed" : "gallery")
    : (posts > 1 ? "thread" : "single");
  const short = kind === "mixed" ? "图卡+串帖"
    : kind === "gallery" ? "多图卡"
      : kind === "thread" ? "串帖" : "单帖";
  const cardsLabel = cards > 1 ? `小红书 ${cards} 张图卡`
    : cards === 1 ? "小红书单张图卡" : "无小红书图卡";
  const postsLabel = posts > 1 ? `X ${posts} 条串帖`
    : posts === 1 ? "X 单帖" : "无 X 帖";
  return { kind, short, label: `${cardsLabel} · ${postsLabel}` };
}

export function approvalStatus(state: "unapproved" | "approved"): { label: string; ok: boolean } {
  return state === "approved" ? { label: "已审核", ok: true } : { label: "待审核", ok: false };
}

export function truncatePreview(text: string, limit = 70): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  let cut = clean.slice(0, limit);
  const boundary = cut.lastIndexOf(" ");
  if (boundary > Math.floor(limit * 0.5)) cut = cut.slice(0, boundary);
  return `${cut.replace(/[\s,，、;；:：.。!！?？-]+$/u, "")}…`;
}

function decodeUrlSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export interface SourceSummary {
  title: string;
  domain: string;
  url: string;
}

export function sourceSummary(source: { title?: string; url?: string }): SourceSummary {
  const url = decodeUrlSafe((source.url ?? "").trim());
  let domain = "";
  let tail = "";
  try {
    const parsed = new URL(url);
    domain = parsed.hostname.replace(/^www\./, "");
    tail = decodeUrlSafe(parsed.pathname.split("/").filter(Boolean).pop() ?? "");
  } catch {
    tail = url;
  }
  const title = decodeUrlSafe((source.title ?? "").trim()) || tail || domain || "未命名来源";
  return { title, domain, url };
}

export function cleanWorkNotice(notice: string, hasSources: boolean): string {
  const text = (notice ?? "").trim();
  if (!text || !hasSources) return text;
  const kept: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      kept.push("");
      continue;
    }
    const citation = /^\d+\.\s*\[[^\]]*\]\([^)]*\)\s*$/.test(trimmed);
    const heading = /^(?:.*[·・]\s*)?检索来源\s*$/u.test(trimmed);
    const bareUrl = /^(?:https?:\/\/|www\.)\S+$/i.test(trimmed);
    const markdownLink = /^\[[^\]]*\]\([^)]*\)\s*$/.test(trimmed);
    if (citation || heading || bareUrl || markdownLink) continue;
    const cleaned = trimmed
      .replace(/\[([^\]]*)\]\(\s*(?:https?:\/\/|www\.)[^)]*\)/gi, "$1")
      .replace(/(?:https?:\/\/|www\.)\S+/gi, "")
      .trim();
    if (cleaned) kept.push(cleaned);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
