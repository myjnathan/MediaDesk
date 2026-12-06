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

export interface DesktopBootstrapConfig {
  apiPort: number;
  llmClient?: LlmClient;
  briefingConfig?: Partial<BriefingByokConfig>;
}

export function startHeadlessCore(config: DesktopBootstrapConfig = { apiPort: 47890 }) {
  const ledger = new QuotaLedger("free", 3);
  const keyStore = new ApiKeyStore();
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

  // Security redline: bind 127.0.0.1 only.
  server.listen(config.apiPort, "127.0.0.1");
  return { server, ledger, keyStore };
}
