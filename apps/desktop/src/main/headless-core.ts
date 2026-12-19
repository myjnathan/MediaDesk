import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import type { AccountMetricSnapshot } from "../adapters/platforms.ts";
import { QuotaLedger } from "../billing/quota-ledger.ts";
import { LlmNotConfiguredError } from "../api-server/api-types.ts";
import { ApiKeyStore, createLocalApiServer } from "../api-server/local-api.ts";
import {
  BriefingEngine,
  createOpenAiCompatibleClient,
} from "../core/briefing-engine.ts";
import type { BriefingByokConfig, LlmClient } from "../core/briefing-engine.ts";
import { SqliteStorageDriver } from "../../../../packages/core/src/storage/sqlite-storage-driver.ts";
import { createPersistentBillingStores } from "./billing-hydration.ts";
import { createDesktopLocalApiServer } from "./local-api-host.ts";
import type { DesktopServices } from "./ipc-types.ts";

export interface DesktopBootstrapConfig {
  apiPort: number;
  llmClient?: LlmClient;
  briefingConfig?: Partial<BriefingByokConfig>;
  dataDir?: string;
  services?: DesktopServices;
}

export interface HeadlessCoreHandle {
  server: ReturnType<typeof createLocalApiServer>;
  ledger: QuotaLedger;
  keyStore: ApiKeyStore;
}

export function startHeadlessCore(
  config: DesktopBootstrapConfig = { apiPort: 47890 },
): HeadlessCoreHandle {
  // Security redline: bind 127.0.0.1 only, in every branch.
  if (config.services) {
    const server = createDesktopLocalApiServer(config.services);
    server.listen(config.apiPort, "127.0.0.1");
    return {
      server,
      ledger: config.services.ledger,
      keyStore: config.services.apiKeyStore,
    };
  }

  const persistent = config.dataDir
    ? createPersistentBillingStores(
        new SqliteStorageDriver({ rootDir: config.dataDir }),
        "free",
        3,
      )
    : { ledger: new QuotaLedger("free", 3), apiKeyStore: new ApiKeyStore() };
  const { ledger, apiKeyStore: keyStore } = persistent;
  const briefingEngine = new BriefingEngine(config.llmClient ?? createOpenAiCompatibleClient());

  const getSnapshots = async (): Promise<AccountMetricSnapshot[]> =>
    SUPPORTED_PLATFORMS.map((p) => ({
      platform: p.id,
      accountName: `${p.displayName}-demo`,
      followers: 0,
      viewsLast7d: 0,
      syncedAt: new Date().toISOString(),
    }));

  const generateBriefing = async (): Promise<string> => {
    const apiKey = config.briefingConfig?.apiKey?.trim() ?? "";
    const model = config.briefingConfig?.model?.trim() ?? "";
    if (apiKey.length === 0 || model.length === 0) {
      throw new LlmNotConfiguredError();
    }
    const briefing = await briefingEngine.generate(await getSnapshots(), {
      ...config.briefingConfig,
      apiKey,
      model,
    });
    return briefing.summary;
  };

  const server = createLocalApiServer({ ledger, getSnapshots, generateBriefing }, keyStore);
  server.listen(config.apiPort, "127.0.0.1");
  return { server, ledger, keyStore };
}
