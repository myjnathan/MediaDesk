import {
  API_KEYS_STORAGE_KEY,
  ApiKeyStore,
  LIVE_API_KEY_PREFIX,
} from "../api-server/api-key-store.ts";
import { QUOTA_LEDGER_STORAGE_KEY, QuotaLedger } from "../billing/quota-ledger.ts";
import type { PlanTier } from "../billing/quota-ledger.ts";
import type { SqliteStorageDriver } from "../../../../packages/core/src/storage/sqlite-storage-driver.ts";

export function createPersistentBillingStores(
  storage: SqliteStorageDriver,
  initialTier: PlanTier,
  initialQuota: number,
): { ledger: QuotaLedger; apiKeyStore: ApiKeyStore } {
  const ledger = new QuotaLedger(initialTier, initialQuota, { storage });
  const apiKeyStore = new ApiKeyStore({ storage, keyPrefix: LIVE_API_KEY_PREFIX });
  try {
    const ledgerSnapshot = storage.readJsonSync<unknown>(QUOTA_LEDGER_STORAGE_KEY);
    if (ledgerSnapshot !== null) ledger.loadSnapshot(ledgerSnapshot);
    const keySnapshot = storage.readJsonSync<unknown>(API_KEYS_STORAGE_KEY);
    if (keySnapshot !== null) apiKeyStore.loadSnapshot(keySnapshot);
  } catch (error) {
    console.warn("Billing persistence could not be hydrated; starting with fresh state.", error);
  }
  return { ledger, apiKeyStore };
}
