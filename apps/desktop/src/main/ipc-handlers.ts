import { creatorHandlers } from "./creator-tools.ts";
import { createOpenAiCompatibleClient } from "../core/briefing-engine.ts";
import { IPC_CHANNELS } from "../shared/ipc-contract.ts";
import { createStudioIpcHandlers } from "./studio.ts";
import { createAutomationHandlers } from "./handlers-automation.ts";
import { createAutomationRuntime } from "./automation-wiring.ts";
import { createBillingHandlers } from "./handlers-billing.ts";
import { createAnalyticsHandlers } from "./handlers-analytics.ts";
import { createArticleImportHandlers } from "./handlers-article-import.ts";
import { createCompanionHandlers } from "./handlers-companion.ts";
import { createContentMixHandlers } from "./handlers-content-mix.ts";
import { createGoalsHandlers } from "./handlers-goals.ts";
import { createIdeasHandlers } from "./handlers-ideas.ts";
import { createIdeasRuntime } from "./ideas-wiring.ts";
import { createLibraryHandlers } from "./handlers-library.ts";
import { createLlmHandlers } from "./handlers-llm.ts";
import { createMcpHandlers } from "./handlers-mcp.ts";
import { createMediaHandlers } from "./handlers-media.ts";
import { createMuseHandlers } from "./ipc-muse.ts";
import { createTailRemoteHandlers } from "./handlers-tailremote.ts";
import { createViralTopicsHandlers } from "./ipc-viral-topics.ts";
import { createLinksIpcHandlers } from "./studio-handlers-links.ts";
import { createPlatformHandlers } from "./handlers-platforms.ts";
import { createReviewHandlers } from "./handlers-review.ts";
import { createScheduleHandlers } from "./handlers-schedule.ts";
import { createScheduleBulkHandlers } from "./handlers-schedule-bulk.ts";
import { createTemplatesHandlers } from "./handlers-templates.ts";
import { createCalendarHandlers } from "./handlers-calendar.ts";
import { createCliHandlers } from "./handlers-cli.ts";
import { createWorkspaceHandlers } from "./handlers-workspace.ts";
import { createAgentHandlers } from "./handlers-agent.ts";
import { fail } from "./ipc-result.ts";
import { IpcHandlerRegistry } from "./ipc-registry.ts";
import type {
  DesktopIpcDependencies,
  IpcHandler,
  IpcHandlers,
} from "./ipc-types.ts";

function registerFallbackDomain(
  registry: IpcHandlerRegistry,
  domain: string,
  prefix: string,
  handlers: Partial<IpcHandlers> | Record<string, IpcHandler> | null,
  excludePrefix?: string,
): void {
  const table: Partial<IpcHandlers> = {};
  for (const channel of IPC_CHANNELS) {
    if (!channel.startsWith(prefix)) continue;
    if (excludePrefix && channel.startsWith(excludePrefix)) continue;
    table[channel] = handlers?.[channel] ?? (async () => fail("INTERNAL_ERROR"));
  }
  registry.registerDomain({ domain, handlers: table });
}

export function createIpcHandlers(deps: DesktopIpcDependencies): IpcHandlers {
  const automationRuntime = deps.runtime ? createAutomationRuntime(deps) : null;
  const ideasStore = deps.ideasStore ?? createIdeasRuntime(deps) ?? undefined;
  const studioHandlers = deps.runtime
    ? createStudioIpcHandlers({
        runtime: deps.runtime,
        vault: deps.vault,
        llmClient: deps.llmClient ?? createOpenAiCompatibleClient(),
        storage: deps.storage,
        dataDir: deps.dataDir,
        captureCardHtml: deps.captureCardHtml,
        clipboard: deps.clipboard,
        chooseDirectory: deps.chooseDirectory,
        writeFile: deps.writeFile,
        revealPath: deps.revealPath,
        rendererDir: deps.rendererDir,
        sessions: deps.sessions,
        readMediaAsset: deps.readMediaAsset,
        sampleImageRgba: deps.sampleImageRgba,
        mediaUploader: deps.mediaUploader,
        mediaLibrary: deps.mediaLibrary,
        scheduleStore: deps.scheduleStore,
        sleep: deps.sleep,
        random: deps.random,
        now: deps.now,
        automation: automationRuntime?.engine,
      })
    : null;
  const automationHandlers =
    automationRuntime && deps.runtime
      ? createAutomationHandlers({
          engine: automationRuntime.engine,
          store: automationRuntime.store,
          runtime: deps.runtime,
        })
      : null;
  const linkHandlers = deps.runtime ? createLinksIpcHandlers(deps.runtime) : null;
  const withIdeas = ideasStore ? { ...deps, ideasStore } : deps;

  const registry = new IpcHandlerRegistry()
    .registerDomain({ domain: "platforms", handlers: createPlatformHandlers(deps) })
    .registerDomain({ domain: "schedule", handlers: createScheduleHandlers(deps) })
    .registerDomain({ domain: "schedule-bulk", handlers: createScheduleBulkHandlers(deps) })
    .registerDomain({ domain: "llm", handlers: createLlmHandlers(deps) })
    .registerDomain({ domain: "billing", handlers: createBillingHandlers(deps) })
    .registerDomain({ domain: "workspace", handlers: createWorkspaceHandlers(deps) })
    .registerDomain({ domain: "article-import", handlers: createArticleImportHandlers(deps) })
    .registerDomain({ domain: "creator", handlers: creatorHandlers(deps) })
    .registerDomain({ domain: "mcp", handlers: createMcpHandlers(deps) })
    .registerDomain({ domain: "review", handlers: createReviewHandlers(deps) })
    .registerDomain({ domain: "ideas", handlers: createIdeasHandlers(withIdeas) })
    .registerDomain({ domain: "media", handlers: createMediaHandlers(deps) })
    .registerDomain({ domain: "goals", handlers: createGoalsHandlers(deps) })
    .registerDomain({ domain: "analytics", handlers: createAnalyticsHandlers(deps) })
    .registerDomain({ domain: "templates", handlers: createTemplatesHandlers(deps) })
    .registerDomain({ domain: "calendar", handlers: createCalendarHandlers(deps) })
    .registerDomain({ domain: "companion", handlers: createCompanionHandlers(deps) })
    .registerDomain({ domain: "content-mix", handlers: createContentMixHandlers(deps) })
    .registerDomain({ domain: "library", handlers: createLibraryHandlers(deps) })
    .registerDomain({ domain: "agent", handlers: createAgentHandlers(withIdeas) })
    .registerDomain({ domain: "cli", handlers: createCliHandlers(withIdeas) })
    .registerDomain({ domain: "muse", handlers: createMuseHandlers(deps) })
    .registerDomain({ domain: "tailremote", handlers: createTailRemoteHandlers(deps) })
    .registerDomain({ domain: "viral-topics", handlers: createViralTopicsHandlers(deps) });

  registerFallbackDomain(registry, "studio", "studio:", studioHandlers, "studio:article-import-");
  registerFallbackDomain(registry, "links", "links:", linkHandlers);
  registerFallbackDomain(registry, "automation", "automation:", automationHandlers);

  return registry.build();
}
