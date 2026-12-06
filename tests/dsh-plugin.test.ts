import assert from "node:assert/strict";
import test from "node:test";
import {
  DSH_TOOL_NAMES,
  createDshPlugin,
  manifest,
  type DshRuntimePort,
  type DshToolResult,
} from "../packages/dsh-plugin/src/index.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";
import type { McpContentSource, McpDraft } from "../packages/core/src/mcp-client/index.ts";
import type {
  RemoteBriefing,
  RemoteDraft,
} from "../packages/core/src/contracts/remote-api.ts";

const NOW = "2026-12-06T12:00:00.000Z";

const briefing: RemoteBriefing = {
  id: "brief_1",
  generatedAt: NOW,
  summary: "DSH 简报",
  model: "gpt-test",
  sourceCount: 1,
  status: "generated",
};

const draft: RemoteDraft = {
  id: "draft_1",
  title: "DSH 草稿",
  markdown: "# DSH",
  status: "draft",
  source: "notion",
  createdAt: NOW,
  updatedAt: NOW,
};

function textOf(result: DshToolResult): Record<string, unknown> {
  assert.equal(result.isError, undefined);
  assert.equal(result.content.length, 1);
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

test("manifest advertises the four MediaDesk tools", () => {
  assert.equal(manifest.id, "mediadesk");
  assert.deepEqual(
    manifest.tools.map((tool) => tool.name),
    [...DSH_TOOL_NAMES],
  );
  for (const tool of manifest.tools) {
    assert.equal(tool.inputSchema.type, "object");
  }
});

test("tool handlers drive the runtime port and serialize results", async () => {
  const calls: string[] = [];
  const runtime: DshRuntimePort = {
    syncPlatforms: async (platforms) => {
      calls.push(`sync:${(platforms ?? []).join(",")}`);
      return [{ platform: "x" }];
    },
    importMcpDraft: async (input) => {
      calls.push(`import:${input.serverId}:${input.documentId}`);
      return { ...draft, sourceDocumentId: input.documentId };
    },
    generateBriefing: async () => {
      calls.push("briefing");
      return briefing;
    },
    pushDraft: async (draftId) => {
      calls.push(`push:${draftId}`);
      return { ...draft, id: draftId, status: "pushed" };
    },
  };

  const plugin = createDshPlugin(runtime);

  const synced = textOf(await plugin.handlers.mediadesk_sync({ platforms: ["x"] }));
  assert.equal(synced.synced, 1);

  const imported = textOf(
    await plugin.handlers.mediadesk_import_mcp({ serverId: "notion", documentId: "page-1" }),
  );
  assert.equal(imported.sourceDocumentId, "page-1");

  const briefed = textOf(await plugin.handlers.mediadesk_briefing({}));
  assert.equal(briefed.summary, "DSH 简报");

  const pushed = textOf(await plugin.handlers.mediadesk_push_draft({ draftId: "draft_1" }));
  assert.equal(pushed.status, "pushed");

  assert.deepEqual(calls, [
    "sync:x",
    "import:notion:page-1",
    "briefing",
    "push:draft_1",
  ]);
});

test("tool handlers reject invalid input and report runtime failures safely", async () => {
  let called = 0;
  const runtime: DshRuntimePort = {
    syncPlatforms: async () => {
      called += 1;
      return [];
    },
    importMcpDraft: async () => {
      called += 1;
      return draft;
    },
    generateBriefing: async () => {
      called += 1;
      return briefing;
    },
    pushDraft: async () => {
      called += 1;
      throw new Error("push failed locally");
    },
  };
  const plugin = createDshPlugin(runtime);

  const missing = await plugin.handlers.mediadesk_import_mcp({ serverId: "notion" });
  assert.equal(missing.isError, true);

  const badSync = await plugin.handlers.mediadesk_sync({ platforms: ["..", 3] });
  assert.equal(badSync.isError, true);
  assert.equal(called, 0);

  const failed = await plugin.handlers.mediadesk_push_draft({ draftId: "draft_1" });
  assert.equal(failed.isError, true);
  assert.ok(failed.content[0].text.includes("push failed locally"));
});

function fakeMcp(draftIn: McpDraft): McpContentSource {
  return {
    listServers: () => [],
    fetchDocumentAsDraft: async (input) => ({
      ...draftIn,
      serverId: input.serverId,
      sourceDocumentId: input.documentId,
    }),
  };
}

test("DSH plugin drives a real MediaDeskRuntime end to end", async () => {
  const runtime = await MediaDeskRuntime.create({
    storage: new MemoryStorageDriver(),
    vault: new LocalCredentialVault("dsh-passphrase"),
    now: () => new Date(NOW),
    mcp: fakeMcp({
      id: "notion:page-1",
      serverId: "notion",
      source: "notion",
      sourceDocumentId: "page-1",
      title: "DSH 草稿",
      markdown: "# DSH",
      fetchedAt: NOW,
    }),
    generateBriefing: async () => ({
      status: "generated",
      generatedAt: NOW,
      summary: "DSH 简报",
      model: "gpt-test",
      sourceCount: 1,
    }),
    syncPlatforms: async (platforms) =>
      (platforms ?? []).map((platform) => ({ platform, syncedAt: NOW })),
  });

  const plugin = createDshPlugin(runtime);
  try {
    textOf(await plugin.handlers.mediadesk_sync({ platforms: ["x"] }));
    assert.equal((await runtime.listSnapshots()).length, 1);

    const imported = textOf(
      await plugin.handlers.mediadesk_import_mcp({ serverId: "notion", documentId: "page-1" }),
    );
    const draftId = imported.id as string;
    assert.ok(draftId.startsWith("draft_"));

    textOf(await plugin.handlers.mediadesk_push_draft({ draftId }));
    assert.equal((await runtime.listDrafts())[0].status, "pushed");

    const briefed = textOf(await plugin.handlers.mediadesk_briefing({}));
    assert.equal(briefed.summary, "DSH 简报");
    assert.equal((await runtime.listBriefings()).length, 1);
  } finally {
    await runtime.close();
  }
});
