import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AccountMetricSnapshot, PlatformId } from "../../apps/desktop/src/adapters/platforms.ts";
import { ApiKeyStore } from "../../apps/desktop/src/api-server/local-api.ts";
import { QuotaLedger } from "../../apps/desktop/src/billing/quota-ledger.ts";
import type { LlmClient } from "../../apps/desktop/src/core/briefing-engine.ts";
import { BriefingEngine } from "../../apps/desktop/src/core/briefing-engine.ts";
import { SnapshotStore } from "../../apps/desktop/src/core/snapshot-store.ts";
import type { LicenseClaims } from "../../apps/license-server/src/server.ts";
import { LocalCredentialVault } from "../../apps/desktop/src/vault/credential-vault.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "../../apps/desktop/src/main/index.ts";
import type { SessionCaptureManager } from "../../apps/desktop/src/main/session-capture.ts";
import type { IpcResult } from "../../apps/desktop/src/shared/ipc-contract.ts";

export type Handler = (payload: unknown) => Promise<IpcResult<unknown>>;

export function handlerFor(handlers: IpcHandlers, channel: string): Handler {
  return (handlers as unknown as Record<string, Handler>)[channel]!;
}

export function expectOk<T>(result: IpcResult<unknown>): T {
  if (!result.ok) {
    throw new Error(`expected ok, got ${JSON.stringify(result)}`);
  }
  return result.data as T;
}

export function expectError(result: IpcResult<unknown>): { code: string; message: string } {
  if (result.ok) throw new Error(`expected error, got ${JSON.stringify(result)}`);
  return result.error;
}

export function snapshot(platform: PlatformId): AccountMetricSnapshot {
  return {
    platform,
    accountName: `${platform}-account`,
    followers: 10,
    viewsLast7d: 20,
    syncedAt: "2026-12-06T00:00:00Z",
  };
}

export interface Harness {
  deps: DesktopIpcDependencies;
  vault: LocalCredentialVault;
  snapshotStore: SnapshotStore;
  ledger: QuotaLedger;
  apiKeyStore: ApiKeyStore;
}

export interface HarnessOptions {
  tier?: "free" | "pro";
  quota?: number;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
  getSnapshots?: () => Promise<AccountMetricSnapshot[]>;
  llmClient?: LlmClient;
  verifyLicenseToken?: (token: string) => LicenseClaims | null;
  sessions?: SessionCaptureManager;
}

export async function makeHarness(options: HarnessOptions = {}): Promise<Harness> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-ipc-"));
  const vault = new LocalCredentialVault(`test-passphrase-${Math.random()}`);
  const snapshotStore = new SnapshotStore({ filePath: path.join(dir, "snapshots.json") });
  const briefingEngine = new BriefingEngine(
    options.llmClient ?? { complete: async () => "每日简报摘要" },
    () => new Date("2026-12-06T00:00:00Z"),
  );
  const ledger = new QuotaLedger(options.tier ?? "pro", options.quota ?? 5);
  const apiKeyStore = new ApiKeyStore();
  const deps: DesktopIpcDependencies = {
    vault,
    snapshotStore,
    briefingEngine,
    ledger,
    apiKeyStore,
  };
  if (options.syncPlatforms) deps.syncPlatforms = options.syncPlatforms;
  if (options.getSnapshots) deps.getSnapshots = options.getSnapshots;
  if (options.verifyLicenseToken) deps.verifyLicenseToken = options.verifyLicenseToken;
  if (options.sessions) deps.sessions = options.sessions;
  return { deps, vault, snapshotStore, ledger, apiKeyStore };
}

export const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
export const RENDERER_DIR = path.join(REPO_ROOT, "apps/desktop/src/renderer-react");

export function readRenderer(file: string): string {
  return fs.readFileSync(path.join(RENDERER_DIR, file), "utf8");
}
