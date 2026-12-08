// Full Muse 3D Playwright suite. It orchestrates the focused Muse flows that
// already prove the hard rendering/state contracts, then adds the end-to-end
// contract nothing else covers: a real Pi Agent turn must drive the live
// figurine through thinking -> celebrating while the SVG interaction graph
// highlights that transition in the Motion Studio. It closes with a Craft
// Floor audit of every .muse-* rule (token colours only, no orange, no literals).
//
// Wired through smoke-workshop-flows.mjs so the main orchestrator stays at its
// 400-line budget.

import { runMuseSceneFlow } from "./smoke-muse-scene-flow.mjs";
import { runMuseBridgeFlow } from "./smoke-muse-bridge-flow.mjs";
import { runMuseStageFlow } from "./smoke-muse-stage-flow.mjs";
import { runMuseStudioFlow } from "./smoke-muse-studio-flow.mjs";
import { waitMuseHeroSettled } from "./smoke-muse-helpers.mjs";

const FRAME = "[data-muse-companion]";
const STAGE = "[data-muse-stage]";
const GRAPH = "[data-muse-graph]";
const ORANGE = /#(?:ff9500|ff9f0a|ff8c00|f97316|ea580c|d94e28)\b|rgba?\(\s*255\s*,\s*(?:149|159|140|115)\s*,/i;
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)|\bhsla?\([^)]*\)/;

async function openTab(page, tab) {
  await page.click(`#tab-${tab}`);
  await page.waitForSelector(`#panel-${tab}:not([hidden])`, { timeout: 10_000 });
  if (tab === "today") await waitMuseHeroSettled(page);
}

async function waitLiveMood(page, mood, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ selector, expected }) =>
      document.querySelector(selector)?.getAttribute("data-muse-live-mood") === expected,
    { selector: FRAME, expected: mood },
    { timeout: timeoutMs },
  );
}

async function findDraftId(page, title) {
  return page.evaluate(async (needle) => {
    const result = await window.creatorhub.invoke("workspace:snapshot", undefined);
    const drafts = result?.ok && Array.isArray(result.data?.drafts) ? result.data.drafts : [];
    const draft = drafts.find((item) => item?.title === needle);
    return typeof draft?.id === "string" ? draft.id : "";
  }, title);
}

/** Record every live-mood / graph-transition attribute change from the moment
 * the observer is installed, so a fast streamed agent turn cannot slip past a
 * polling assertion between thinking and celebrating. */
async function installMuseTrace(page) {
  await page.evaluate(
    ({ frameSelector, graphSelector }) => {
      const frame = document.querySelector(frameSelector);
      const trace = { moods: [], transitions: [] };
      window.__muse3dTrace = trace;
      const recordMood = () => {
        const mood = frame?.getAttribute("data-muse-live-mood") ?? "";
        if (trace.moods[trace.moods.length - 1] !== mood) trace.moods.push(mood);
      };
      recordMood();
      if (frame) {
        new MutationObserver(recordMood).observe(frame, {
          attributes: true,
          attributeFilter: ["data-muse-live-mood"],
        });
      }
      const watchGraph = () => {
        const graph = document.querySelector(graphSelector);
        if (!graph) {
          requestAnimationFrame(watchGraph);
          return;
        }
        const recordEdge = () => {
          const key = graph.getAttribute("data-muse-graph-transition") ?? "";
          if (trace.transitions[trace.transitions.length - 1] !== key) trace.transitions.push(key);
        };
        recordEdge();
        new MutationObserver(recordEdge).observe(graph, {
          attributes: true,
          attributeFilter: ["data-muse-graph-transition"],
        });
      };
      watchGraph();
    },
    { frameSelector: FRAME, graphSelector: GRAPH },
  );
}

async function runLiveAgentGraphFlow({ page, problems }) {
  const draftId = await findDraftId(page, "E2E 卡片草稿");
  if (!draftId) {
    problems.push("Muse 3D suite could not find the shared E2E draft for the live agent turn");
    return { muse3dAgent: { moods: [], transition: "" } };
  }

  // The Pi loop only owns no-draft chat: close the editor so the prompt routes
  // to agent:prompt instead of the selected-draft studio:edit rewrite.
  await openTab(page, "workshop");
  const closable = await page.evaluate(
    () => document.getElementById("btn-editor-close")?.disabled === false,
  );
  if (closable) await page.click("#btn-editor-close");
  await page.waitForFunction(
    () => document.getElementById("btn-editor-close")?.disabled === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#chat-input", `PI_EDIT:${draftId}`);

  // Expand the persistent figurine into Motion Studio and observe the live
  // graph while the real Pi Agent turn runs against the configured LLM stub.
  await openTab(page, "today");
  await page.waitForSelector(`${STAGE}[data-muse-mood]`, { timeout: 10_000 });
  await page.waitForTimeout(700);
  await page.click("[data-muse-ring-toggle]");
  await page.click('[data-muse-action="studio"]');
  await page.waitForFunction(
    () => document.querySelector("[data-muse-companion]")?.getAttribute("data-muse-stage-mode") === "studio",
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForSelector(GRAPH, { timeout: 10_000 });
  await installMuseTrace(page);

  // The studio backdrop intentionally covers the panes, so dispatch the click
  // through the DOM: sendAgentChat still runs the real renderer action and the
  // same reducer events, it just bypasses the backdrop hit-testing.
  await page.evaluate(() => document.getElementById("btn-chat-send")?.click());

  const celebrated = await page
    .waitForFunction(
      () => (window.__muse3dTrace?.moods ?? []).includes("celebrating"),
      undefined,
      { timeout: 25_000 },
    )
    .then(() => true)
    .catch(() => false);
  const trace = await page.evaluate(() => window.__muse3dTrace ?? { moods: [], transitions: [] });

  if (!trace.moods.includes("thinking")) {
    problems.push(`live Pi Agent turn never moved the figurine to thinking (${trace.moods.join(" -> ")})`);
  }
  if (!celebrated) {
    problems.push(`live Pi Agent completion never moved the figurine to celebrating (${trace.moods.join(" -> ")})`);
  }
  const intoCelebrating = trace.transitions.filter((key) => key.endsWith("->celebrating"));
  const transition = intoCelebrating[intoCelebrating.length - 1] ?? "";
  if (!transition) {
    problems.push(`SVG graph never highlighted a ->celebrating transition (${trace.transitions.join(", ")})`);
  } else {
    const activeEdge = await page.getAttribute(
      '[data-muse-graph-edge][data-active="true"]',
      "data-muse-graph-edge",
    );
    if (activeEdge !== transition) {
      problems.push(`SVG graph active edge ${activeEdge} does not match the live transition ${transition}`);
    }
    const activeNode = await page.getAttribute(
      '[data-muse-graph-node][data-active="true"]',
      "data-muse-graph-node",
    );
    if (activeNode !== "celebrating") {
      problems.push(`SVG graph active node is ${activeNode}, expected celebrating`);
    }
  }

  // Let the celebration transient expire, then restore the shared editor state.
  await waitLiveMood(page, "idle", 9_000).catch(() => undefined);
  await page.click("[data-muse-studio-close]");
  await page.waitForFunction(
    () => document.querySelector("[data-muse-companion]")?.getAttribute("data-muse-stage-mode") === "hero",
    undefined,
    { timeout: 10_000 },
  );
  await openTab(page, "workshop");
  if ((await page.locator("#btn-discard-diff").count()) > 0) {
    await page.click("#btn-discard-diff");
  }
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();
  await page.waitForFunction(
    () => (document.getElementById("draft-editor")?.value ?? "").includes("第一段正文。"),
    undefined,
    { timeout: 10_000 },
  );

  return { muse3dAgent: { moods: trace.moods, transition } };
}

/** Every .muse-* rule must resolve colours from design tokens: no literal
 * hex/rgb/hsl and never orange (the Craft Floor's banned hue). */
async function auditMuseTokens(page, problems) {
  const audit = await page.evaluate(() => {
    const declarations = [];
    const collect = (rules) => {
      for (const rule of rules) {
        if (rule.cssRules) collect(rule.cssRules);
        const selector = rule.selectorText ?? "";
        if (!selector.includes(".muse")) continue;
        declarations.push(`${selector}{${rule.style?.cssText ?? rule.cssText ?? ""}}`);
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        collect(sheet.cssRules);
      } catch {
        // Cross-origin or still-loading sheets are not Muse surfaces.
      }
    }
    return { count: declarations.length, css: declarations.join("\n") };
  });
  if (audit.count < 20) {
    problems.push(`Craft Floor: only ${audit.count} .muse-* stylesheet rules were found`);
  }
  const literals = audit.css.match(new RegExp(RAW_COLOR.source, "g")) ?? [];
  if (literals.length > 0) {
    problems.push(`Craft Floor: Muse styles use literal colours instead of tokens (${literals.slice(0, 5).join(", ")})`);
  }
  if (ORANGE.test(audit.css)) {
    problems.push("Craft Floor: banned orange colour found in Muse styles");
  }
}

export async function runMuse3dFlow({ page, problems }) {
  const scene = await runMuseSceneFlow({ page, problems });
  const bridge = await runMuseBridgeFlow({ page, problems });
  const stage = await runMuseStageFlow({ page, problems });
  const studio = await runMuseStudioFlow({ page, problems });
  const agent = await runLiveAgentGraphFlow({ page, problems });
  await auditMuseTokens(page, problems);

  console.log(
    `Muse 3D full suite: pixels/gaze/orbit/poke, live Pi Agent ${agent.muse3dAgent.moods.join(" -> ")} ` +
      `with SVG edge ${agent.muse3dAgent.transition || "<none>"}, finishes + graph + Craft Floor clean`,
  );

  return { ...scene, ...bridge, ...stage, ...studio, ...agent };
}
