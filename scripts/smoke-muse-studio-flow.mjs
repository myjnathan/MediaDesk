// Muse Motion Studio E2E: the live SVG interaction graph follows real mood
// events and the last transition, the nine-state deck drives every mood, the
// three finishes rebuild their PBR materials, and the orbit-lock / reduced-motion
// switches persist through close/reopen while measurably changing the motion.
import { waitMuseHeroSettled } from "./smoke-muse-helpers.mjs";

const FRAME = "[data-muse-companion]";
const STAGE = "[data-muse-stage]";
const CANVAS = "[data-muse-stage] canvas[data-muse-canvas]";
const DECK = ["sleeping", "idle", "curious", "listening", "thinking", "writing", "syncing", "celebrating", "alert"];

async function openTab(page, tab) {
  await page.click(`#tab-${tab}`);
  await page.waitForSelector(`#panel-${tab}:not([hidden])`, { timeout: 10_000 });
}

async function waitAttribute(page, selector, name, value, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ selector: sel, name: attr, value: expected }) =>
      document.querySelector(sel)?.getAttribute(attr) === expected,
    { selector, name, value },
    { timeout: timeoutMs },
  );
}

async function waitMode(page, mode, timeoutMs = 8_000) {
  await waitAttribute(page, FRAME, "data-muse-stage-mode", mode, timeoutMs);
}

async function waitMood(page, mood, timeoutMs = 6_000) {
  await waitAttribute(page, STAGE, "data-muse-mood", mood, timeoutMs);
}

async function waitGraphMood(page, mood, timeoutMs = 6_000) {
  await page.waitForFunction(
    (expected) =>
      document.querySelector('[data-muse-graph-node][data-active="true"]')?.getAttribute(
        "data-muse-graph-node",
      ) === expected,
    mood,
    { timeout: timeoutMs },
  );
}

async function readOrbit(page) {
  const raw = await page.getAttribute(STAGE, "data-muse-orbit");
  const value = Number.parseFloat(raw ?? "");
  return Number.isFinite(value) ? Math.abs(value) : Number.NaN;
}

// Every finish rebuilds the renderer and re-parses the bundled VRM; wait for
// the first drawn frame before fingerprinting or it would read a blank canvas.
async function waitMuseVrmReady(page) {
  const backend = await page.getAttribute(CANVAS, "data-muse-backend");
  if (backend === "canvas2d") return;
  await page.waitForSelector(`${CANVAS}[data-muse-vrm="ready"]`, { timeout: 15_000 });
}

async function canvasFingerprint(page) {
  return page.evaluate((selector) => {
    const canvas = document.querySelector(selector);
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0) return null;
    const off = document.createElement("canvas");
    off.width = 160;
    off.height = 160;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, off.width, off.height);
    const { data } = ctx.getImageData(0, 0, off.width, off.height);
    let hash = 2166136261;
    for (let index = 0; index < data.length; index += 4) {
      hash ^= data[index] + data[index + 1] * 3 + data[index + 2] * 7 + data[index + 3] * 11;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash;
  }, CANVAS);
}

async function dragOrbit(page, box) {
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + box.width * 0.32, centerY, { steps: 14 });
  await page.waitForTimeout(120);
  await page.mouse.up();
}

async function openStudio(page) {
  await openTab(page, "today");
  await waitMode(page, "hero");
  await waitMuseHeroSettled(page);
  await page.waitForTimeout(650);
  await page.click("[data-muse-ring-toggle]");
  await page.click('[data-muse-action="studio"]');
  await waitMode(page, "studio");
  await page.waitForSelector("[data-muse-studio]", { timeout: 10_000 });
  await waitMuseVrmReady(page);
}

export async function runMuseStudioFlow({ page, problems }) {
  await openStudio(page);
  await page.waitForSelector(`${CANVAS}[data-muse-backend]`, { timeout: 10_000 });

  // 1. The graph renders every mood node and every transition edge.
  const nodes = await page.locator("[data-muse-graph-node]").count();
  const edges = await page.locator("[data-muse-graph-edge]").count();
  if (nodes !== 9) problems.push(`state graph rendered ${nodes}/9 mood nodes`);
  if (edges !== 36) problems.push(`state graph rendered ${edges}/36 transition edges`);

  // 2. The nine-state deck drives every mood and the live graph highlights it.
  for (const mood of DECK) {
    await page.click(`[data-muse-trigger="${mood}"]`);
    await waitMood(page, mood, 4_000);
    await waitGraphMood(page, mood, 4_000);
  }

  // 3. The last transition is highlighted on the matching graph edge.
  await page.click('[data-muse-trigger="idle"]');
  await waitMood(page, "idle");
  await page.click('[data-muse-trigger="thinking"]');
  await waitMood(page, "thinking");
  const idleEdge = await page.getAttribute(
    '[data-muse-graph-edge][data-active="true"]',
    "data-muse-graph-edge",
  );
  if (idleEdge !== "idle->thinking") {
    problems.push(`graph did not highlight the idle->thinking transition (${idleEdge})`);
  }
  const transition = await page.getAttribute("[data-muse-graph]", "data-muse-graph-transition");
  if (transition !== "idle->thinking") {
    problems.push(`graph transition marker is stale (${transition})`);
  }
  await page.click('[data-muse-trigger="writing"]');
  await waitMood(page, "writing");
  const writingEdge = await page.getAttribute(
    '[data-muse-graph-edge][data-active="true"]',
    "data-muse-graph-edge",
  );
  if (writingEdge !== "thinking->writing") {
    problems.push(`graph did not highlight the thinking->writing transition (${writingEdge})`);
  }

  const canvas = page.locator(CANVAS);
  const box = await canvas.boundingBox();
  if (!box) {
    problems.push("Motion Studio canvas has no bounding box");
    return { museStudio: { nodes, edges } };
  }

  // 4. Orbit-lock holds the dragged angle; unlocked, the orbit springs back.
  await page.click('[data-muse-toggle="orbit-lock"]');
  await waitAttribute(page, FRAME, "data-muse-orbit-locked", "true");
  await dragOrbit(page, box);
  const lockedDuring = await readOrbit(page);
  await page.waitForTimeout(720);
  const lockedAfter = await readOrbit(page);
  if (!(lockedDuring > 0.15)) problems.push(`orbit-lock drag did not rotate (|orbit| ${lockedDuring})`);
  if (!(lockedAfter > lockedDuring * 0.7)) {
    problems.push(`orbit-lock did not hold the angle (${lockedDuring} -> ${lockedAfter})`);
  }

  await page.click('[data-muse-toggle="orbit-lock"]');
  await waitAttribute(page, FRAME, "data-muse-orbit-locked", "false");
  await dragOrbit(page, box);
  const freeDuring = await readOrbit(page);
  await page.waitForTimeout(820);
  const freeAfter = await readOrbit(page);
  if (!(freeDuring > 0.15)) problems.push(`unlocked drag did not rotate (|orbit| ${freeDuring})`);
  if (!(freeAfter < freeDuring * 0.5)) {
    problems.push(`orbit did not spring back after unlock (${freeDuring} -> ${freeAfter})`);
  }

  // 5. Reduced motion freezes oscillation and snaps the orbit to the front.
  await page.click('[data-muse-toggle="reduced-motion"]');
  await waitAttribute(page, FRAME, "data-muse-reduced-motion", "true");
  // Wait out the orbit spring snap before sampling so CI never fingerprints a
  // mid-transition frame (the orbit must be at the front and settled).
  await page.waitForFunction(
    (selector) => {
      const raw = document.querySelector(selector)?.getAttribute("data-muse-orbit");
      const value = Number.parseFloat(raw ?? "");
      return Number.isFinite(value) && Math.abs(value) < 0.01;
    },
    STAGE,
    { timeout: 5_000 },
  );
  await page.waitForTimeout(160);
  const staticA = await canvasFingerprint(page);
  const orbitStatic = await readOrbit(page);
  await page.waitForTimeout(340);
  const staticB = await canvasFingerprint(page);
  if (staticA === null || staticA !== staticB) {
    problems.push("reduced motion did not freeze the figurine frame");
  }
  if (!(orbitStatic < 0.01)) {
    problems.push(`reduced motion did not snap the orbit to the front (|orbit| ${orbitStatic})`);
  }

  // 6. Under the frozen frame, each finish rebuilds a visibly different material.
  const fingerprints = {};
  for (const finish of ["liquid-glass", "graphite", "porcelain"]) {
    await page.click(`[data-muse-finish-option="${finish}"]`);
    await waitAttribute(page, FRAME, "data-muse-finish", finish);
    await waitAttribute(page, STAGE, "data-muse-finish", finish);
    await waitMuseVrmReady(page);
    await page.waitForTimeout(280);
    const first = await canvasFingerprint(page);
    await page.waitForTimeout(200);
    const second = await canvasFingerprint(page);
    if (first !== second) problems.push(`${finish} finish is not still under reduced motion`);
    fingerprints[finish] = first;
  }
  if (new Set(Object.values(fingerprints)).size !== 3) {
    problems.push(`finish modes did not change the rendered material (${JSON.stringify(fingerprints)})`);
  }

  // 7. Pick graphite + lock the orbit, then prove both survive close/reopen.
  await page.click('[data-muse-finish-option="graphite"]');
  await waitAttribute(page, FRAME, "data-muse-finish", "graphite");
  await page.click('[data-muse-toggle="orbit-lock"]');
  await waitAttribute(page, FRAME, "data-muse-orbit-locked", "true");
  await page.click("[data-muse-studio-close]");
  await waitMode(page, "hero");
  await openStudio(page);

  const persisted = {
    reduced: await page.getAttribute('[data-muse-toggle="reduced-motion"]', "aria-checked"),
    orbit: await page.getAttribute('[data-muse-toggle="orbit-lock"]', "aria-checked"),
    finish: await page.getAttribute('[data-muse-finish-option="graphite"]', "aria-pressed"),
    frameFinish: await page.getAttribute(FRAME, "data-muse-finish"),
  };
  if (persisted.reduced !== "true") problems.push("reduced-motion toggle did not persist through reopen");
  if (persisted.orbit !== "true") problems.push("orbit-lock toggle did not persist through reopen");
  if (persisted.finish !== "true" || persisted.frameFinish !== "graphite") {
    problems.push(`finish did not persist through reopen (${JSON.stringify(persisted)})`);
  }

  // 8. Restore calm defaults so later flows are unaffected.
  await page.click('[data-muse-toggle="reduced-motion"]');
  await page.click('[data-muse-toggle="orbit-lock"]');
  await page.click('[data-muse-finish-option="porcelain"]');
  await page.click('[data-muse-trigger="idle"]');
  await waitMood(page, "idle");
  await page.click("[data-muse-studio-close]");
  await waitMode(page, "hero");

  await openTab(page, "workshop");
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();

  console.log(
    `Muse Motion Studio: ${nodes}/9 graph nodes, ${edges}/36 edges, nine-state deck drives every mood, ` +
      `finish fingerprints ${Object.values(fingerprints).join("/")}, ` +
      `orbit-lock ${lockedDuring.toFixed(2)}→${lockedAfter.toFixed(2)} held, ` +
      `unlocked ${freeDuring.toFixed(2)}→${freeAfter.toFixed(2)} sprung, reduced motion frozen, toggles persist`,
  );
  return {
    museStudio: {
      nodes,
      edges,
      finishes: Object.values(fingerprints),
      orbitLocked: [Number(lockedDuring.toFixed(2)), Number(lockedAfter.toFixed(2))],
      orbitFree: [Number(freeDuring.toFixed(2)), Number(freeAfter.toFixed(2))],
    },
  };
}
