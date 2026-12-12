// Workshop-tab E2E flows: layout preset gallery, the on-device style check and
// the Today-pane daily review. Keeping them in one entry point avoids growing
// the main orchestrator past its file-size budget.
import { runChannelVariantsFlow } from "./smoke-channel-variants-flow.mjs";
import { runUtmFlow } from "./smoke-utm-flow.mjs";
import { runCodeCardFlow } from "./smoke-code-card-flow.mjs";
import { runChartCardFlow } from "./smoke-chart-card-flow.mjs";
import { runCollageFlow } from "./smoke-collage-flow.mjs";
import { runMockupFlow } from "./smoke-mockup-flow.mjs";
import { runCoverFlow } from "./smoke-cover-flow.mjs";
import { runLayoutPresetsFlow } from "./smoke-layout-presets-flow.mjs";
import { runWechatFootnotesFlow } from "./smoke-wechat-footnotes-flow.mjs";
import { runLinksFlow } from "./smoke-links-flow.mjs";
import { runMediaLibraryFlow } from "./smoke-media-library-flow.mjs";
import { runNewsletterFlow } from "./smoke-newsletter-flow.mjs";
import { runQuoteCardFlow } from "./smoke-quote-card-flow.mjs";
import { runFollowCardFlow } from "./smoke-follow-card-flow.mjs";
import { runReviewFlow } from "./smoke-review-flow.mjs";
import { runGoalsFlow } from "./smoke-goals-flow.mjs";
import { runHistoryFlow } from "./smoke-history-flow.mjs";
import { runStyleCheckFlow } from "./smoke-style-check-flow.mjs";
import { runTypographyFlow } from "./smoke-typography-flow.mjs";
import { runTitleScoreFlow } from "./smoke-title-score-flow.mjs";
import { runThreadComposerFlow } from "./smoke-thread-composer-flow.mjs";
import { runBulkCreateFlow } from "./smoke-bulk-create-flow.mjs";
import { runOutlineFlow } from "./smoke-outline-flow.mjs";
import { runIllustrationFlow } from "./smoke-illustration-flow.mjs";
import { runInteractiveFlow } from "./smoke-interactive-flow.mjs";
import { runTemplatesFlow } from "./smoke-templates-flow.mjs";
import { runPiAgentFlow } from "./smoke-pi-agent-flow.mjs";
import { runMuse3dFlow } from "./smoke-muse-3d-flow.mjs";
import { runMarketingCalendarFlow } from "./smoke-marketing-calendar-flow.mjs";
import { runIdeaInboxFlow } from "./smoke-idea-inbox-flow.mjs";
import { runAutomationFlow } from "./smoke-automation-flow.mjs";
import { runArticleImportFlow } from "./smoke-article-import-flow.mjs";
import { runFocusModeFlow } from "./smoke-focus-mode-flow.mjs";
import { runBrandKitFlow } from "./smoke-brand-kit-flow.mjs";
import { runHashtagFlow } from "./smoke-hashtag-flow.mjs";
import { runProofreadFlow } from "./smoke-proofread-flow.mjs";
import { runViralTopicsFlow } from "./smoke-viral-topics-flow.mjs";

export async function runWorkshopFlows({ page, app, problems, exportDir, stub }) {
  const steps = [
    ["layoutPresets", () => runLayoutPresetsFlow({ page, app, problems })],
    ["wechatFootnotes", () => runWechatFootnotesFlow({ page, app, problems })],
    ["styleCheck", () => runStyleCheckFlow({ page, app, problems })],
    ["typography", () => runTypographyFlow({ page, app, problems })],
    ["titleScore", () => runTitleScoreFlow({ page, app, problems })],
    ["focusMode", () => runFocusModeFlow({ page, app, problems })],
    ["review", () => runReviewFlow({ page, app, problems })],
    ["channelVariants", () => runChannelVariantsFlow({ page, app, problems })],
    ["utm", () => runUtmFlow({ page, app, problems })],
    ["media", () => runMediaLibraryFlow({ page, app, problems })],
    ["articleImport", () => runArticleImportFlow({ page, app, problems })],
    ["quote", () => runQuoteCardFlow({ page, app, problems })],
    ["followCard", () => runFollowCardFlow({ page, app, problems })],
    ["code", () => runCodeCardFlow({ page, app, problems })],
    ["chart", () => runChartCardFlow({ page, app, problems })],
    ["brandKit", () => runBrandKitFlow({ page, app, problems })],
    ["hashtag", () => runHashtagFlow({ page, app, problems })],
    ["proofread", () => runProofreadFlow({ page, app, problems })],
    ["thread", () => runThreadComposerFlow({ page, app, problems })],
    ["outline", () => runOutlineFlow({ page, app, problems })],
    ["illustration", () => runIllustrationFlow({ page, app, problems })],
    ["cover", () => runCoverFlow({ page, app, problems })],
    ["collage", () => runCollageFlow({ page, app, problems })],
    ["mockup", () => runMockupFlow({ page, app, problems })],
    ["bulk", () => runBulkCreateFlow({ page, app, problems, exportDir })],
    ["newsletter", () => runNewsletterFlow({ page, app, problems, exportDir })],
    ["links", () => runLinksFlow({ page, app, problems })],
    ["goals", () => runGoalsFlow({ page, app, problems })],
    ["history", () => runHistoryFlow({ page, app, problems })],
    ["interactive", () => runInteractiveFlow({ page, app, problems })],
    ["templates", () => runTemplatesFlow({ page, app, problems })],
    ["marketingCalendar", () => runMarketingCalendarFlow({ page, app, problems })],
    ["ideaInbox", () => runIdeaInboxFlow({ page, app, problems })],
    ["piAgent", () => runPiAgentFlow({ page, stub, goodKey: "sk-e2e-live", problems })],
    ["muse3d", () => runMuse3dFlow({ page, problems })],
    ["automation", () => runAutomationFlow({ page, app, problems })],
    ["viralTopics", () => runViralTopicsFlow({ page, app, problems })],
  ];
  const results = {};
  const t0 = Date.now();
  for (const [name, run] of steps) {
    const elapsed = Math.round((Date.now() - t0) / 1000);
    console.log(`[e2e +${elapsed}s] workshop:${name}`);
    try {
      results[name] = await run();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`[workshop:${name}] ${detail}`);
    }
  }
  return Object.assign({}, ...Object.values(results));
}
