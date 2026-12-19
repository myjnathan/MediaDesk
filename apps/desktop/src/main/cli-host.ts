// Adapts DesktopIpcDependencies into a CliHost so both the embedded Pi Agent
// harness and the standalone `mediadesk` CLI share one unified execution path.

import { LLM_PROVIDER_PRESETS } from "../../../../packages/core/src/llm/index.ts";
import {
  fetchLocalTailRemoteStatus,
  manageTailRemoteDisplayApi,
  normalizeTailRemoteStatus,
  resolveTailRemoteBinary,
  updateTailRemoteDirectApi,
} from "../../../../packages/core/src/tailremote/index.ts";
import type { CliHost } from "../../../../packages/core/src/cli/index.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import {
  activateLlmProvider,
  deleteLlmProvider,
  listLlmProviders,
  saveLlmProvider,
} from "./llm-provider-store.ts";
import { STUDIO_STYLE_KEY } from "./studio-support.ts";

export function createDesktopCliHost(deps: DesktopIpcDependencies): CliHost | null {
  if (!deps.runtime || !deps.storage) return null;

  return {
    runtime: deps.runtime,
    storage: deps.storage,
    styleKey: STUDIO_STYLE_KEY,
    ...(deps.ideasStore ? { ideasStore: deps.ideasStore } : {}),
    ...(deps.scheduleStore ? { scheduleStore: deps.scheduleStore } : {}),
    ...(deps.scheduleQueue ? { scheduleQueue: deps.scheduleQueue } : {}),
    ...(deps.writingGoals ? { writingGoals: deps.writingGoals } : {}),
    ...(deps.mcp ? { mcp: deps.mcp } : {}),
    ...(deps.dataDir ? { dataDir: deps.dataDir } : {}),
    ...(deps.now ? { now: deps.now } : {}),
    llm: {
      listProviders: () => listLlmProviders(deps.vault),
      listPresets: () => LLM_PROVIDER_PRESETS,
      saveProvider: (input) => saveLlmProvider(deps.vault, input),
      activateProvider: (id) => activateLlmProvider(deps.vault, id),
      deleteProvider: (id) => deleteLlmProvider(deps.vault, id),
    },
    remote: {
      getStatus: async () => {
        const binaryPath = await resolveTailRemoteBinary();
        const raw = await fetchLocalTailRemoteStatus();
        return normalizeTailRemoteStatus(raw, {
          installed: Boolean(binaryPath) || raw !== null,
          binaryPath,
        });
      },
      setDirect: async (enabled) => {
        await updateTailRemoteDirectApi({ enabled });
        return { ok: true, enabled };
      },
      setDisplay: async (width, height, hidpi) => {
        await manageTailRemoteDisplayApi({
          action: "add",
          width,
          height,
          ...(hidpi !== undefined ? { hiDPI: hidpi } : {}),
        });
        return { ok: true };
      },
    },
  };
}
