import fs from "node:fs/promises";
import path from "node:path";
import {
  EMPTY_VIRAL_FORM,
  emptyViralDataset,
} from "../../../../packages/core/src/viral-topics/index.ts";
import type {
  ViralCommentItem,
  ViralCnSocialItem,
  ViralDataset,
  ViralRedditItem,
  ViralRunRecord,
  ViralTikTokRange,
  ViralTopicForm,
  ViralTopicSuggestion,
  ViralVideoItem,
  ViralXItem,
} from "../../../../packages/core/src/viral-topics/index.ts";

export const VIRAL_STATE_FILE = "viral-topics-state.json";

export interface PersistedViralState {
  form: ViralTopicForm;
  dataset: ViralDataset;
  topics: ViralTopicSuggestion[];
  balanceUsd: number | null;
  source: "live" | "demo" | "empty";
  updatedAt: string;
}

type FormTextField = Exclude<keyof ViralTopicForm, "tiktokRange" | "deepTranscripts">;

const FORM_FIELDS: ReadonlyArray<readonly [FormTextField, number]> = [
  ["me", 200],
  ["keywords", 2000],
  ["youtubeChannel", 200],
  ["subreddits", 500],
  ["xHandles", 500],
  ["xhsKeywords", 1000],
  ["douyinKeywords", 1000],
];

const TIKTOK_RANGES: ReadonlySet<string> = new Set<ViralTikTokRange>([
  "",
  "this-week",
  "this-month",
  "this-year",
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function readViralForm(
  value: unknown,
  fallback: ViralTopicForm = EMPTY_VIRAL_FORM,
): ViralTopicForm | null {
  if (value === undefined) return { ...fallback };
  const record = asRecord(value);
  if (!record) return null;
  const form: ViralTopicForm = { ...fallback };
  for (const [key, max] of FORM_FIELDS) {
    const raw = record[key];
    if (raw === undefined) continue;
    if (typeof raw !== "string") return null;
    form[key] = raw.trim().slice(0, max);
  }
  if (record.tiktokRange !== undefined) {
    if (typeof record.tiktokRange !== "string" || !TIKTOK_RANGES.has(record.tiktokRange)) {
      return null;
    }
    form.tiktokRange = record.tiktokRange as ViralTikTokRange;
  }
  if (record.deepTranscripts !== undefined) {
    if (typeof record.deepTranscripts !== "boolean") return null;
    form.deepTranscripts = record.deepTranscripts;
  }
  return form;
}

function recordsOf<T>(value: unknown): T[] {
  return Array.isArray(value) ? value.filter((item) => asRecord(item) !== null) as T[] : [];
}

function readDataset(value: unknown): ViralDataset {
  const record = asRecord(value);
  if (!record) return emptyViralDataset();
  return {
    videos: recordsOf<ViralVideoItem>(record.videos),
    comments: recordsOf<ViralCommentItem>(record.comments),
    reddit: recordsOf<ViralRedditItem>(record.reddit),
    x: recordsOf<ViralXItem>(record.x),
    cn: recordsOf<ViralCnSocialItem>(record.cn),
    runs: recordsOf<ViralRunRecord>(record.runs),
  };
}

function readTopics(value: unknown): ViralTopicSuggestion[] {
  const topics: ViralTopicSuggestion[] = [];
  if (!Array.isArray(value)) return topics;
  for (const entry of value) {
    const record = asRecord(entry);
    if (!record || typeof record.title !== "string" || record.title.trim().length === 0) continue;
    topics.push({
      title: record.title,
      why: typeof record.why === "string" ? record.why : "",
      format: typeof record.format === "string" ? record.format : "",
    });
    if (topics.length >= 10) break;
  }
  return topics;
}

function createEmptyViralState(): PersistedViralState {
  return {
    form: { ...EMPTY_VIRAL_FORM },
    dataset: emptyViralDataset(),
    topics: [],
    balanceUsd: null,
    source: "empty",
    updatedAt: "",
  };
}

function parseState(value: unknown): PersistedViralState {
  const record = asRecord(value);
  if (!record) return createEmptyViralState();
  const source =
    record.source === "live" || record.source === "demo" ? record.source : "empty";
  return {
    form: readViralForm(record.form) ?? { ...EMPTY_VIRAL_FORM },
    dataset: readDataset(record.dataset),
    topics: readTopics(record.topics),
    balanceUsd:
      typeof record.balanceUsd === "number" && Number.isFinite(record.balanceUsd)
        ? Math.max(0, record.balanceUsd)
        : null,
    source,
    updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : "",
  };
}

export async function readViralState(dataDir: string | undefined): Promise<PersistedViralState> {
  if (!dataDir) return createEmptyViralState();
  const target = path.join(dataDir, VIRAL_STATE_FILE);
  let text: string;
  try {
    text = await fs.readFile(target, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return createEmptyViralState();
    throw error;
  }
  return parseState(JSON.parse(text) as unknown);
}

export async function writeViralState(
  dataDir: string | undefined,
  state: PersistedViralState,
): Promise<void> {
  if (!dataDir) return;
  await fs.mkdir(dataDir, { recursive: true });
  const target = path.join(dataDir, VIRAL_STATE_FILE);
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(state, null, 2), "utf8");
  await fs.rename(temp, target);
}
