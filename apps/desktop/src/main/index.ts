import { SUPPORTED_PLATFORMS } from "../adapters/platforms.ts";
import { QuotaLedger } from "../billing/quota-ledger.ts";
import { ApiKeyStore, createLocalApiServer } from "../api-server/local-api.ts";

export interface DesktopBootstrapConfig {
  apiPort: number;
}

export function startHeadlessCore(config: DesktopBootstrapConfig = { apiPort: 47890 }) {
  const ledger = new QuotaLedger("free", 3);
  const keyStore = new ApiKeyStore();
  const server = createLocalApiServer(
    {
      ledger,
      getSnapshots: async () =>
        SUPPORTED_PLATFORMS.map((p) => ({
          platform: p.id,
          accountName: `${p.displayName}-demo`,
          followers: 0,
          viewsLast7d: 0,
          syncedAt: new Date().toISOString(),
        })),
      generateBriefing: async () => "Daily briefing placeholder",
    },
    keyStore,
  );

  // Security redline: bind 127.0.0.1 only.
  server.listen(config.apiPort, "127.0.0.1");
  return { server, ledger, keyStore };
}
