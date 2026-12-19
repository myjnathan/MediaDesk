import type http from "node:http";
import {
  PairingService,
  createMediaDeskServer,
  detectLanHost,
  detectTailscaleHost,
  encodeQr,
  isCompanionMode,
  resolveCompanionHost,
  type CompanionMode,
  type MediaDeskServerRuntime,
  type NetworkInterfaceMap,
  type PairingDeviceRecord,
} from "../../../../packages/server/src/index.ts";
import type { MediaDeskRuntime } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { isDraftTarget } from "../../../../packages/core/src/studio/draft-first.ts";
import type {
  CompanionConfigureInput,
  CompanionPairingOfferView,
  CompanionStatus,
} from "../shared/ipc-companion-types.ts";

const DEFAULT_COMPANION_PORT = 47_825;
export const COMPANION_DEVICES_KEY = "companion/devices.json";

export type CompanionServiceErrorCode = "invalid_mode" | "bind_failed" | "not_running";

export class CompanionServiceError extends Error {
  readonly code: CompanionServiceErrorCode;

  constructor(code: CompanionServiceErrorCode, message: string) {
    super(`CompanionServiceError: ${code}: ${message}`);
    this.name = "CompanionServiceError";
    this.code = code;
  }
}

export interface CompanionServiceOptions {
  runtime: MediaDeskRuntime;
  now?: () => Date;
  interfaces?: NetworkInterfaceMap;
  initialDevices?: PairingDeviceRecord[];
  persistDevices?: (devices: PairingDeviceRecord[]) => void | Promise<void>;
  defaultPort?: number;
  pwaDir?: string | null;
  localApiKey?: string;
}

class CompanionPushError extends Error {
  readonly code: "unsupported_platform" | "copy_required";

  constructor(code: "unsupported_platform" | "copy_required") {
    super(`CompanionPushError: ${code}`);
    this.name = "CompanionPushError";
    this.code = code;
  }
}

export function serverRuntime(runtime: MediaDeskRuntime): MediaDeskServerRuntime {
  return {
    listBriefings: () => runtime.listBriefings(),
    latestBriefing: () => runtime.latestBriefing(),
    listDrafts: () => runtime.listDrafts(),
    pushDraft: async (id, options) => {
      if (options?.platform !== undefined) {
        if (!isDraftTarget(options.platform)) throw new CompanionPushError("unsupported_platform");
        if (options.platform === "x") throw new CompanionPushError("copy_required");
        return runtime.pushDraftToDrafts(id, options.platform);
      }
      const draft = await runtime.getDraft(id);
      if (draft.platform && draft.platform !== "x" && runtime.hasDraftTransport) {
        return runtime.pushDraftToDrafts(id, draft.platform);
      }
      return runtime.pushDraft(id);
    },
    rewriteDraft: (id, instruction) => runtime.rewriteDraft(id, instruction),
    listSubagents: () => runtime.listSubagents(),
    startSubagent: (type, input) => runtime.startSubagent(type, input),
    syncPlatforms: (platforms) => runtime.syncPlatforms(platforms),
    importMcpDraft: (input) => runtime.importMcpDraft(input),
    generateBriefing: () => runtime.generateBriefing(),
  };
}

function hostForUrl(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function isPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 65_535;
}

export class CompanionService {
  readonly #runtime: MediaDeskRuntime;
  readonly #pairing: PairingService;
  readonly #interfaces: NetworkInterfaceMap | undefined;
  readonly #defaultPort: number;
  readonly #pwaDir: string | null | undefined;
  readonly #localApiKey: string | undefined;
  #mode: CompanionMode = "disabled";
  #host: string | null = null;
  #server: http.Server | null = null;

  constructor(options: CompanionServiceOptions) {
    this.#runtime = options.runtime;
    this.#interfaces = options.interfaces;
    this.#defaultPort = isPort(options.defaultPort) ? options.defaultPort : DEFAULT_COMPANION_PORT;
    this.#pwaDir = options.pwaDir;
    this.#localApiKey = options.localApiKey;
    this.#pairing = new PairingService({
      now: options.now,
      initialDevices: options.initialDevices,
      onDevicesChanged: options.persistDevices
        ? (devices) => {
            void Promise.resolve(options.persistDevices!(devices)).catch((error: unknown) => {
              console.warn("Companion device registry could not be persisted.", error);
            });
          }
        : undefined,
    });
  }

  get pairing(): PairingService {
    return this.#pairing;
  }

  status(): CompanionStatus {
    const running = this.#server !== null && this.#server.listening;
    const address = this.#server?.address();
    const port = address !== null && typeof address === "object" ? address.port : null;
    const baseUrl =
      running && port !== null && this.#host !== null
        ? `http://${hostForUrl(this.#host)}:${port}`
        : null;
    return {
      mode: this.#mode,
      running,
      host: running ? this.#host : null,
      port: running ? port : null,
      baseUrl,
      tailscaleHost: detectTailscaleHost(this.#interfaces),
      lanHost: detectLanHost(this.#interfaces),
      offerExpiresAt:
        running ? (this.#pairing.currentOffer()?.expiresAt ?? null) : null,
      devices: this.#pairing.listDevices(),
    };
  }

  async configure(input: CompanionConfigureInput): Promise<CompanionStatus> {
    if (!isCompanionMode(input.mode)) {
      throw new CompanionServiceError("invalid_mode", `unknown companion mode ${String(input.mode)}`);
    }
    if (input.host !== undefined && typeof input.host !== "string") {
      throw new CompanionServiceError("invalid_mode", "companion host must be a string");
    }
    if (input.port !== undefined && !isPort(input.port)) {
      throw new CompanionServiceError("bind_failed", "companion port must be 0-65535");
    }

    await this.stop();
    this.#mode = input.mode;
    if (input.mode === "disabled") return this.status();

    const host = resolveCompanionHost(input.mode, {
      host: input.host,
      interfaces: this.#interfaces,
    });
    if (host === null) return this.status();

    const port = input.port ?? this.#defaultPort;
    const server = createMediaDeskServer({
      runtime: serverRuntime(this.#runtime),
      host,
      pairing: {
        service: this.#pairing,
        ...(this.#localApiKey !== undefined && this.#localApiKey.length > 0
          ? { token: this.#localApiKey }
          : {}),
      },
      ...(this.#pwaDir !== undefined ? { pwaDir: this.#pwaDir } : {}),
    });
    try {
      await listen(server, port, host);
    } catch (error) {
      await close(server);
      throw new CompanionServiceError(
        "bind_failed",
        error instanceof Error ? error.message : "companion server could not listen",
      );
    }
    this.#server = server;
    this.#host = host;
    return this.status();
  }

  createPairingOffer(): CompanionPairingOfferView {
    const status = this.status();
    if (!status.running || status.baseUrl === null) {
      throw new CompanionServiceError("not_running", "companion server is not running");
    }
    const offer = this.#pairing.createOffer();
    const uri = `mediadesk://pair?v=1&base=${encodeURIComponent(status.baseUrl)}&token=${encodeURIComponent(offer.token)}`;
    return {
      uri,
      code: offer.code,
      expiresAt: offer.expiresAt,
      qr: encodeQr(uri),
    };
  }

  cancelPairingOffer(): CompanionStatus {
    this.#pairing.cancelOffer();
    return this.status();
  }

  revokeDevice(id: string): boolean {
    return this.#pairing.revokeDevice(id);
  }

  async stop(): Promise<void> {
    this.#pairing.cancelOffer();
    const server = this.#server;
    this.#server = null;
    this.#host = null;
    if (server) await close(server);
  }

  async dispose(): Promise<void> {
    await this.stop();
  }
}

function listen(server: http.Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = (): void => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

function close(server: http.Server): Promise<void> {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => resolve());
    server.closeAllConnections();
  });
}
