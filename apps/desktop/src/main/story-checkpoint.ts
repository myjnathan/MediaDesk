import { createHash } from "node:crypto";

export type StorySource = { title: string; snippet: string; url: string; date?: string };
export type PlanStatus = "pending" | "active" | "done" | "failed";
export type PlanStep = { id: string; label: string; status: PlanStatus; detail?: "reused" | "skipped" };
export type StoryPlan = {
  intent: "public" | "local" | "offline";
  searchNeed: string;
  query: string | null;
  constraints: string[];
  steps: PlanStep[];
};
export type CheckpointEntry = {
  sources?: StorySource[];
  query?: string | null;
  notice?: string;
  context?: string;
  at: number;
  lastCallStatus?: "unknown";
};
const CHECKPOINT_TTL_MS = 15 * 60 * 1000;

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}

function attachmentFingerprint(attachment: unknown): string {
  if (attachment && typeof attachment === "object") {
    const item = attachment as Record<string, unknown>;
    if (typeof item.localText === "string") return "local:" + hash(item.localText);
    if (typeof item.serverId === "string" || typeof item.documentId === "string") {
      return "mcp:" + hash(String(item.serverId ?? "") + "\0" + String(item.documentId ?? ""));
    }
  }
  return "none";
}

export function storyFingerprint(goal: string, attachment: unknown): string {
  const normalized = goal.trim().replace(/\s+/gu, " ");
  return hash(normalized + "\0" + attachmentFingerprint(attachment));
}

function sanitizeSources(input: unknown): StorySource[] {
  if (!Array.isArray(input)) return [];
  const rows: StorySource[] = [];
  for (const value of input) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    if (typeof row.title !== "string" || typeof row.snippet !== "string" || typeof row.url !== "string") continue;
    if (row.url.length > 1000 || !URL.canParse(row.url)) continue;
    const url = new URL(row.url);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) continue;
    rows.push({
      title: row.title.slice(0, 100), snippet: row.snippet.slice(0, 340), url: row.url,
      ...(typeof row.date === "string" && row.date ? { date: row.date.slice(0, 20) } : {}),
    });
    if (rows.length === 5) break;
  }
  return rows;
}

export function createStoryPlan(input: {
  intent: StoryPlan["intent"]; searchNeed: string; attachment: "none" | "local" | "mcp";
}): StoryPlan {
  const skipSearch = input.searchNeed === "none";
  return {
    intent: input.intent,
    searchNeed: input.searchNeed,
    query: null,
    constraints: [
      "四页图文，标题与配文独立成句",
      skipSearch ? "不发起外部检索" : "只使用可核对日期的公开来源",
      input.attachment === "none" ? "无附件" : input.attachment === "local" ? "仅本机选定文本" : "仅授权文档",
    ],
    steps: [
      { id: "plan", label: "确认创作约束", status: "done" },
      { id: "search", label: skipSearch ? "确认无需联网检索" : "检索并核对公开资料",
        status: skipSearch ? "done" : "pending", ...(skipSearch ? { detail: "skipped" as const } : {}) },
      { id: "compose", label: "撰写正文与四页画面", status: "pending" },
      { id: "verify", label: "核对画面与来源", status: "pending" },
    ],
  };
}

export function updatePlanStep(plan: StoryPlan | undefined, id: string, status: PlanStatus, detail?: "reused" | "skipped"): void {
  const step = plan?.steps.find(item => item.id === id);
  if (!step) return;
  step.status = status;
  if (detail) step.detail = detail;
}

export function stepProgress(plan: StoryPlan | undefined, phase: string): string {
  if (!plan) return phase;
  const active = plan.steps.findIndex(step => step.status === "active");
  const completed = plan.steps.filter(step => step.status === "done").length;
  const index = active >= 0 ? active + 1 : Math.min(completed + 1, plan.steps.length);
  return phase ? "步骤 " + index + "/" + plan.steps.length + " · " + phase : phase;
}

export function planSnapshot(plan: StoryPlan | undefined): StoryPlan | undefined {
  if (!plan) return undefined;
  return {
    intent: plan.intent,
    searchNeed: plan.searchNeed,
    query: plan.query,
    constraints: [...plan.constraints],
    steps: plan.steps.map(step => ({ ...step })),
  };
}

export class StoryCheckpointStore {
  entries = new Map<string, CheckpointEntry>();
  now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  fresh(key: string): CheckpointEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.now() - entry.at > CHECKPOINT_TTL_MS) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  peek(key: string): CheckpointEntry | undefined {
    const entry = this.fresh(key);
    if (!entry) return undefined;
    return { ...entry, ...(entry.sources ? { sources: [...entry.sources] } : {}) };
  }

  saveSources(key: string, data: { sources: StorySource[]; query: string | null; notice: string; context: string }): void {
    const existing = this.fresh(key);
    this.entries.set(key, {
      ...(existing?.lastCallStatus ? { lastCallStatus: existing.lastCallStatus } : {}),
      sources: sanitizeSources(data.sources),
      query: data.query,
      notice: data.notice.slice(0, 12000),
      context: data.context.slice(0, 4000),
      at: this.now(),
    });
    if (this.entries.size > 32) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  markUnknown(key: string): void {
    const existing = this.fresh(key);
    const base: CheckpointEntry = existing ? existing : { at: this.now() };
    this.entries.set(key, { ...base, lastCallStatus: "unknown", at: this.now() });
  }

  markKnown(key: string): void {
    const entry = this.entries.get(key);
    if (!entry?.lastCallStatus) return;
    delete entry.lastCallStatus;
    if (!entry.sources) this.entries.delete(key);
  }

  clear(key: string): void {
    this.entries.delete(key);
  }

  size(): number {
    return this.entries.size;
  }
}
