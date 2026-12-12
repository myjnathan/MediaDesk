// Muse cross-pane stage E2E: the persistent left sidebar owns the companion
// slot on all four tabs, so the one figurine canvas never remounts and keeps its
// mood. The radial ring previews moods, pets/pokes, opens Motion Studio and
// cycles the dock/minimize placement. The ChatPanel stays mounted across tabs
// and the three fluffy skins repaint the canvas. Finishes with a Craft Floor audit.
import { waitMuseHeroSettled } from "./smoke-muse-helpers.mjs";

const FRAME = "[data-muse-companion]";
const STAGE = "[data-muse-stage]";
const CANVAS = "[data-muse-stage] canvas[data-muse-canvas]";
const PANES = [
  ["today", "hero"],
  ["workshop", "dock"],
  ["schedule", "corner"],
  ["accounts", "corner"],
];

async function openTab(page, tab) {
  await page.click(`#tab-${tab}`);
  await page.waitForSelector(`#panel-${tab}:not([hidden])`, { timeout: 10_000 });
  if (tab === "today") await waitMuseHeroSettled(page);
}

async function waitMode(page, mode, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ selector, expected }) =>
      document.querySelector(selector)?.getAttribute("data-muse-stage-mode") === expected,
    { selector: FRAME, expected: mode },
    { timeout: timeoutMs },
  );
}

async function waitMood(page, mood, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ selector, expected }) =>
      document.querySelector(selector)?.getAttribute("data-muse-mood") === expected,
    { selector: STAGE, expected: mood },
    { timeout: timeoutMs },
  );
}

async function readFrame(page) {
  return page.evaluate((selector) => {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    return rect ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : null;
  }, FRAME);
}

async function waitAligned(page, slotId, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ selector, id }) => {
      const frame = document.querySelector(selector)?.getBoundingClientRect();
      const slot = document.querySelector(`[data-muse-slot-id="${id}"]`)?.getBoundingClientRect();
      if (!frame || !slot) return false;
      return (
        Math.abs(frame.x - slot.x) <= 3 &&
        Math.abs(frame.y - slot.y) <= 3 &&
        Math.abs(frame.width - slot.width) <= 3 &&
        Math.abs(frame.height - slot.height) <= 3
      );
    },
    { selector: FRAME, id: slotId },
    { timeout: timeoutMs },
  );
}

async function canvasStillMounted(page) {
  return page.evaluate((selector) => document.querySelector(selector) === window.__museCanvas, CANVAS);
}

async function canvasFingerprint(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector("[data-muse-stage] canvas[data-muse-canvas]");
    if (!canvas) return null;
    const off = document.createElement("canvas");
    off.width = 48;
    off.height = 48;
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, 48, 48);
    const { data } = ctx.getImageData(0, 0, 48, 48);
    let hash = 0;
    for (let i = 0; i < data.length; i += 4) {
      hash = (hash * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) >>> 0;
    }
    return hash;
  });
}

async function waitSkin(page, skin, timeoutMs = 6_000) {
  await page.waitForFunction(
    ({ selector, expected }) =>
      document.querySelector(selector)?.getAttribute("data-muse-skin") === expected,
    { selector: FRAME, expected: skin },
    { timeout: timeoutMs },
  );
}

export async function runMuseStageFlow({ page, problems }) {
  await openTab(page, "today");
  await waitMode(page, "hero");
  await page.waitForSelector(`${CANVAS}[data-muse-backend]`, { timeout: 10_000 });

  const stages = await page.locator(STAGE).count();
  if (stages !== 1) problems.push(`expected exactly one persistent Muse stage, found ${stages}`);
  await page.evaluate((selector) => {
    window.__museCanvas = document.querySelector(selector);
  }, CANVAS);

  // 1. The companion slot on every pane: same canvas, same semantic stage mode.
  await page.evaluate(() => {
    window.__chatLog = document.querySelector("#chat-log");
  });
  for (const [tab, mode] of PANES) {
    await openTab(page, tab);
    await waitMode(page, mode);
    await waitAligned(page, "companion");
    if (!(await canvasStillMounted(page))) {
      problems.push(`Muse figurine remounted when switching to the ${tab} pane`);
    }
    const chatMounted = await page.evaluate(
      () =>
        Boolean(document.querySelector("#chat-input")) &&
        document.querySelector("#chat-log") === window.__chatLog,
    );
    if (!chatMounted) problems.push(`the sidebar ChatPanel remounted on the ${tab} pane`);
  }

  // 2. Editor typing enters writing and the mood survives every pane switch.
  await openTab(page, "workshop");
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();
  await page.waitForSelector("#draft-editor", { timeout: 10_000 });
  const original = await page.inputValue("#draft-editor");
  await page.fill("#draft-editor", "跨面板保持心情的写作状态。");
  await waitMood(page, "writing");
  const liveBefore = await page.getAttribute(FRAME, "data-muse-live-mood");
  if (liveBefore !== "writing") problems.push(`expected live writing mood, got ${liveBefore}`);
  for (const [tab] of PANES) {
    await openTab(page, tab);
    await page.waitForTimeout(150);
    const mood = await page.getAttribute(STAGE, "data-muse-mood");
    if (mood !== "writing") problems.push(`Muse lost the writing mood on ${tab}: ${mood}`);
  }
  await openTab(page, "workshop");
  await page.fill("#draft-editor", original);

  // 3. Radial ring: 4 s mood preview that never mutates the live mood.
  await openTab(page, "today");
  await waitMode(page, "hero");
  await waitAligned(page, "companion");
  await page.click("[data-muse-ring-toggle]");
  const ringOpened = await page
    .waitForFunction(
      () =>
        document.querySelector("[data-muse-action-ring]")?.getAttribute("data-ring-open") === "true",
      undefined,
      { timeout: 5_000 },
    )
    .then(() => true)
    .catch(() => false);
  if (!ringOpened) {
    const ringState = await page.evaluate(() => ({
      expanded: document.querySelector("[data-muse-ring-toggle]")?.getAttribute("aria-expanded"),
      ring: Boolean(document.querySelector("[data-muse-action-ring]")),
    }));
    problems.push(`radial ring did not open on toggle: ${JSON.stringify(ringState)}`);
  }
  const moodBeforePreview = await page.getAttribute(FRAME, "data-muse-live-mood");
  await page.click('[data-muse-action="preview-alert"]');
  await waitMood(page, "alert", 4_000);
  const liveDuringPreview = await page.getAttribute(FRAME, "data-muse-live-mood");
  if (liveDuringPreview !== moodBeforePreview) {
    problems.push(`mood preview mutated the live muse state (${moodBeforePreview} -> ${liveDuringPreview})`);
  }
  await waitMood(page, moodBeforePreview, 7_000);
  const previewAfter = await page.getAttribute(FRAME, "data-muse-preview");
  if (previewAfter !== "") problems.push(`mood preview did not expire back to the live mood (${previewAfter})`);

  // 4. Pet and poke from the ring drive the real reducers.
  await page.click('[data-muse-action="pet"]');
  await waitMood(page, "celebrating", 3_000);
  await waitMood(page, "idle", 6_000);
  await page.click('[data-muse-action="poke"]');
  await waitMood(page, "curious", 3_000);

  // 5. Motion Studio expands the same canvas and closes back to the hero.
  await page.click('[data-muse-action="studio"]');
  await waitMode(page, "studio");
  if ((await page.locator("[data-muse-studio]").count()) !== 1) {
    problems.push("Motion Studio shell did not open from the radial ring");
  }
  if (!(await canvasStillMounted(page))) {
    problems.push("Motion Studio remounted the Muse figurine instead of expanding it");
  }
  await page.click("[data-muse-studio-close]");
  await waitMode(page, "hero");
  await waitAligned(page, "companion");

  // 6. Dock/minimize cycles hero -> dock -> corner -> automatic hero.
  await page.click("[data-muse-ring-toggle]");
  await page.click('[data-muse-action="dock"]');
  await waitMode(page, "dock");
  await page.waitForTimeout(700);
  const viewport = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  const dock = await readFrame(page);
  if (!dock || !(dock.x > viewport.w / 2 && dock.y < viewport.h / 2)) {
    problems.push(`docked Muse is not on the right rail: ${JSON.stringify(dock)}`);
  }
  await page.click('[data-muse-action="dock"]');
  await waitMode(page, "corner");
  await page.waitForTimeout(700);
  const corner = await readFrame(page);
  if (!corner || !(corner.x > viewport.w / 2 && corner.y > viewport.h / 2)) {
    problems.push(`minimized Muse did not settle in the corner: ${JSON.stringify(corner)}`);
  }
  await page.click('[data-muse-action="dock"]');
  await waitMode(page, "hero");
  await waitAligned(page, "companion");

  // 6b. Every fluffy skin swaps through the pet bar and repaints the canvas.
  const skins = ["red-panda", "sea-otter", "ragdoll-kitten"];
  const prints = new Set();
  for (const skin of skins) {
    await page.click(`[data-muse-skin-option="${skin}"]`);
    await waitSkin(page, skin);
    await page.waitForTimeout(220);
    const print = await canvasFingerprint(page);
    if (print === null) {
      problems.push(`could not fingerprint the canvas for the ${skin} skin`);
      continue;
    }
    prints.add(print);
  }
  if (prints.size !== skins.length) {
    problems.push(`skin swaps painted ${prints.size}/${skins.length} distinct canvases`);
  }
  await page.click('[data-muse-skin-option="red-panda"]');
  await waitSkin(page, "red-panda");

  // 7. Craft Floor audit on the live stage.
  const audit = await page.evaluate((selector) => {
    const frame = document.querySelector(selector);
    const scope = frame ?? document;
    const nestedSurfaces = document.querySelectorAll(".liquid-surface .liquid-surface").length;
    const nestedCards = frame
      ? frame.querySelectorAll(".bento-card, .platform-card, .session-card, .studio-section").length
      : 0;
    const colorStyle =
      /(?:^|[;\s])(?:color|background(?:-color|-image)?|border(?:-[a-z]+)?(?:-color)?|fill|stroke|box-shadow)\s*:/i;
    const inlineColors = [...scope.querySelectorAll("[style]")].filter((element) =>
      colorStyle.test(element.getAttribute("style") ?? ""),
    ).length;
    const buttons = [...document.querySelectorAll("[data-muse-action-ring] button")];
    const withoutIcon = buttons.filter((button) => !button.querySelector("svg")).length;
    const emoji = /\p{Extended_Pictographic}/u;
    const emojiIcons = buttons.filter((button) => emoji.test(button.textContent ?? "")).length;
    return { nestedSurfaces, nestedCards, inlineColors, ringButtons: buttons.length, withoutIcon, emojiIcons };
  }, FRAME);
  if (audit.nestedSurfaces !== 0) problems.push(`Craft Floor: ${audit.nestedSurfaces} nested liquid surfaces`);
  if (audit.nestedCards !== 0) problems.push(`Craft Floor: ${audit.nestedCards} nested cards inside the Muse stage`);
  if (audit.inlineColors !== 0) problems.push(`Craft Floor: ${audit.inlineColors} inline color styles present`);
  if (audit.ringButtons !== 9) problems.push(`radial ring rendered ${audit.ringButtons}/9 actions`);
  if (audit.withoutIcon !== 0) problems.push(`${audit.withoutIcon} radial actions use no Lucide vector icon`);
  if (audit.emojiIcons !== 0) problems.push(`${audit.emojiIcons} radial actions use emoji instead of vectors`);

  await openTab(page, "workshop");
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();

  console.log(
    "Muse companion sidebar: one persistent figurine on the companion slot for all four tabs " +
      "(semantic hero/dock/corner preserved), persistent ChatPanel, radial ring mood preview 4 s, " +
      "pet/poke, Motion Studio expand, dock/minimize cycle, three skin repaints, Craft Floor clean",
  );
  return { museStage: { previewMs: 4_000, ringActions: audit.ringButtons } };
}
