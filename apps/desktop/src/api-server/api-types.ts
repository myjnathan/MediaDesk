import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import type { QuotaLedger } from "../billing/quota-ledger.ts";

export interface LocalApiDependencies {
  ledger: QuotaLedger;
  getSnapshots: () => Promise<AccountMetricSnapshot[]>;
  generateBriefing: () => Promise<string>;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
}
