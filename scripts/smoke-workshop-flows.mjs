// Workshop-tab E2E flows: layout preset gallery, the on-device style check and
// the Today-pane daily review. Keeping them in one entry point avoids growing
// the main orchestrator past its file-size budget.
import { runChannelVariantsFlow } from "./smoke-channel-variants-flow.mjs";
import { runCodeCardFlow } from "./smoke-code-card-flow.mjs";
import { runCollageFlow } from "./smoke-collage-flow.mjs";
import { runMockupFlow } from "./smoke-mockup-flow.mjs";
import { runCoverFlow } from "./smoke-cover-flow.mjs";
import { runLayoutPresetsFlow } from "./smoke-layout-presets-flow.mjs";
import { runWechatFootnotesFlow } from "./smoke-wechat-footnotes-flow.mjs";
import { runLinksFlow } from "./smoke-links-flow.mjs";
import { runMediaLibraryFlow } from "./smoke-media-library-flow.mjs";
import { runNewsletterFlow } from "./smoke-newsletter-flow.mjs";
import { runQuoteCardFlow } from "./smoke-quote-card-flow.mjs";
import { runReviewFlow } from "./smoke-review-flow.mjs";
import { runGoalsFlow } from "./smoke-goals-flow.mjs";
import { runHistoryFlow } from "./smoke-history-flow.mjs";
import { runStyleCheckFlow } from "./smoke-style-check-flow.mjs";
import { runTitleScoreFlow } from "./smoke-title-score-flow.mjs";
import { runThreadComposerFlow } from "./smoke-thread-composer-flow.mjs";
import { runBulkCreateFlow } from "./smoke-bulk-create-flow.mjs";
import { runOutlineFlow } from "./smoke-outline-flow.mjs";
import { runInteractiveFlow } from "./smoke-interactive-flow.mjs";
import { runTemplatesFlow } from "./smoke-templates-flow.mjs";
import { runPiAgentFlow } from "./smoke-pi-agent-flow.mjs";
import { runMuseSceneFlow } from "./smoke-muse-scene-flow.mjs";
import { runMuseBridgeFlow } from "./smoke-muse-bridge-flow.mjs";
import { runMuseStageFlow } from "./smoke-muse-stage-flow.mjs";
import { runMuseStudioFlow } from "./smoke-muse-studio-flow.mjs";

export async function runWorkshopFlows({ page, app, problems, exportDir, stub }) {
  await runLayoutPresetsFlow({ page, app, problems });
  await runWechatFootnotesFlow({ page, app, problems });
  await runStyleCheckFlow({ page, app, problems });
  await runTitleScoreFlow({ page, app, problems });
  await runReviewFlow({ page, app, problems });
  await runChannelVariantsFlow({ page, app, problems });
  const media = await runMediaLibraryFlow({ page, app, problems });
  const quote = await runQuoteCardFlow({ page, app, problems });
  const code = await runCodeCardFlow({ page, app, problems });
  const thread = await runThreadComposerFlow({ page, app, problems });
  const outline = await runOutlineFlow({ page, app, problems });
  const cover = await runCoverFlow({ page, app, problems });
  const collage = await runCollageFlow({ page, app, problems });
  const mockup = await runMockupFlow({ page, app, problems });
  const bulk = await runBulkCreateFlow({ page, app, problems, exportDir });
  const newsletter = await runNewsletterFlow({ page, app, problems, exportDir });
  const links = await runLinksFlow({ page, app, problems });
  const goals = await runGoalsFlow({ page, app, problems });
  const history = await runHistoryFlow({ page, app, problems });
  const interactive = await runInteractiveFlow({ page, app, problems });
  await runTemplatesFlow({ page, app, problems });
  await runPiAgentFlow({ page, stub, goodKey: "sk-e2e-live", problems });
  const muse = await runMuseSceneFlow({ page, problems });
  const museBridge = await runMuseBridgeFlow({ page, problems });
  const museStage = await runMuseStageFlow({ page, problems });
  const museStudio = await runMuseStudioFlow({ page, problems });
  return { ...media, ...quote, ...code, ...thread, ...outline, ...cover, ...collage, ...mockup, ...bulk, ...newsletter, ...links, ...goals, ...history, ...interactive, ...muse, ...museBridge, ...museStage, ...museStudio };
}
