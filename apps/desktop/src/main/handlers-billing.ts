import type { LicenseClaims } from "../../../license-server/src/server.ts";
import type { MaskedApiKey } from "../api-server/api-key-store.ts";
import type {
  BillingActivateResponse,
  BillingStatus,
  IssuedApiKeyView,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

export function createBillingHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  let activeLicense: LicenseClaims | null = null;

  return {
    "billing:status": async () =>
      ok<BillingStatus>({
        tier: deps.ledger.tier,
        remaining: deps.ledger.remaining,
        license: activeLicense,
      }),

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
      activeLicense = claims;
      deps.ledger.setPlan(claims.tier, claims.monthlyQuota);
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
        return ok({ id, revoked: deps.apiKeyStore.revokeById(id) });
      } catch {
        return fail("INTERNAL_ERROR");
      }
    },
  };
}
