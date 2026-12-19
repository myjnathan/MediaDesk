// Streamlined Muse persistent sidebar E2E: one fluffy pet canvas anchored in the
// left companion sidebar across all 4 tabs, persistent ChatPanel, sidebar collapse
// fallback, and 3-skin switching (red-panda / sea-otter / ragdoll-kitten).
import { waitMuseHeroSettled } from "./smoke-muse-helpers.mjs";

const FRAME = "[data-muse-companion]";
const STAGE = "[data-muse-stage]";
const CANVAS = "[data-muse-stage] canvas[data-muse-canvas]";
const TABS = ["today", "workshop", "schedule", "accounts"];

async function openTab(page, tab) {
  await page.click(`#tab-${tab}`);
  await page.waitForSelector(`#panel-${tab}:not([hidden])`, { timeout: 10_000 });
  if (tab === "today") await waitMuseHeroSettled(page);
}

async function waitAligned(page, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ selector }) => {
      const frame = document.querySelector(selector)?.getBoundingClientRect();
      const slot = document.querySelector('[data-muse-slot-id="companion"]')?.getBoundingClientRect();
      if (!frame || !slot) return false;
      return (
        Math.abs(frame.x - slot.x) <= 3 &&
        Math.abs(frame.y - slot.y) <= 3 &&
        Math.abs(frame.width - slot.width) <= 3 &&
        Math.abs(frame.height - slot.height) <= 3
      );
    },
    { selector: FRAME },
    { timeout: timeoutMs },
  );
}

async function waitSkin(page, skin, timeoutMs = 6_000) {
  await page.waitForFunction(
    ({ expected }) =>
      document.querySelector("[data-muse-companion]")?.getAttribute("data-muse-skin") === expected &&
      document.querySelector("[data-muse-stage]")?.getAttribute("data-muse-skin") === expected,
    { expected: skin },
    { timeout: timeoutMs },
  );
}

async function canvasFingerprint(page) {
  return page.evaluate((selector) => {
    const canvas = document.querySelector(selector);
    if (!(canvas instanceof HTMLCanvasElement) || canvas.width === 0) return null;
    const off = document.createElement("canvas");
    off.width = 120;
    off.height = 120;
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

export async function runMuseStageFlow({ page, problems }) {
  await openTab(page, "today");
  await page.waitForSelector(`${CANVAS}[data-muse-backend]`, { timeout: 10_000 });
  const stages = await page.locator(STAGE).count();
  if (stages !== 1) problems.push(`expected exactly one persistent Muse stage, found ${stages}`);
  await page.evaluate((selector) => {
    window.__museCanvas = document.querySelector(selector);
  }, CANVAS);

  for (const tab of TABS) {
    await openTab(page, tab);
    await waitAligned(page);
    const mounted = await page.evaluate((sel) => document.querySelector(sel) === window.__museCanvas, CANVAS);
    if (!mounted) problems.push(`Muse companion remounted on ${tab}`);
    const chatVisible = await page.isVisible("#chat-input");
    if (!chatVisible) problems.push(`Persistent ChatPanel was hidden on ${tab}`);
  }

  // Switch across all three fluffy skins and prove distinct pixels.
  await openTab(page, "today");
  const skinHashes = [];
  for (const skin of ["red-panda", "sea-otter", "ragdoll-kitten"]) {
    if (!(await page.isVisible(`[data-muse-skin-option="${skin}"]`))) {
      await page.click("#btn-muse-nameplate", { position: { x: 22, y: 18 } });
    }
    await page.click(`[data-muse-skin-option="${skin}"]`);
    await waitSkin(page, skin);
    await page.waitForTimeout(320);
    skinHashes.push(await canvasFingerprint(page));
  }
  if (new Set(skinHashes).size !== 3) {
    problems.push(`Fluffy skin switching did not repaint distinct sprites: ${JSON.stringify(skinHashes)}`);
  }
  if (!(await page.isVisible('[data-muse-skin-option="red-panda"]'))) {
    await page.click("#btn-muse-nameplate", { position: { x: 22, y: 18 } });
  }
  await page.click('[data-muse-skin-option="red-panda"]');
  await waitSkin(page, "red-panda");

  // Sidebar collapse tucks companion into corner, then restores cleanly.
  await page.click("#btn-toggle-sidebar");
  await page.waitForFunction(
    () => document.querySelector("[data-muse-companion]")?.getAttribute("data-muse-stage-mode") === "corner",
    undefined,
    { timeout: 6_000 },
  );
  await page.click("#btn-toggle-sidebar");
  await waitAligned(page);

  await openTab(page, "workshop");
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();

  console.log("Muse companion sidebar: persistent across 4 tabs, 3 fluffy skins verified, collapse/expand clean");
  return { museStage: { skins: 3 } };
}
