import { VersionHistoryStore } from "../../../../packages/core/src/history/index.ts";
import { BrandKitStore } from "../../../../packages/core/src/studio/brand-kit-store.ts";
import { HashtagStore } from "../../../../packages/core/src/studio/hashtag-store.ts";
import { ProofreadIgnoreStore } from "../../../../packages/core/src/studio/proofread-store.ts";
import { UtmPresetStore } from "../../../../packages/core/src/studio/utm-store.ts";
import { createBrandKitHandlers } from "./studio-handlers-brand-kit.ts";
import { createBulkHandlers } from "./studio-handlers-bulk.ts";
import { createChartCardHandlers } from "./studio-handlers-chart-card.ts";
import { createCodeCardHandlers } from "./studio-handlers-code-card.ts";
import { createCollageHandlers } from "./studio-handlers-collage.ts";
import { createCoverHandlers } from "./studio-handlers-cover.ts";
import { createEditHandlers } from "./studio-handlers-edit.ts";
import { createHistoryHandlers } from "./studio-handlers-history.ts";
import { createExportHandlers } from "./studio-handlers-export.ts";
import { createFollowCardHandlers } from "./studio-handlers-follow-card.ts";
import { createHashtagHandlers } from "./studio-handlers-hashtag.ts";
import { createInteractiveHandlers } from "./studio-handlers-interactive.ts";
import { createMockupHandlers } from "./studio-handlers-mockup.ts";
import { createNewsletterHandlers } from "./studio-handlers-newsletter.ts";
import { createOutlineHandlers } from "./studio-handlers-outline.ts";
import { createProofreadHandlers } from "./studio-handlers-proofread.ts";
import { createPushHandlers } from "./studio-handlers-push.ts";
import { createQuoteCardHandlers } from "./studio-handlers-quote-card.ts";
import { createTitleScoreHandlers } from "./studio-handlers-title.ts";
import { createTypographyHandlers } from "./studio-handlers-typography.ts";
import { createThreadHandlers } from "./studio-handlers-thread.ts";
import { createUtmHandlers } from "./studio-handlers-utm.ts";
import { createVariantHandlers } from "./studio-handlers-variants.ts";
import { readLocalMediaAsset } from "./studio-media.ts";
import {
  defaultRendererDir,
  type StudioHandler,
  type StudioInputContext,
  type StudioIpcDependencies,
} from "./studio-support.ts";

export {
  LLM_API_KEY_ID,
  LLM_CONFIG_ID,
  type ClipboardWriter,
  type StudioFileDependencies,
  type SecretReader,
  type LlmSettings,
  type CardCaptureFn,
  type ScheduleLinkage,
  type StudioIpcDependencies,
} from "./studio-support.ts";
export { registerGuardrailSubagent } from "./studio-guardrail.ts";

export function createStudioIpcHandlers(deps: StudioIpcDependencies): Record<string, StudioHandler> {
  const context: StudioInputContext = {
    runtime: deps.runtime,
    vault: deps.vault,
    llmClient: deps.llmClient,
    storage: deps.storage,
    dataDir: deps.dataDir,
    captureCardHtml: deps.captureCardHtml,
    clipboard: deps.clipboard,
    chooseDirectory: deps.chooseDirectory,
    writeFile: deps.writeFile,
    revealPath: deps.revealPath,
    rendererDir: deps.rendererDir ?? defaultRendererDir(),
    sessions: deps.sessions,
    readMediaAsset: deps.readMediaAsset ?? readLocalMediaAsset,
    mediaUploader: deps.mediaUploader,
    mediaLibrary: deps.mediaLibrary,
    scheduleStore: deps.scheduleStore,
    sleep: deps.sleep,
    random: deps.random,
    now: deps.now,
    automation: deps.automation,
    sampleImageRgba: deps.sampleImageRgba,
  };
  if (deps.storage) {
    context.history = new VersionHistoryStore({ storage: deps.storage, now: deps.now });
    context.utmStore = new UtmPresetStore({ storage: deps.storage, now: deps.now });
    context.brandKitStore = new BrandKitStore({ storage: deps.storage, now: deps.now });
    context.hashtagStore = new HashtagStore({ storage: deps.storage, now: deps.now });
    context.proofreadStore = new ProofreadIgnoreStore({ storage: deps.storage });
  }

  return {
    ...createEditHandlers(context),
    ...createHistoryHandlers(context),
    ...createPushHandlers(context),
    ...createExportHandlers(context),
    ...createVariantHandlers(context),
    ...createQuoteCardHandlers(context),
    ...createFollowCardHandlers(context),
    ...createCodeCardHandlers(context),
    ...createChartCardHandlers(context),
    ...createCoverHandlers(context),
    ...createCollageHandlers(context),
    ...createMockupHandlers(context),
    ...createNewsletterHandlers(context),
    ...createTitleScoreHandlers(),
    ...createTypographyHandlers(context),
    ...createThreadHandlers(context),
    ...createOutlineHandlers(context),
    ...createInteractiveHandlers(context),
    ...createBulkHandlers(context),
    ...createUtmHandlers(context),
    ...createBrandKitHandlers(context),
    ...createHashtagHandlers(context),
    ...createProofreadHandlers(context),
  };
}
