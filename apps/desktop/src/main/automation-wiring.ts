// Builds the automation engine once per IPC handler set. Executors are wired
// to the same renderer tokens, card capture, 素材库 and queue store the studio
// panels use, so an automated card is byte-identical to a manual save.
import {
  AutomationEngine,
  AutomationStore,
  createLocalActionExecutors,
} from "../../../../packages/core/src/automation/index.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { defaultRendererDir, loadThemeTokens } from "./studio-support.ts";

export interface AutomationRuntime {
  engine: AutomationEngine;
  store: AutomationStore;
}

export function createAutomationRuntime(
  deps: DesktopIpcDependencies,
): AutomationRuntime | null {
  if (!deps.runtime || !deps.storage) return null;
  const rendererDir = deps.rendererDir ?? defaultRendererDir();
  const store = new AutomationStore({ storage: deps.storage, now: deps.now });
  const engine = new AutomationEngine({
    store,
    now: deps.now,
    executors: createLocalActionExecutors({
      loadTokens: (theme) => loadThemeTokens(rendererDir, theme),
      captureCardHtml: deps.captureCardHtml,
      mediaLibrary: deps.mediaLibrary,
      scheduleQueue: deps.scheduleQueue,
    }),
  });
  return { engine, store };
}
