import { createOpenAiCompatibleClient } from "../core/briefing-engine.ts";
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
import type {
  DesktopIpcDependencies,
  IpcHandler,
  IpcHandlers,
} from "./ipc-types.ts";

export function createIpcHandlers(deps: DesktopIpcDependencies): IpcHandlers {
  const automationRuntime = deps.runtime ? createAutomationRuntime(deps) : null;
  const ideasStore = deps.ideasStore ?? createIdeasRuntime(deps) ?? undefined;
  const studioHandlers = deps.runtime
    ? createStudioIpcHandlers({
        runtime: deps.runtime,
        vault: deps.vault,
        llmClient: deps.llmClient ?? createOpenAiCompatibleClient(),
        storage: deps.storage,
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
  const unavailable: IpcHandler = async () => fail("INTERNAL_ERROR");
  const linkHandlers = deps.runtime ? createLinksIpcHandlers(deps.runtime) : null;

  const table: Partial<IpcHandlers> = {
    ...createPlatformHandlers(deps),
    ...createScheduleHandlers(deps),
    ...createScheduleBulkHandlers(deps),
    ...createLlmHandlers(deps),
    ...createBillingHandlers(deps),
    ...createWorkspaceHandlers(deps),
    ...createArticleImportHandlers(deps),
    ...createMcpHandlers(deps),
    ...createReviewHandlers(deps),
    ...createIdeasHandlers(ideasStore ? { ...deps, ideasStore } : deps),
    ...createMediaHandlers(deps),
    ...createGoalsHandlers(deps),
    ...createAnalyticsHandlers(deps),
    ...createTemplatesHandlers(deps),
    ...createCalendarHandlers(deps),
    ...createCompanionHandlers(deps),
    ...createContentMixHandlers(deps),
    ...createLibraryHandlers(deps),
    ...createAgentHandlers(ideasStore ? { ...deps, ideasStore } : deps),
    ...createCliHandlers(ideasStore ? { ...deps, ideasStore } : deps),
    ...createMuseHandlers(deps),
    ...createTailRemoteHandlers(deps),
    ...createViralTopicsHandlers(deps),

    "studio:edit": studioHandlers?.["studio:edit"] ?? unavailable,
    "studio:apply-diff": studioHandlers?.["studio:apply-diff"] ?? unavailable,
    "studio:render-card": studioHandlers?.["studio:render-card"] ?? unavailable,
    "studio:wechat-theme": studioHandlers?.["studio:wechat-theme"] ?? unavailable,
    "studio:guardrail": studioHandlers?.["studio:guardrail"] ?? unavailable,
    "studio:style-check": studioHandlers?.["studio:style-check"] ?? unavailable,
    "studio:typography-check": studioHandlers?.["studio:typography-check"] ?? unavailable,
    "studio:typography-apply": studioHandlers?.["studio:typography-apply"] ?? unavailable,
    "studio:title-score": studioHandlers?.["studio:title-score"] ?? unavailable,
    "studio:push-drafts": studioHandlers?.["studio:push-drafts"] ?? unavailable,
    "studio:push-drafts-batch": studioHandlers?.["studio:push-drafts-batch"] ?? unavailable,
    "studio:copy-wechat": studioHandlers?.["studio:copy-wechat"] ?? unavailable,
    "studio:export-cards": studioHandlers?.["studio:export-cards"] ?? unavailable,
    "studio:reveal-export": studioHandlers?.["studio:reveal-export"] ?? unavailable,
    "studio:get-variant": studioHandlers?.["studio:get-variant"] ?? unavailable,
    "studio:save-variant": studioHandlers?.["studio:save-variant"] ?? unavailable,
    "studio:remove-variant": studioHandlers?.["studio:remove-variant"] ?? unavailable,
    "studio:quote-card-render": studioHandlers?.["studio:quote-card-render"] ?? unavailable,
    "studio:quote-card-save": studioHandlers?.["studio:quote-card-save"] ?? unavailable,
    "studio:follow-card-render": studioHandlers?.["studio:follow-card-render"] ?? unavailable,
    "studio:follow-card-save": studioHandlers?.["studio:follow-card-save"] ?? unavailable,
    "studio:code-card-render": studioHandlers?.["studio:code-card-render"] ?? unavailable,
    "studio:code-card-save": studioHandlers?.["studio:code-card-save"] ?? unavailable,
    "studio:chart-card-render": studioHandlers?.["studio:chart-card-render"] ?? unavailable,
    "studio:chart-card-save": studioHandlers?.["studio:chart-card-save"] ?? unavailable,
    "studio:newsletter-preview": studioHandlers?.["studio:newsletter-preview"] ?? unavailable,
    "studio:newsletter-export": studioHandlers?.["studio:newsletter-export"] ?? unavailable,
    "studio:cover-render": studioHandlers?.["studio:cover-render"] ?? unavailable,
    "studio:cover-save": studioHandlers?.["studio:cover-save"] ?? unavailable,
    "studio:collage-render": studioHandlers?.["studio:collage-render"] ?? unavailable,
    "studio:collage-save": studioHandlers?.["studio:collage-save"] ?? unavailable,
    "studio:mockup-render": studioHandlers?.["studio:mockup-render"] ?? unavailable,
    "studio:mockup-save": studioHandlers?.["studio:mockup-save"] ?? unavailable,
    "studio:history-list": studioHandlers?.["studio:history-list"] ?? unavailable,
    "studio:history-preview": studioHandlers?.["studio:history-preview"] ?? unavailable,
    "studio:history-snapshot": studioHandlers?.["studio:history-snapshot"] ?? unavailable,
    "studio:history-restore": studioHandlers?.["studio:history-restore"] ?? unavailable,
    "studio:thread-plan": studioHandlers?.["studio:thread-plan"] ?? unavailable,
    "studio:outline": studioHandlers?.["studio:outline"] ?? unavailable,
    "studio:wechat-interactive": studioHandlers?.["studio:wechat-interactive"] ?? unavailable,
    "studio:bulk-preview": studioHandlers?.["studio:bulk-preview"] ?? unavailable,
    "studio:bulk-export": studioHandlers?.["studio:bulk-export"] ?? unavailable,
    "studio:utm-config-get": studioHandlers?.["studio:utm-config-get"] ?? unavailable,
    "studio:utm-config-save": studioHandlers?.["studio:utm-config-save"] ?? unavailable,
    "studio:utm-preview": studioHandlers?.["studio:utm-preview"] ?? unavailable,
    "studio:brand-kit-list": studioHandlers?.["studio:brand-kit-list"] ?? unavailable,
    "studio:brand-kit-save": studioHandlers?.["studio:brand-kit-save"] ?? unavailable,
    "studio:brand-kit-delete": studioHandlers?.["studio:brand-kit-delete"] ?? unavailable,
    "studio:brand-kit-extract-palette":
      studioHandlers?.["studio:brand-kit-extract-palette"] ?? unavailable,
    "studio:brand-kit-preview": studioHandlers?.["studio:brand-kit-preview"] ?? unavailable,
    "studio:hashtag-list": studioHandlers?.["studio:hashtag-list"] ?? unavailable,
    "studio:hashtag-save": studioHandlers?.["studio:hashtag-save"] ?? unavailable,
    "studio:hashtag-delete": studioHandlers?.["studio:hashtag-delete"] ?? unavailable,
    "studio:hashtag-audit": studioHandlers?.["studio:hashtag-audit"] ?? unavailable,
    "studio:hashtag-insert": studioHandlers?.["studio:hashtag-insert"] ?? unavailable,
    "studio:proofread-scan": studioHandlers?.["studio:proofread-scan"] ?? unavailable,
    "studio:proofread-apply": studioHandlers?.["studio:proofread-apply"] ?? unavailable,
    "studio:proofread-ignore": studioHandlers?.["studio:proofread-ignore"] ?? unavailable,

    "links:backlinks": linkHandlers?.["links:backlinks"] ?? unavailable,
    "links:unlinked": linkHandlers?.["links:unlinked"] ?? unavailable,
    "links:convert": linkHandlers?.["links:convert"] ?? unavailable,

    "automation:list-rules": automationHandlers?.["automation:list-rules"] ?? unavailable,
    "automation:save-rule": automationHandlers?.["automation:save-rule"] ?? unavailable,
    "automation:toggle-rule": automationHandlers?.["automation:toggle-rule"] ?? unavailable,
    "automation:delete-rule": automationHandlers?.["automation:delete-rule"] ?? unavailable,
    "automation:preview": automationHandlers?.["automation:preview"] ?? unavailable,
    "automation:run-log": automationHandlers?.["automation:run-log"] ?? unavailable,
  };

  return new Proxy(table as Record<string, IpcHandler>, {
    get(target, property, receiver) {
      if (typeof property === "symbol") return Reflect.get(target, property, receiver);
      if (property === "then" || property === "toJSON" || property === "inspect") return undefined;
      if (property in target) return Reflect.get(target, property, receiver);
      return async () => fail("UNKNOWN_CHANNEL");
    },
  }) as IpcHandlers;
}
