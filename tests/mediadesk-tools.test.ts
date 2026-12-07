import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import {
  createMediaDeskTools,
  MediaDeskToolError,
  MEDIADESK_DRAFTS_KEY,
  searchDraftsInStorage,
  type MediaDeskDraftRecord,
  type MediaDeskToolHost,
} from "../packages/core/src/agent/mediadesk-tools.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";

const DRAFT: MediaDeskDraftRecord = {
  id: "draft-1",
  title: "发布计划",
  markdown: "# 发布计划\n\n第一段内容。\n\n第二段内容。",
  status: "draft",
  updatedAt: "2026-12-07T00:00:00.000Z",
};

interface Fixture {
  host: MediaDeskToolHost;
  calls: string[];
  mutations: string[];
}

function fixture(draft: MediaDeskDraftRecord = DRAFT): Fixture {
  const calls: string[] = [];
  const mutations: string[] = [];
  const host: MediaDeskToolHost & {
    saveDraft?: () => Promise<never>;
    publishDraft?: () => Promise<never>;
    writeMcpDocument?: () => Promise<never>;
  } = {
    async listDrafts() {
      calls.push("listDrafts");
      return [{ id: draft.id, title: draft.title, status: draft.status }];
    },
    async getDraft(draftId: string) {
      calls.push(`getDraft:${draftId}`);
      return draftId === draft.id ? draft : null;
    },
    async searchDrafts(query: string, limit: number) {
      calls.push(`searchDrafts:${query}:${limit}`);
      return query.trim().length > 0
        ? [{ id: draft.id, title: draft.title, status: draft.status }]
        : [];
    },
    async readStyle() {
      calls.push("readStyle");
      return "# 风格\n保持真诚。";
    },
    async listSchedule() {
      calls.push("listSchedule");
      return [
        {
          id: "sch-2",
          draftId: draft.id,
          platform: "xiaohongshu",
          plannedAt: "2026-12-09T01:00:00.000Z",
          status: "scheduled",
        },
        {
          id: "sch-1",
          draftId: draft.id,
          platform: "wechat-mp",
          plannedAt: null,
          status: "draft",
        },
      ];
    },
    async suggestNextSlot(platform: string) {
      calls.push(`suggestNextSlot:${platform}`);
      return { plannedAt: "2026-12-10T01:00:00.000Z", platform, timezone: "Asia/Shanghai" };
    },
    async listMcpSources() {
      calls.push("listMcpSources");
      return [{ id: "notion", name: "Notion", transport: "sse", configured: true }];
    },
    async pullMcpDocument(sourceId: string, documentId: string) {
      calls.push(`pullMcpDocument:${sourceId}:${documentId}`);
      return {
        sourceId,
        documentId,
        title: "外部文档",
        markdown: "# 外部文档\n\n拉取内容。",
      };
    },
    async saveDraft() {
      mutations.push("saveDraft");
      throw new Error("draft save must not be reachable from tools");
    },
    async publishDraft() {
      mutations.push("publishDraft");
      throw new Error("publishing must not be reachable from tools");
    },
    async writeMcpDocument() {
      mutations.push("writeMcpDocument");
      throw new Error("MCP writes must not be reachable from tools");
    },
  };
  return { host, calls, mutations };
}

function byName(tools: readonly AgentTool<any>[]): Map<string, AgentTool<any>> {
  return new Map(tools.map((tool) => [tool.name, tool]));
}

const EXPECTED_TOOLS = [
  "list_drafts",
  "search_drafts",
  "read_draft",
  "read_style",
  "run_style_check",
  "run_guardrail",
  "score_headline",
  "propose_draft_edit",
  "list_schedule",
  "suggest_next_slot",
  "list_mcp_sources",
  "pull_mcp_doc",
];

test("createMediaDeskTools registers the full read-only creator tool set", () => {
  const { host } = fixture();
  const tools = createMediaDeskTools(host);
  assert.deepEqual(tools.map((tool) => tool.name).sort(), [...EXPECTED_TOOLS].sort());
  for (const tool of tools) {
    assert.equal(typeof tool.label, "string");
    assert.ok(tool.label.length > 0);
    assert.ok(tool.description.length > 0);
    assert.equal(typeof tool.execute, "function");
  }
});

test("every creator tool is Draft-First and Pull-Only: no mutation or publish path is reached", async () => {
  const state = fixture();
  const draftBefore = JSON.stringify(DRAFT);
  const tools = byName(createMediaDeskTools(state.host));

  await tools.get("list_drafts")!.execute("c1", { limit: 10 });
  await tools.get("search_drafts")!.execute("c2", { query: "发布", limit: 5 });
  await tools.get("read_draft")!.execute("c3", { draftId: DRAFT.id });
  await tools.get("read_style")!.execute("c4", {});
  await tools.get("run_style_check")!.execute("c5", { draftId: DRAFT.id });
  await tools.get("run_guardrail")!.execute("c6", { draftId: DRAFT.id, platform: "wechat-mp" });
  await tools.get("score_headline")!.execute("c7", { title: "如何用 3 步写出好标题？" });
  const proposal = await tools.get("propose_draft_edit")!.execute("c8", {
    draftId: DRAFT.id,
    markdown: "# 发布计划\n\n第一段内容已改写。\n\n第二段内容。",
  });
  await tools.get("list_schedule")!.execute("c9", {});
  await tools.get("suggest_next_slot")!.execute("c10", { platform: "xiaohongshu" });
  await tools.get("list_mcp_sources")!.execute("c11", {});
  const pulled = await tools.get("pull_mcp_doc")!.execute("c12", {
    sourceId: "notion",
    documentId: "doc-1",
  });

  assert.deepEqual(state.mutations, []);
  assert.equal(JSON.stringify(DRAFT), draftBefore);
  const proposalDetails = proposal.details as { autoApplied: boolean; changed: boolean };
  assert.equal(proposalDetails.autoApplied, false);
  assert.equal(proposalDetails.changed, true);
  const pulledDetails = pulled.details as { pullOnly: boolean; markdown: string };
  assert.equal(pulledDetails.pullOnly, true);
  assert.ok(pulledDetails.markdown.includes("拉取内容"));
});

test("propose_draft_edit returns LCS paragraph hunks without touching the stored draft", async () => {
  const state = fixture();
  const tools = byName(createMediaDeskTools(state.host));
  const revised = "# 发布计划\n\n第一段内容已改写。\n\n第二段内容。";
  const result = await tools.get("propose_draft_edit")!.execute("call", {
    draftId: DRAFT.id,
    markdown: revised,
  });
  const details = result.details as {
    hunks: Array<{ kind: string; oldLines: string[]; newLines: string[] }>;
    requiresHumanReview: boolean;
  };
  assert.equal(details.hunks.length, 1);
  assert.equal(details.hunks[0]?.kind, "replace");
  assert.deepEqual(details.hunks[0]?.oldLines, ["第一段内容。"]);
  assert.deepEqual(details.hunks[0]?.newLines, ["第一段内容已改写。"]);
  assert.equal(details.requiresHumanReview, true);
  assert.equal(DRAFT.markdown, "# 发布计划\n\n第一段内容。\n\n第二段内容。");
  assert.equal(state.mutations.includes("saveDraft"), false);
});

test("source-based tools require exactly one draftId or markdown and validate platforms", async () => {
  const state = fixture();
  const tools = byName(createMediaDeskTools(state.host));
  await assert.rejects(
    tools.get("run_style_check")!.execute("c1", {}),
    (error: unknown) => error instanceof MediaDeskToolError && error.code === "invalid_source",
  );
  await assert.rejects(
    tools.get("run_guardrail")!.execute("c2", {
      draftId: DRAFT.id,
      markdown: "# 正文",
      platform: "wechat-mp",
    }),
    (error: unknown) => error instanceof MediaDeskToolError && error.code === "invalid_source",
  );
  await assert.rejects(
    tools.get("run_guardrail")!.execute("c3", { markdown: "# 正文", platform: "unknown" }),
    (error: unknown) => error instanceof MediaDeskToolError && error.code === "invalid_platform",
  );

  const guardrail = await tools.get("run_guardrail")!.execute("c4", {
    markdown: "这是一篇稳赚不赔的内容。",
    platform: "xiaohongshu",
  });
  const report = guardrail.details as { ok: boolean; counts: { block: number } };
  assert.equal(report.ok, false);
  assert.ok(report.counts.block > 0);
});

test("search_drafts uses SQLite FTS for drafts and falls back for short queries", async () => {
  const rootDir = await fsp.mkdtemp(path.join(os.tmpdir(), "mediadesk-tools-fts-"));
  const driver = new SqliteStorageDriver({ rootDir, migrateLegacy: false });
  try {
    await driver.writeJson(MEDIADESK_DRAFTS_KEY, [
      { id: "d1", title: "周报", markdown: "本周发布了新产品线。" },
      { id: "d2", title: "随笔", markdown: "记录日常灵感。" },
    ]);
    const summaries = [
      { id: "d1", title: "周报" },
      { id: "d2", title: "随笔" },
    ];
    const ftsHits = await searchDraftsInStorage(driver, summaries, "新产品", 10);
    assert.deepEqual(ftsHits.map((hit) => hit.id), ["d1"]);
    const shortHits = await searchDraftsInStorage(driver, summaries, "周报", 10);
    assert.deepEqual(shortHits.map((hit) => hit.id), ["d1"]);
    const fallback = await searchDraftsInStorage(new MemoryStorageDriver(), summaries, "随笔", 10);
    assert.deepEqual(fallback.map((hit) => hit.id), ["d2"]);
  } finally {
    driver.close();
    await fsp.rm(rootDir, { recursive: true, force: true });
  }
});

test("packages/core/src/agent stays electron-free and within the 400 line budget", async () => {
  const dir = path.join(process.cwd(), "packages/core/src/agent");
  const entries = await fsp.readdir(dir);
  const sources = entries.filter((name) => name.endsWith(".ts"));
  assert.ok(sources.includes("pi-agent-runtime.ts"));
  assert.ok(sources.includes("mediadesk-tools.ts"));
  for (const name of sources) {
    const content = await fsp.readFile(path.join(dir, name), "utf8");
    assert.equal(/from\s+["']electron["']/.test(content), false, `${name} must not import electron`);
    assert.equal(/require\(\s*["']electron["']\s*\)/.test(content), false, `${name} must not require electron`);
    const lines = content.split("\n").length;
    assert.ok(lines <= 400, `${name} has ${lines} lines (cap 400)`);
  }
});
