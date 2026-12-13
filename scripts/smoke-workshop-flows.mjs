// Streamlined Workshop E2E flows matching the single-drawer editorial studio.
import { runChannelVariantsFlow } from "./smoke-channel-variants-flow.mjs";
import { runCoverFlow } from "./smoke-cover-flow.mjs";
import { runLayoutPresetsFlow } from "./smoke-layout-presets-flow.mjs";
import { runWechatFootnotesFlow } from "./smoke-wechat-footnotes-flow.mjs";
import { runMediaLibraryFlow } from "./smoke-media-library-flow.mjs";
import { runGoalsFlow } from "./smoke-goals-flow.mjs";
import { runHistoryFlow } from "./smoke-history-flow.mjs";
import { runOutlineFlow } from "./smoke-outline-flow.mjs";
import { runPiAgentFlow } from "./smoke-pi-agent-flow.mjs";
import { runMuse3dFlow } from "./smoke-muse-3d-flow.mjs";
import { runIdeaInboxFlow } from "./smoke-idea-inbox-flow.mjs";
import { runArticleImportFlow } from "./smoke-article-import-flow.mjs";
import { runFocusModeFlow } from "./smoke-focus-mode-flow.mjs";
import { runViralTopicsFlow } from "./smoke-viral-topics-flow.mjs";

async function runUnifiedReviewFlow({ page, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-rail-review");
  await page.waitForSelector("#unified-review-panel", { timeout: 10_000 });
  await page.click("#btn-unified-review");
  await page.waitForSelector("#guardrail-report", { timeout: 15_000 });
  const hasReport = await page.locator("#guardrail-report li").count();
  if (hasReport === 0) problems.push("Unified review drawer produced no guardrail report item");
  await page.click("#btn-rail-export");
  await page.waitForSelector(".studio-panel", { timeout: 10_000 });
  return { unifiedReview: true };
}

export async function runWorkshopFlows({ page, app, problems, stub }) {
  const steps = [
    ["layoutPresets", () => runLayoutPresetsFlow({ page, app, problems })],
    ["wechatFootnotes", () => runWechatFootnotesFlow({ page, app, problems })],
    ["unifiedReview", () => runUnifiedReviewFlow({ page, problems })],
    ["focusMode", () => runFocusModeFlow({ page, app, problems })],
    ["channelVariants", () => runChannelVariantsFlow({ page, app, problems })],
    ["media", () => runMediaLibraryFlow({ page, app, problems })],
    ["articleImport", () => runArticleImportFlow({ page, app, problems })],
    ["outline", () => runOutlineFlow({ page, app, problems })],
    ["cover", () => runCoverFlow({ page, app, problems })],
    ["goals", () => runGoalsFlow({ page, app, problems })],
    ["history", () => runHistoryFlow({ page, app, problems })],
    ["ideaInbox", () => runIdeaInboxFlow({ page, app, problems })],
    ["piAgent", () => runPiAgentFlow({ page, stub, goodKey: "sk-e2e-live", problems })],
    ["muse3d", () => runMuse3dFlow({ page, problems })],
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
