import type { ScheduleItem } from "../schedule/types.ts";
import type { DraftTargetPlatform } from "../studio/draft-first.ts";

/** Derived coarse status for a draft row in the 稿件总表. */
export type DraftRowStatus = "unscheduled" | "scheduled" | "pushed";

export type LibraryErrorCode = "INVALID_VIEW" | "VIEW_NOT_FOUND" | "CORRUPT_STORE";

export class LibraryError extends Error {
  readonly code: LibraryErrorCode;
  readonly detail: string;

  constructor(code: LibraryErrorCode, message: string) {
    super(`LibraryError: ${code}: ${message}`);
    this.name = "LibraryError";
    this.code = code;
    this.detail = message;
  }
}

/** Minimal draft shape the library derives rows from; nothing here is mutated. */
export interface LibraryDraft {
  id: string;
  title: string;
  markdown: string;
  createdAt: string;
  updatedAt: string;
  /** Last successful draft-box push instant, when the draft was pushed. */
  pushedAt?: string;
  /** Explicit target platform recorded on the draft, when any. */
  platform?: DraftTargetPlatform;
  /** Runtime draft status ("draft" | "pushed"), when known. */
  sourceStatus?: "draft" | "pushed";
}

/** Content-mix assignments plus category labels, read from the schedule domain. */
export interface LibraryCategoryLookup {
  /** draftId -> platform -> categoryId */
  assignments: Record<string, Record<string, string>>;
  /** categoryId -> display label */
  labels: Record<string, string>;
}

export interface BuildDraftRowsInput {
  drafts: readonly LibraryDraft[];
  scheduleItems: readonly ScheduleItem[];
  categories?: LibraryCategoryLookup;
  deadlines?: Readonly<Record<string, { deadline: string }>>;
}

/** One derived property row: "each row is a file, each column a property". */
export interface DraftRow {
  draftId: string;
  title: string;
  platform: DraftTargetPlatform | null;
  status: DraftRowStatus;
  categoryId: string | null;
  categoryLabel: string;
  /** CJK-aware word count from the draft markdown. */
  wordCount: number;
  deadline: string | null;
  updatedAt: string;
  pushedAt: string | null;
  /** Earliest upcoming plannedAt among this draft's scheduled items. */
  scheduledAt: string | null;
}

export const DRAFT_SORT_FIELDS = [
  "updatedAt",
  "pushedAt",
  "scheduledAt",
  "deadline",
  "wordCount",
  "title",
  "status",
  "platform",
] as const;

export type DraftSortField = (typeof DRAFT_SORT_FIELDS)[number];

export type DraftSortDirection = "asc" | "desc";

export const DRAFT_GROUP_FIELDS = ["status", "platform", "category"] as const;

export type DraftGroupField = (typeof DRAFT_GROUP_FIELDS)[number];

export interface DraftSortRule {
  field: DraftSortField;
  direction: DraftSortDirection;
}

export interface DraftViewFilter {
  platform?: DraftTargetPlatform | null;
  status?: DraftRowStatus | null;
  categoryId?: string | null;
  /** Include only rows whose deadline falls in [now, now + N days]. */
  deadlineWithinDays?: number | null;
  /** Case-insensitive substring match against the draft title. */
  text?: string | null;
}

export interface DraftViewDefinition {
  id: string;
  name: string;
  filter: DraftViewFilter;
  sort: DraftSortRule[];
  groupBy: DraftGroupField | null;
  builtIn?: boolean;
}

export interface DraftViewGroup {
  key: string;
  label: string;
  rows: DraftRow[];
}

export interface DraftViewResult {
  view: DraftViewDefinition;
  rows: DraftRow[];
  groups: DraftViewGroup[];
  total: number;
}

export const MAX_LIBRARY_VIEWS = 50;
export const MAX_DRAFT_VIEW_NAME = 40;
export const MAX_DRAFT_VIEW_TEXT = 200;
export const UNCATEGORIZED_ROW_LABEL = "未分类";

const DEFAULT_SORT: readonly DraftSortRule[] = Object.freeze([
  { field: "updatedAt", direction: "desc" },
]);

/** Built-in views are never persisted; they are constant definitions. */
export const BUILT_IN_DRAFT_VIEWS: readonly DraftViewDefinition[] = Object.freeze([
  {
    id: "builtin:all",
    name: "全部草稿",
    filter: {},
    sort: [...DEFAULT_SORT],
    groupBy: null,
    builtIn: true,
  },
  {
    id: "builtin:unscheduled",
    name: "待排期",
    filter: { status: "unscheduled" },
    sort: [...DEFAULT_SORT],
    groupBy: null,
    builtIn: true,
  },
  {
    id: "builtin:due-this-week",
    name: "本周到期",
    filter: { deadlineWithinDays: 7 },
    sort: [{ field: "deadline", direction: "asc" }],
    groupBy: null,
    builtIn: true,
  },
  {
    id: "builtin:pushed",
    name: "已推送",
    filter: { status: "pushed" },
    sort: [{ field: "pushedAt", direction: "desc" }],
    groupBy: null,
    builtIn: true,
  },
]);

export function defaultViewSort(): DraftSortRule[] {
  return [...DEFAULT_SORT];
}

export type QueueSkipReason =
  | "unknown_draft"
  | "already_scheduled"
  | "already_pushed"
  | "no_platform"
  | "config_missing"
  | "queue_full"
  | "invalid_selection";

export interface QueueSelectionEntry {
  draftId: string;
  queued: boolean;
  skipReason?: QueueSkipReason;
  itemId?: string;
  plannedAt?: string;
}

export interface QueueSelectionResult {
  entries: QueueSelectionEntry[];
  scheduled: number;
  skipped: number;
}
