import os from "node:os";
import path from "node:path";
import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import { getPlatformAdapter } from "../adapters/index.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  detectChallenge,
  type SessionContext,
} from "../adapters/session-protocol.ts";
import { AdapterHttpError, AdapterParseError } from "../adapters/base-adapter.ts";
import {
  getDefaultDriftMonitor,
  type AdapterDriftMonitor,
} from "../adapters/drift-monitor.ts";
import {
  buildMetricsRequest,
  isLiveMetricsPlatform,
  parseLiveMetrics,
  type LiveMetricsPlatform,
} from "../adapters/live-metrics.ts";
import { recordFixture } from "../adapters/fixture-recorder.ts";
import { fetchPageContextSnapshot, isPageDriverPlatform } from "./page-drivers.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { sessionContextOrNull, sessionHeaders } from "./ipc-session-helpers.ts";
import { MissingCookieError } from "./ipc-result.ts";

async function fetchLiveMetrics(
  deps: DesktopIpcDependencies,
  platform: LiveMetricsPlatform,
  context: SessionContext,
): Promise<AccountMetricSnapshot> {
  const request = buildMetricsRequest(platform, context);
  const response = await fetch(request.url, request.init);
  if (response.status === 401 || response.status === 403) {
    throw new SessionExpiredError(platform);
  }
  if (!response.ok) throw new AdapterHttpError(platform, response.status);

  const text = await response.text();
  const challenge = detectChallenge({
    platform,
    url: response.url || request.url,
    title: "",
    bodyText: text,
  });
  if (challenge) throw new HumanActionRequiredError(platform, challenge.kind);

  const contentType = response.headers.get("content-type") ?? "";
  if (process.env.MEDIADESK_RECORD_FIXTURES === "1" && !/html/i.test(contentType)) {
    const outputDir =
      process.env.MEDIADESK_FIXTURES_DIR ?? path.join(os.tmpdir(), "mediadesk-fixtures");
    await recordFixture({
      platform,
      raw: text,
      capturedAt: context.capturedAt,
      outputDir,
      enabled: true,
      now: deps.now,
    });
  }
  return parseLiveMetrics(platform, text, contentType, context.capturedAt);
}

export async function runDefaultSync(
  deps: DesktopIpcDependencies,
  platforms: PlatformId[],
  driftMonitor: AdapterDriftMonitor = getDefaultDriftMonitor(),
): Promise<AccountMetricSnapshot[]> {
  const pageSessions =
    deps.sessions && typeof deps.sessions.evaluateInPage === "function" ? deps.sessions : null;
  const snapshots: AccountMetricSnapshot[] = [];
  for (const platform of platforms) {
    const context = await sessionContextOrNull(deps, platform);
    let snapshot: AccountMetricSnapshot;
    try {
      if (context && pageSessions && isPageDriverPlatform(platform)) {
        const pageSnapshot = await fetchPageContextSnapshot(
          {
            evaluateInPage: (target, url, script, options) =>
              pageSessions.evaluateInPage(target, url, script, options),
          },
          platform,
        );
        snapshot = pageSnapshot ?? (await fetchLiveMetrics(deps, platform, context));
      } else if (context && isLiveMetricsPlatform(platform)) {
        snapshot = await fetchLiveMetrics(deps, platform, context);
      } else if (context) {
        snapshot = await getPlatformAdapter(platform).fetchMetrics(context.cookieHeader, {
          userAgent: context.userAgent,
          headers: sessionHeaders(platform, context),
        });
      } else {
        const cookie = deps.vault.getSecret(`platform:${platform}:cookie`);
        if (!cookie) throw new MissingCookieError();
        snapshot = await getPlatformAdapter(platform).fetchMetrics(cookie);
      }
    } catch (error) {
      if (error instanceof AdapterParseError) {
        driftMonitor.recordParseError(platform, error.message);
      }
      throw error;
    }
    await deps.snapshotStore.save(snapshot);
    driftMonitor.recordSnapshot(snapshot);
    snapshots.push(snapshot);
  }
  return snapshots;
}
