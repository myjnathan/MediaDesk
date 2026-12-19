import type { MediaDeskRuntime } from "../facade/media-desk-runtime.ts";
import type { WritingGoalsStore } from "../goals/goals-store.ts";
import type { IdeaStore } from "../ideas/idea-store.ts";
import type {
  LlmProviderPreset,
  LlmProviderSaveInput,
  LlmProvidersListResponse,
  LlmProviderView,
} from "../llm/index.ts";
import type { McpClientManager } from "../mcp-client/manager.ts";
import type { ScheduleQueueStore } from "../schedule/queue-store.ts";
import type { ScheduleStore } from "../schedule/schedule-store.ts";
import type { StorageDriver } from "../storage/storage-driver.ts";
import type { TailRemoteStatus } from "../tailremote/index.ts";

export interface CliLlmHost {
  listProviders(): Promise<LlmProvidersListResponse> | LlmProvidersListResponse;
  listPresets(): readonly LlmProviderPreset[];
  saveProvider(
    input: LlmProviderSaveInput,
  ): Promise<{ provider: LlmProviderView; state: LlmProvidersListResponse }>;
  activateProvider(id: string): Promise<LlmProvidersListResponse | null>;
  deleteProvider(id: string): Promise<LlmProvidersListResponse | null>;
}

export interface CliRemoteHost {
  getStatus(): Promise<TailRemoteStatus>;
  setDirect(enabled: boolean): Promise<{ ok: boolean; enabled: boolean }>;
  setDisplay(width: number, height: number, hidpi?: boolean): Promise<{ ok: boolean }>;
}

export interface CliHost {
  runtime: MediaDeskRuntime;
  storage: StorageDriver;
  styleKey?: string;
  profileKey?: string;
  ideasStore?: IdeaStore;
  scheduleStore?: ScheduleStore;
  scheduleQueue?: ScheduleQueueStore;
  writingGoals?: WritingGoalsStore;
  mcp?: McpClientManager;
  llm?: CliLlmHost;
  remote?: CliRemoteHost;
  dataDir?: string;
  now?: () => Date;
}

export interface CliErrorDetail {
  code: string;
  message: string;
}

export interface CliResult<T = unknown> {
  ok: boolean;
  command: string;
  data?: T;
  message?: string;
  mutated?: boolean;
  error?: CliErrorDetail;
}

export interface ParsedCliArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

export function cliOk<T>(
  command: string,
  data: T,
  options: { message?: string; mutated?: boolean } = {},
): CliResult<T> {
  return {
    ok: true,
    command,
    data,
    ...(options.message !== undefined ? { message: options.message } : {}),
    ...(options.mutated ? { mutated: true } : {}),
  };
}

export function cliErr(command: string, code: string, message: string): CliResult {
  return {
    ok: false,
    command,
    error: { code, message },
  };
}
