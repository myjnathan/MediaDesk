import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { DesktopIpcDependencies, IpcHandlers } from "../../apps/desktop/src/main/index.ts";
import { MediaDeskRuntime } from "../../packages/core/src/facade/media-desk-runtime.ts";
import type { McpClientManager } from "../../packages/core/src/mcp-client/manager.ts";
import type {
  McpContentSource,
  McpDraft,
  McpDraftRequest,
  McpServerSummary,
} from "../../packages/core/src/mcp-client/index.ts";
import type { RemoteSubagent } from "../../packages/core/src/contracts/remote-api.ts";
import { FileStorageDriver } from "../../packages/core/src/storage/storage-driver.ts";
import type { WorkspaceSnapshot } from "../../apps/desktop/src/shared/ipc-contract.ts";
import { expectOk, makeHarness } from "./ipc-base-harness.ts";

export interface WorkspaceHarness {
  deps: DesktopIpcDependencies;
  runtime: MediaDeskRuntime;
  storage: FileStorageDriver;
  dir: string;
  source: McpContentSource;
}

export async function makeWorkspaceHarness(
  options: { failingImport?: boolean } = {},
): Promise<WorkspaceHarness> {
  const base = await makeHarness({ quota: 7 });
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-workspace-"));
  const storage = new FileStorageDriver({ rootDir: dir });
  const servers: McpServerSummary[] = [
    { id: "notion", name: "Notion", transport: "stdio", preset: "notion", configured: true },
  ];
  const source: McpContentSource = {
    listServers: () => servers.map((server) => ({ ...server })),
    async fetchDocumentAsDraft(input: McpDraftRequest): Promise<McpDraft> {
      if (options.failingImport) {
        throw new Error("upstream rejected token=super-secret-token");
      }
      return {
        id: `notion:${input.documentId}`,
        serverId: input.serverId,
        source: "notion",
        sourceDocumentId: input.documentId,
        title: input.title ?? "Notion 页面",
        markdown: "# 导入内容",
        url: "https://www.notion.so/page",
        fetchedAt: "2026-12-06T00:00:00.000Z",
      };
    },
  };
  const runtime = new MediaDeskRuntime({
    storage,
    mcp: source,
    now: () => new Date("2026-12-06T00:00:00.000Z"),
    generateBriefing: async () => ({
      generatedAt: "2026-12-06T00:00:00.000Z",
      summary: "最新简报",
      model: "gpt-test",
      sourceCount: 2,
      status: "generated",
    }),
    syncPlatforms: async (platforms) =>
      (platforms ?? ["x"]).map((platform) => ({
        platform,
        accountName: `${platform}-account`,
        followers: 1,
        viewsLast7d: 2,
        syncedAt: "2026-12-06T00:00:00.000Z",
      })),
  });
  const deps: DesktopIpcDependencies = {
    ...base.deps,
    runtime,
    storage,
    mcp: source as unknown as McpClientManager,
  };
  return { deps, runtime, storage, dir, source };
}

export const TERMINAL_SUBAGENT_STATES = new Set(["succeeded", "failed", "cancelled"]);

export async function waitForSnapshotSubagent(
  handlers: IpcHandlers,
  predicate: (record: RemoteSubagent) => boolean,
): Promise<WorkspaceSnapshot> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const snapshot = expectOk<WorkspaceSnapshot>(await handlers["workspace:snapshot"](undefined));
    if (snapshot.subagents.some(predicate)) return snapshot;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail("expected subagent never appeared in workspace snapshot");
}
