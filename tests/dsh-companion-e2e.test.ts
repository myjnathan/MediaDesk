import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  CompanionApiError,
  createCompanionRuntimePort,
  createDshPlugin,
  installMediaDeskDshPlugin,
  loadMediaDeskPluginConfig,
  type DshToolResult,
} from "../packages/dsh-plugin/src/index.ts";
import { CompanionService } from "../apps/desktop/src/main/companion-service.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { LocalCredentialVault } from "../packages/core/src/vault/credential-vault.ts";
import type { McpContentSource } from "../packages/core/src/mcp-client/index.ts";

const NOW = "2026-12-07T12:00:00.000Z";

interface Harness {
  baseUrl: string;
  runtime: MediaDeskRuntime;
}

function tempRoot(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mediadesk-dsh-e2e-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function textOf(result: DshToolResult): Record<string, unknown> {
  assert.equal(result.isError, undefined);
  assert.equal(result.content.length, 1);
  return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

function fakeMcp(): McpContentSource {
  return {
    listServers: () => [],
    fetchDocumentAsDraft: async (input) => ({
      id: `${input.serverId}:${input.documentId}`,
      serverId: input.serverId,
      source: "notion",
      sourceDocumentId: input.documentId,
      title: "DSH 拉稿",
      markdown: "# 来自 Notion 的草稿",
      fetchedAt: NOW,
    }),
  };
}

async function startCompanion(t: TestContext, apiKey: string): Promise<Harness> {
  const runtime = await MediaDeskRuntime.create({
    storage: new MemoryStorageDriver(),
    vault: new LocalCredentialVault("dsh-e2e-passphrase"),
    now: () => new Date(NOW),
    mcp: fakeMcp(),
    generateBriefing: async () => ({
      status: "generated",
      generatedAt: NOW,
      summary: "今日 DSH 简报",
      model: "gpt-test",
      sourceCount: 2,
    }),
    syncPlatforms: async (platforms) =>
      (platforms ?? []).map((platform) => ({ platform, syncedAt: NOW })),
  });
  t.after(async () => {
    await runtime.close();
  });

  const companion = new CompanionService({
    runtime,
    now: () => new Date(NOW),
    pwaDir: null,
    localApiKey: apiKey,
  });
  t.after(async () => {
    await companion.dispose();
  });
  const status = await companion.configure({ mode: "localhost", port: 0 });
  assert.ok(status.baseUrl);
  return { baseUrl: status.baseUrl, runtime };
}

test("all four DSH tools execute real MediaDeskCore actions against the localhost companion API", async (t) => {
  const apiKey = "md_dsh_e2e_0123456789abcdef";
  const harness = await startCompanion(t, apiKey);
  const dshHome = path.join(tempRoot(t), ".dsh");

  // One command configures the plugin + localhost API key without manual edits.
  const install = installMediaDeskDshPlugin({
    dshHome,
    apiKey,
    serverUrl: harness.baseUrl,
  });
  assert.equal(install.plugin.apiKey, apiKey);
  assert.equal(install.plugin.serverUrl, harness.baseUrl);

  const { plugin: installed } = loadMediaDeskPluginConfig(dshHome);
  const port = createCompanionRuntimePort({
    baseUrl: installed.serverUrl,
    apiKey: installed.apiKey,
  });
  const plugin = createDshPlugin(port);

  // mediadesk_sync drives the real sync action over HTTP.
  const synced = textOf(
    await plugin.handlers.mediadesk_sync({ platforms: ["x", "xiaohongshu"] }),
  );
  assert.equal(synced.synced, 2);
  assert.equal((await harness.runtime.listSnapshots()).length, 2);

  // mediadesk_import_mcp pulls a document into the draft box.
  const imported = textOf(
    await plugin.handlers.mediadesk_import_mcp({ serverId: "notion", documentId: "page-1" }),
  );
  assert.equal(imported.sourceDocumentId, "page-1");
  assert.equal(imported.title, "DSH 拉稿");
  const draftId = imported.id as string;
  assert.ok(draftId.startsWith("draft_"));
  assert.equal((await harness.runtime.listDrafts()).length, 1);

  // mediadesk_briefing generates a real briefing record.
  const briefing = textOf(await plugin.handlers.mediadesk_briefing({}));
  assert.equal(briefing.summary, "今日 DSH 简报");
  assert.equal((await harness.runtime.listBriefings()).length, 1);

  // mediadesk_push_draft flips the draft to pushed.
  const pushed = textOf(await plugin.handlers.mediadesk_push_draft({ draftId }));
  assert.equal(pushed.status, "pushed");
  assert.equal((await harness.runtime.listDrafts())[0]!.status, "pushed");
});

test("a wrong localhost API key is rejected with 401 before any core action runs", async (t) => {
  const harness = await startCompanion(t, "md_dsh_correct_key_0123456789");
  const port = createCompanionRuntimePort({
    baseUrl: harness.baseUrl,
    apiKey: "md_dsh_wrong_key",
  });

  await assert.rejects(
    () => port.syncPlatforms(["x"]),
    (error: unknown) => {
      assert.ok(error instanceof CompanionApiError);
      assert.equal(error.code, "unauthorized");
      assert.equal(error.status, 401);
      return true;
    },
  );
  assert.equal((await harness.runtime.listSnapshots()).length, 0);
});
