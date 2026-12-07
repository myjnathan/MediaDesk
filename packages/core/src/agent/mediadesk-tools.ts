// Draft-First / Pull-Only creator tools registered with the embedded Pi Agent.
// Every tool in this module is read-only: the host interface deliberately has no
// save, publish or MCP-write method, and propose_draft_edit only returns LCS
// paragraph hunks for human review. Nothing here can auto-mutate a draft.

import { Type } from "@mariozechner/pi-ai";
import type { Static, TSchema } from "@mariozechner/pi-ai";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import type { StorageDriver } from "../storage/storage-driver.ts";
import { diffParagraphs, type ParagraphHunk } from "../studio/diff.ts";
import { isDraftTarget } from "../studio/draft-first.ts";
import { runGuardrail } from "../studio/guardrail.ts";
import { runStyleCheck } from "../studio/style-check.ts";
import { analyzeTitle } from "../studio/title-score.ts";

/** Must match the key MediaDeskRuntime uses to persist drafts. */
export const MEDIADESK_DRAFTS_KEY = "runtime/drafts.json";

const DEFAULT_LIST_LIMIT = 20;
const MAX_LIST_LIMIT = 100;
const MAX_MARKDOWN_LENGTH = 100_000;

export interface MediaDeskDraftSummary {
  id: string;
  title: string;
  status?: string;
  updatedAt?: string;
}

export interface MediaDeskDraftRecord extends MediaDeskDraftSummary {
  markdown: string;
}

export interface MediaDeskScheduleEntry {
  id: string;
  draftId: string;
  platform: string;
  plannedAt: string | null;
  status: string;
}

export interface MediaDeskNextSlot {
  plannedAt: string;
  platform: string;
  timezone?: string;
}

export interface MediaDeskMcpSource {
  id: string;
  name: string;
  transport: string;
  configured?: boolean;
}

export interface MediaDeskMcpDocument {
  sourceId: string;
  documentId: string;
  title: string;
  markdown: string;
  url?: string;
}

/**
 * Read-only data access for the creator tools. It intentionally exposes no
 * write, publish or remote-mutation method so Draft-First and Pull-Only hold
 * structurally, not just by convention.
 */
export interface MediaDeskToolHost {
  listDrafts(): Promise<MediaDeskDraftSummary[]>;
  getDraft(draftId: string): Promise<MediaDeskDraftRecord | null>;
  searchDrafts(query: string, limit: number): Promise<MediaDeskDraftSummary[]>;
  readStyle(): Promise<string>;
  listSchedule(): Promise<MediaDeskScheduleEntry[]>;
  suggestNextSlot(platform: string): Promise<MediaDeskNextSlot | null>;
  listMcpSources(): Promise<MediaDeskMcpSource[]>;
  pullMcpDocument(sourceId: string, documentId: string): Promise<MediaDeskMcpDocument>;
}

export class MediaDeskToolError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`MediaDeskToolError: ${code}: ${message}`);
    this.name = "MediaDeskToolError";
    this.code = code;
  }
}

function clampLimit(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_LIST_LIMIT;
  return Math.min(MAX_LIST_LIMIT, Math.max(1, Math.floor(value)));
}

function defineTool<P extends TSchema, D>(
  name: string,
  label: string,
  description: string,
  parameters: P,
  run: (args: Static<P>) => Promise<D>,
): AgentTool<P, D> {
  return {
    name,
    label,
    description,
    parameters,
    execute: async (_toolCallId, args) => {
      const details = await run(args);
      return { content: [{ type: "text", text: JSON.stringify(details) }], details };
    },
  };
}

interface ResolvedSource {
  source: "draft" | "markdown";
  markdown: string;
  title?: string;
  draftId?: string;
}

async function resolveSource(
  host: MediaDeskToolHost,
  draftId: unknown,
  markdown: unknown,
): Promise<ResolvedSource> {
  const hasDraft = draftId !== undefined;
  const hasMarkdown = markdown !== undefined;
  if (hasDraft === hasMarkdown) {
    throw new MediaDeskToolError("invalid_source", "provide exactly one of draftId or markdown");
  }
  if (hasDraft) {
    if (typeof draftId !== "string" || draftId.trim().length === 0) {
      throw new MediaDeskToolError("invalid_source", "draftId must be a non-empty string");
    }
    const draft = await host.getDraft(draftId);
    if (!draft) throw new MediaDeskToolError("draft_not_found", `draft ${draftId} does not exist`);
    return { source: "draft", markdown: draft.markdown, title: draft.title, draftId: draft.id };
  }
  if (typeof markdown !== "string" || markdown.trim().length === 0) {
    throw new MediaDeskToolError("invalid_source", "markdown must be a non-empty string");
  }
  if (markdown.length > MAX_MARKDOWN_LENGTH) {
    throw new MediaDeskToolError("too_large", `markdown exceeds ${MAX_MARKDOWN_LENGTH} characters`);
  }
  return { source: "markdown", markdown };
}

function requirePlatform(value: unknown): string {
  if (!isDraftTarget(value)) {
    throw new MediaDeskToolError("invalid_platform", `unsupported platform: ${String(value)}`);
  }
  return value;
}

interface SearchableDraftStorage extends StorageDriver {
  search(
    query: string,
    options?: { limit?: number; key?: string },
  ): Promise<Array<{ docId: string; title: string }>>;
}

/**
 * Draft search backed by the storage driver's FTS index when it has one
 * (SqliteStorageDriver indexes runtime/drafts.json), with a deterministic
 * id/title substring fallback for drivers without search.
 */
export async function searchDraftsInStorage(
  storage: StorageDriver,
  drafts: readonly MediaDeskDraftSummary[],
  query: string,
  limit = DEFAULT_LIST_LIMIT,
): Promise<MediaDeskDraftSummary[]> {
  const text = typeof query === "string" ? query.trim() : "";
  if (text.length === 0) return [];
  const capped = clampLimit(limit);
  const candidate = storage as Partial<SearchableDraftStorage>;
  if (typeof candidate.search === "function") {
    const hits = await candidate.search(text, { key: MEDIADESK_DRAFTS_KEY, limit: capped });
    const byId = new Map(drafts.map((draft) => [draft.id, draft]));
    const ordered = hits.map((hit) => byId.get(hit.docId)).filter((draft) => draft !== undefined);
    if (ordered.length > 0) return ordered.slice(0, capped);
  }
  const needle = text.toLowerCase();
  return drafts
    .filter(
      (draft) =>
        draft.id.toLowerCase().includes(needle) || draft.title.toLowerCase().includes(needle),
    )
    .slice(0, capped);
}

export function createMediaDeskTools(host: MediaDeskToolHost): AgentTool<any>[] {
  const listDrafts = defineTool(
    "list_drafts",
    "列出草稿",
    "Read-only: list local drafts newest-first metadata. Never mutates or publishes.",
    Type.Object({
      limit: Type.Optional(Type.Number({ minimum: 1, maximum: MAX_LIST_LIMIT })),
    }),
    async (args: { limit?: number }) => {
      const limit = clampLimit(args.limit);
      const drafts = (await host.listDrafts()).slice(0, limit);
      return { drafts, count: drafts.length };
    },
  );

  const searchDrafts = defineTool(
    "search_drafts",
    "搜索草稿",
    "Read-only: full-text search over local drafts (SQLite FTS when available). Never publishes.",
    Type.Object({
      query: Type.String({ minLength: 1, maxLength: 200 }),
      limit: Type.Optional(Type.Number({ minimum: 1, maximum: MAX_LIST_LIMIT })),
    }),
    async (args: { query: string; limit?: number }) => {
      const query = args.query.trim();
      if (query.length === 0) throw new MediaDeskToolError("invalid_query", "query is empty");
      const drafts = await host.searchDrafts(query, clampLimit(args.limit));
      return { query, drafts, count: drafts.length };
    },
  );

  const readDraft = defineTool(
    "read_draft",
    "读取草稿",
    "Read-only: read one draft's title and markdown. Never edits the draft.",
    Type.Object({ draftId: Type.String({ minLength: 1 }) }),
    async (args: { draftId: string }) => {
      const draft = await host.getDraft(args.draftId);
      if (!draft) {
        throw new MediaDeskToolError("draft_not_found", `draft ${args.draftId} does not exist`);
      }
      return {
        id: draft.id,
        title: draft.title,
        markdown: draft.markdown,
        status: draft.status,
        updatedAt: draft.updatedAt,
      };
    },
  );

  const readStyle = defineTool(
    "read_style",
    "读取风格指南",
    "Read-only: read STYLE.md so replies follow the creator's voice.",
    Type.Object({}),
    async () => {
      const markdown = await host.readStyle();
      return { markdown, characters: markdown.length };
    },
  );

  const runStyleCheckTool = defineTool(
    "run_style_check",
    "文风检查",
    "Read-only deterministic style check over a draft or markdown. Never edits or publishes.",
    Type.Object({
      draftId: Type.Optional(Type.String({ minLength: 1 })),
      markdown: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_MARKDOWN_LENGTH })),
    }),
    async (args: { draftId?: string; markdown?: string }) => {
      const source = await resolveSource(host, args.draftId, args.markdown);
      const report = runStyleCheck(source.markdown);
      return { source: source.source, findings: report.findings, stats: report.stats };
    },
  );

  const runGuardrailTool = defineTool(
    "run_guardrail",
    "合规检查",
    "Read-only platform guardrail (sensitive words, links, limits, images). Never pushes or publishes.",
    Type.Object({
      draftId: Type.Optional(Type.String({ minLength: 1 })),
      markdown: Type.Optional(Type.String({ minLength: 1, maxLength: MAX_MARKDOWN_LENGTH })),
      platform: Type.String({ minLength: 1 }),
    }),
    async (args: { draftId?: string; markdown?: string; platform: string }) => {
      const platform = requirePlatform(args.platform);
      const source = await resolveSource(host, args.draftId, args.markdown);
      const report = runGuardrail({
        markdown: source.markdown,
        platform: platform as Parameters<typeof runGuardrail>[0]["platform"],
        ...(source.title !== undefined ? { title: source.title } : {}),
      });
      return { source: source.source, ...report };
    },
  );

  const scoreHeadline = defineTool(
    "score_headline",
    "标题评分",
    "Read-only deterministic 0-100 headline score with rewrite hints. Never edits the draft.",
    Type.Object({ title: Type.String({ minLength: 1, maxLength: 200 }) }),
    async (args: { title: string }) => analyzeTitle(args.title),
  );

  const proposeDraftEdit = defineTool(
    "propose_draft_edit",
    "建议改稿",
    "Draft-First: return LCS paragraph diff hunks for human review. Never applies edits, saves or publishes.",
    Type.Object({
      draftId: Type.String({ minLength: 1 }),
      markdown: Type.String({ minLength: 1, maxLength: MAX_MARKDOWN_LENGTH }),
    }),
    async (args: { draftId: string; markdown: string }) => {
      const draft = await host.getDraft(args.draftId);
      if (!draft) {
        throw new MediaDeskToolError("draft_not_found", `draft ${args.draftId} does not exist`);
      }
      const hunks: ParagraphHunk[] = diffParagraphs(draft.markdown, args.markdown);
      return {
        draftId: draft.id,
        autoApplied: false,
        requiresHumanReview: true,
        changed: hunks.length > 0,
        hunks,
      };
    },
  );

  const listScheduleTool = defineTool(
    "list_schedule",
    "列出排期",
    "Read-only: list schedule items, optionally filtered by platform. Never pushes drafts.",
    Type.Object({
      platform: Type.Optional(Type.String({ minLength: 1 })),
      limit: Type.Optional(Type.Number({ minimum: 1, maximum: MAX_LIST_LIMIT })),
    }),
    async (args: { platform?: string; limit?: number }) => {
      const items = (await host.listSchedule())
        .filter((item) => args.platform === undefined || item.platform === args.platform)
        .sort((a, b) => {
          if (a.plannedAt === null && b.plannedAt === null) return a.id < b.id ? -1 : 1;
          if (a.plannedAt === null) return 1;
          if (b.plannedAt === null) return -1;
          return a.plannedAt < b.plannedAt ? -1 : a.plannedAt > b.plannedAt ? 1 : 0;
        })
        .slice(0, clampLimit(args.limit));
      return { items, count: items.length };
    },
  );

  const suggestNextSlot = defineTool(
    "suggest_next_slot",
    "建议发布时段",
    "Read-only: suggest the next open posting slot for a platform. Never schedules or pushes.",
    Type.Object({ platform: Type.String({ minLength: 1 }) }),
    async (args: { platform: string }) => {
      const platform = requirePlatform(args.platform);
      const slot = await host.suggestNextSlot(platform);
      return { platform, slot };
    },
  );

  const listMcpSources = defineTool(
    "list_mcp_sources",
    "列出 MCP 来源",
    "Pull-Only: list configured external MCP sources. Never writes back to them.",
    Type.Object({}),
    async () => {
      const sources = await host.listMcpSources();
      return { sources, count: sources.length };
    },
  );

  const pullMcpDoc = defineTool(
    "pull_mcp_doc",
    "拉取外部文档",
    "Pull-Only: fetch one external MCP document as markdown. Never modifies the remote source.",
    Type.Object({
      sourceId: Type.String({ minLength: 1 }),
      documentId: Type.String({ minLength: 1 }),
    }),
    async (args: { sourceId: string; documentId: string }) => {
      const document = await host.pullMcpDocument(args.sourceId, args.documentId);
      return { ...document, pullOnly: true };
    },
  );

  return [
    listDrafts,
    searchDrafts,
    readDraft,
    readStyle,
    runStyleCheckTool,
    runGuardrailTool,
    scoreHeadline,
    proposeDraftEdit,
    listScheduleTool,
    suggestNextSlot,
    listMcpSources,
    pullMcpDoc,
  ];
}
