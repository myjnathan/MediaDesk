import { CompanionBindError, isCompanionMode } from "../../../../packages/server/src/index.ts";
import { CompanionServiceError } from "./companion-service.ts";
import { fail, ok, readOptionalRecord } from "./ipc-result.ts";
import type { IpcHandlers } from "./ipc-types.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";

type CompanionHandlers = Partial<
  Pick<
    IpcHandlers,
    | "companion:status"
    | "companion:configure"
    | "companion:pairing-offer"
    | "companion:cancel-pairing"
    | "companion:revoke-device"
  >
>;

const UNAVAILABLE: CompanionHandlers = {
  "companion:status": async () => fail("COMPANION_UNAVAILABLE"),
  "companion:configure": async () => fail("COMPANION_UNAVAILABLE"),
  "companion:pairing-offer": async () => fail("COMPANION_UNAVAILABLE"),
  "companion:cancel-pairing": async () => fail("COMPANION_UNAVAILABLE"),
  "companion:revoke-device": async () => fail("COMPANION_UNAVAILABLE"),
};

export function createCompanionHandlers(deps: DesktopIpcDependencies): CompanionHandlers {
  const companion = deps.companion;
  if (!companion) return UNAVAILABLE;

  return {
    "companion:status": async () => ok(companion.status()),

    "companion:configure": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record || !isCompanionMode(record.mode)) {
        return fail("COMPANION_INVALID_MODE");
      }
      let port: number | undefined;
      if (record.port !== undefined) {
        if (
          typeof record.port !== "number" ||
          !Number.isInteger(record.port) ||
          record.port < 0 ||
          record.port > 65_535
        ) {
          return fail("INVALID_PAYLOAD", "Companion port must be 0-65535");
        }
        port = record.port;
      }
      let host: string | undefined;
      if (record.host !== undefined) {
        if (typeof record.host !== "string") {
          return fail("INVALID_PAYLOAD", "Companion host must be a string");
        }
        host = record.host;
      }
      try {
        return ok(await companion.configure({ mode: record.mode, host, port }));
      } catch (error) {
        if (error instanceof CompanionBindError) {
          return fail("COMPANION_BIND_FAILED", error.message);
        }
        if (error instanceof CompanionServiceError) {
          if (error.code === "invalid_mode") return fail("COMPANION_INVALID_MODE", error.message);
          return fail("COMPANION_BIND_FAILED", error.message);
        }
        throw error;
      }
    },

    "companion:pairing-offer": async () => {
      try {
        return ok(companion.createPairingOffer());
      } catch (error) {
        if (error instanceof CompanionServiceError && error.code === "not_running") {
          return fail("COMPANION_NOT_RUNNING");
        }
        throw error;
      }
    },

    "companion:cancel-pairing": async () => ok(companion.cancelPairingOffer()),

    "companion:revoke-device": async (payload) => {
      const record = readOptionalRecord(payload);
      const deviceId = record?.deviceId;
      if (typeof deviceId !== "string" || deviceId.trim().length === 0) {
        return fail("INVALID_PAYLOAD", "deviceId is required");
      }
      if (!companion.revokeDevice(deviceId)) {
        return fail("COMPANION_DEVICE_NOT_FOUND");
      }
      return ok(companion.status());
    },
  };
}
