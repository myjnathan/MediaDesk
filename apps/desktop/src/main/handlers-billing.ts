import type { LicenseClaims } from "../../../license-server/src/server.ts";
import type { MaskedApiKey } from "../api-server/api-key-store.ts";
import type {
  BillingActivateResponse,
  BillingStatus,
  IssuedApiKeyView,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

export const ACTIVE_LICENSE_STORAGE_KEY = "billing/active-license.json";

type SyncReadableStorage = { readJsonSync?: (key: string) => unknown };

function parseActiveLicense(raw: unknown, now: Date): LicenseClaims | null {
  if (!isRecord(raw)) return null;
  const { userId, tier, monthlyQuota, expiresAt } = raw;
  if (typeof userId !== "string" || userId.trim().length === 0) return null;
  if (tier !== "free" && tier !== "pro") return null;
  if (typeof monthlyQuota !== "number" || !Number.isFinite(monthlyQuota) || monthlyQuota < 0) {
    return null;
  }
  if (typeof expiresAt !== "string") return null;
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= now.getTime()) return null;
  return { userId, tier, monthlyQuota, expiresAt };
}

export function createBillingHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  const now = deps.now ?? (() => new Date());
  let activeLicense: LicenseClaims | null = null;
  let hydration: Promise<void> | null = null;

  const hydrate = async (): Promise<void> => {
    const storage = deps.storage;
    if (!storage) return;
    try {
      const syncRead = (storage as SyncReadableStorage).readJsonSync;
      const raw =
        typeof syncRead === "function"
          ? syncRead.call(storage, ACTIVE_LICENSE_STORAGE_KEY)
          : await storage.readJson(ACTIVE_LICENSE_STORAGE_KEY);
      activeLicense = parseActiveLicense(raw, now());
      if (activeLicense) deps.ledger.setPlan(activeLicense.tier, activeLicense.monthlyQuota);
    } catch (error) {
      console.warn("Active license could not be hydrated from storage.", error);
    }
  };
  const ensureHydrated = (): Promise<void> => (hydration ??= hydrate());

  return {
    "billing:status": async () => {
      await ensureHydrated();
      return ok<BillingStatus>({
        tier: deps.ledger.tier,
        remaining: deps.ledger.remaining,
        license: activeLicense,
      });
    },

    "billing:activate": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const token = nonEmptyString(payload.token);
      if (!token) return fail("INVALID_PAYLOAD");
      const verifier = deps.verifyLicenseToken;
      if (!verifier) return fail("LICENSE_NOT_CONFIGURED");

      let claims: LicenseClaims | null;
      try {
        claims = verifier(token);
      } catch {
        return fail("INVALID_LICENSE");
      }
      if (!claims || (claims.tier !== "free" && claims.tier !== "pro")) {
        return fail("INVALID_LICENSE");
      }
      await ensureHydrated();
      activeLicense = claims;
      deps.ledger.setPlan(claims.tier, claims.monthlyQuota);
      await deps.storage?.writeJson(ACTIVE_LICENSE_STORAGE_KEY, claims);
      await deps.ledger.flush();
      return ok<BillingActivateResponse>({
        valid: true,
        tier: claims.tier,
        remaining: deps.ledger.remaining,
        license: claims,
      });
    },

    "apikeys:list": async () => ok<MaskedApiKey[]>(deps.apiKeyStore.listMasked()),

    "apikeys:issue": async () => {
      try {
        const issued = deps.apiKeyStore.issue();
        await deps.apiKeyStore.flush();
        return ok<IssuedApiKeyView>({
          id: issued.record.id,
          prefix: issued.record.prefix,
          masked: `${issued.record.prefix}****`,
          plainKey: issued.plainKey,
        });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },

    "apikeys:revoke": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      try {
        const revoked = deps.apiKeyStore.revokeById(id);
        await deps.apiKeyStore.flush();
        return ok({ id, revoked });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },
  };
}
