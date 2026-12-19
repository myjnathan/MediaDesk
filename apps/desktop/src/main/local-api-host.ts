// Persistent 127.0.0.1 OpenAPI host for the desktop app. It mounts the same
// handler the headless core uses onto real DesktopServices, so external
// companions read the exact SQLite-backed ledger, key store, runtime and
// briefing engine that the UI is using. Never binds any other interface.

import type http from "node:http";
import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import { LlmNotConfiguredError } from "../api-server/api-types.ts";
import { createLocalApiServer } from "../api-server/local-api.ts";
import type { DesktopServices } from "./ipc-types.ts";
import { readLlmSettings } from "./studio-support.ts";

export interface StartedDesktopLocalApi {
  server: http.Server;
  host: "127.0.0.1";
  port: number;
  baseUrl: string;
  close(): Promise<void>;
}

export function createDesktopLocalApiServer(services: DesktopServices): http.Server {
  const getSnapshots = async (): Promise<AccountMetricSnapshot[]> =>
    (await services.runtime.listSnapshots()).map((snapshot) => ({
      platform: snapshot.platform as PlatformId,
      accountName: snapshot.accountName ?? "",
      followers: snapshot.followers ?? 0,
      viewsLast7d: snapshot.viewsLast7d ?? 0,
      syncedAt: snapshot.syncedAt ?? new Date().toISOString(),
    }));

  const generateBriefing = async (): Promise<string> => {
    const settings = readLlmSettings(services.vault);
    const apiKey = settings?.apiKey.trim() ?? "";
    const model = settings?.model.trim() ?? "";
    if (!settings || apiKey.length === 0 || model.length === 0) {
      throw new LlmNotConfiguredError();
    }
    const briefing = await services.briefingEngine.generate(await getSnapshots(), settings);
    await services.runtime.saveBriefing({
      generatedAt: briefing.generatedAt,
      model: briefing.model,
      sourceCount: briefing.sourceCount,
      status: briefing.status,
      summary: briefing.summary,
    });
    return briefing.summary;
  };

  return createLocalApiServer(
    { ledger: services.ledger, getSnapshots, generateBriefing },
    services.apiKeyStore,
  );
}

export async function startDesktopLocalApi(
  services: DesktopServices,
  options: { port?: number } = {},
): Promise<StartedDesktopLocalApi> {
  const server = createDesktopLocalApiServer(services);
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(options.port ?? 0, "127.0.0.1", () => {
      server.off("error", onError);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address !== "object") {
    server.close();
    throw new Error("local API server did not expose a TCP address");
  }
  return {
    server,
    host: "127.0.0.1",
    port: address.port,
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
}
