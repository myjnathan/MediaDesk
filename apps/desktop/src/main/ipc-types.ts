import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import type { ApiKeyStore } from "../api-server/api-key-store.ts";
import type { LicenseClaims } from "../../../license-server/src/server.ts";
import type { QuotaLedger } from "../billing/quota-ledger.ts";
import type { BriefingEngine, LlmClient } from "../core/briefing-engine.ts";
import type { LlmProbeConfig, LlmProbeResult } from "../core/llm-connection.ts";
import type { LocalCredentialVault } from "../vault/credential-vault.ts";
import type { SnapshotStore } from "../core/snapshot-store.ts";
import type { StorageDriver } from "../../../../packages/core/src/storage/storage-driver.ts";
import type { SearchableStorageDriver } from "../../../../packages/core/src/storage/sqlite-storage-driver.ts";
import type { McpClientManager } from "../../../../packages/core/src/mcp-client/manager.ts";
import type { MediaDeskRuntime } from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import type { DraftPushTransport } from "../../../../packages/core/src/studio/draft-first.ts";
import type { MediaUploader } from "../../../../packages/core/src/studio/media-rewrite.ts";
import type { MediaAsset } from "../adapters/media-upload.ts";
import type { ScheduleStore } from "../../../../packages/core/src/schedule/schedule-store.ts";
import type { ScheduleQueueStore } from "../../../../packages/core/src/schedule/queue-store.ts";
import type { EvergreenStore } from "../../../../packages/core/src/schedule/evergreen-store.ts";
import type { FeedPlanStore } from "../../../../packages/core/src/schedule/feed-plan-store.ts";
import type { ReviewStore } from "../../../../packages/core/src/review/review-store.ts";
import type { IdeaStore } from "../../../../packages/core/src/ideas/index.ts";
import type { MediaLibrary } from "../../../../packages/core/src/media/media-library.ts";
import type { RgbaImage } from "../../../../packages/core/src/studio/brand-kit-png.ts";
import type { WritingGoalsStore } from "../../../../packages/core/src/goals/goals-store.ts";
import type { MarketingCalendarStore } from "../../../../packages/core/src/marketing-calendar/store.ts";
import type { AnalyticsStore } from "../../../../packages/core/src/analytics/analytics-store.ts";
import type { SessionCaptureManager } from "./session-capture.ts";
import type { CompanionService } from "./companion-service.ts";
import type { CardCaptureFn } from "./studio-support.ts";
import type { ScheduleServices } from "./schedule.ts";
import type { IpcChannel, IpcResult } from "../shared/ipc-contract.ts";
import type { AgentProgressEvent } from "../shared/ipc-contract.ts";

export interface DesktopIpcDependencies {
  vault: LocalCredentialVault;
  snapshotStore: SnapshotStore;
  briefingEngine: BriefingEngine;
  ledger: QuotaLedger;
  apiKeyStore: ApiKeyStore;
  getSnapshots?: () => Promise<AccountMetricSnapshot[]>;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
  verifyLicenseToken?: (token: string) => LicenseClaims | null;
  runtime?: MediaDeskRuntime;
  storage?: StorageDriver;
  mcp?: McpClientManager;
  dataDir?: string;
  clipboard?: {
    write(data: { text: string; html?: string }): void;
    writeText?(text: string): void;
  };
  openExternal?: (url: string) => void | Promise<void>;
  chooseDirectory?: () => Promise<string | null>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  revealPath?: (path: string) => void;
  openApi?: { host: "127.0.0.1"; port: number };
  now?: () => Date;
  llmClient?: LlmClient;
  probeLlm?: (
    config: LlmProbeConfig,
    options?: Parameters<typeof import("../core/llm-connection.ts").probeLlmConnection>[1],
  ) => Promise<LlmProbeResult>;
  draftTransport?: DraftPushTransport;
  mediaUploader?: MediaUploader;
  captureCardHtml?: CardCaptureFn;
  rendererDir?: string;
  sessions?: SessionCaptureManager;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  readMediaAsset?: (src: string) => Promise<MediaAsset | null>;
  sampleImageRgba?: (bytes: Uint8Array) => Promise<RgbaImage>;
  scheduleStore?: ScheduleStore;
  scheduleQueue?: ScheduleQueueStore;
  evergreenStore?: EvergreenStore;
  feedPlanStore?: FeedPlanStore;
  reviewStore?: ReviewStore;
  ideasStore?: IdeaStore;
  mediaLibrary?: MediaLibrary;
  writingGoals?: WritingGoalsStore;
  calendarStore?: MarketingCalendarStore;
  analyticsStore?: AnalyticsStore;
  companion?: CompanionService;
  emitAgentProgress?: (event: AgentProgressEvent) => void;
}

export interface DesktopServices extends DesktopIpcDependencies {
  storage: SearchableStorageDriver;
  mcp: McpClientManager;
  runtime: MediaDeskRuntime;
  schedule?: ScheduleServices;
}

export type IpcHandler = (payload: unknown) => Promise<IpcResult<unknown>>;

export type IpcHandlers = {
  [C in IpcChannel]: IpcHandler;
};
