import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import type { QuotaLedger } from "../billing/quota-ledger.ts";

export interface LocalApiDependencies {
  ledger: QuotaLedger;
  getSnapshots: () => Promise<AccountMetricSnapshot[]>;
  generateBriefing: () => Promise<string>;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
}

export class LlmNotConfiguredError extends Error {
  readonly code = "LLM_NOT_CONFIGURED";

  constructor() {
    super("LLM_NOT_CONFIGURED");
    this.name = "LlmNotConfiguredError";
  }
}
