// On-device 智能配图 E2E (EXP-032): import two tagged local assets, seed a
// two-section draft, open 智能配图, generate suggestions, then confirm a card
// shows a real thumbnail + a keyword-matched reason, 换一张 rotates the pick,
// 插入 writes an asset:// markdown line at the section boundary, and the draft
// count/title stay put with no Draft-First push or schedule write.
import crypto from "node:crypto";
import zlib from "node:zlib";

// Minimal RGB PNG so the fixture has its own content-addressed id and a real
// aspect ratio, independent of the other smoke flows' shared 1×1 tile.
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function makePng(width, height, [r, g, b]) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(height * (1 + width * 3));
  let offset = 0;
  for (let y = 0; y < height; y += 1) {
    raw[offset] = 0;
    offset += 1;
    for (let x = 0; x < width; x += 1) {
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      offset += 3;
    }
  }
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const COFFEE_BYTES = makePng(16, 9, [139, 90, 43]);
const LANDSCAPE_BYTES = makePng(8, 10, [80, 140, 90]);
const COFFEE_ID = crypto.createHash("sha256").update(COFFEE_BYTES).digest("hex");
const LANDSCAPE_ID = crypto.createHash("sha256").update(LANDSCAPE_BYTES).digest("hex");

const DRAFT_TITLE = "智能配图草稿";
const COFFEE_TAG = "曦光配图";
const LANDSCAPE_TAG = "暮云风景";
const BODY = [
  "# 曦光配图章节",
  "",
  "曦光配图正文介绍曦光配图的用法。",
  "",
  "# 暮云风景章节",
  "",
  "暮云风景正文介绍暮云风景的取景。",
].join("\n");

const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];

async function waitForText(page, selector, needle, timeoutMs = 20_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}

async function importAsset(page, name, bytes, id, tag) {
  await page.setInputFiles("#media-import-input", {
    name,
    mimeType: "image/png",
    buffer: bytes,
  });
  await page.waitForSelector(`#media-grid .media-tile[data-asset-id="${id}"]`, { timeout: 10_000 });
  await page.click(`#media-grid .media-tile[data-asset-id="${id}"] .media-thumb`);
  await page.waitForSelector("#media-tags-input", { timeout: 10_000 });
  await page.fill("#media-tags-input", tag);
  await page.click("#btn-media-save-meta");
  await waitForText(page, "#media-status", "已保存素材信息");
  await page.waitForFunction(
    ({ id: value, tag: label }) => {
      const tile = document.querySelector(`#media-grid .media-tile[data-asset-id="${value}"]`);
      return [...(tile?.querySelectorAll(".media-tag") ?? [])].some(
        (node) => node.textContent === label,
      );
    },
    { id, tag },
    { timeout: 10_000 },
  );
}

export async function runIllustrationFlow({ page, app, problems }) {
  let step = "open-workshop";
  try {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // --- A dedicated two-section draft
  step = "new-draft";
  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", BODY);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    BODY,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");
  const draftCount = await page.locator("#draft-list .draft-select").count();

  // --- Import two tagged assets so each section has a keyword match and a swap
  step = "import-assets";
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(() => document.getElementById("media-library-drawer")?.open === true);
  await importAsset(page, "coffee.png", COFFEE_BYTES, COFFEE_ID, COFFEE_TAG);
  await importAsset(page, "landscape.png", LANDSCAPE_BYTES, LANDSCAPE_ID, LANDSCAPE_TAG);
  await page.click("#media-library-drawer > summary");

  // --- Generate suggestions
  step = "generate";
  await page.click("#btn-illustration");
  await page.waitForSelector("#illustration-panel", { timeout: 10_000 });
  await page.click("#btn-generate-illustration");
  await page.waitForSelector("#illustration-suggestions .illustration-card", { timeout: 20_000 });

  // --- The coffee section ranks the coffee asset first with a keyword reason
  step = "assert-cards";
  const firstCard = await page.evaluate(() => {
    const card = document.querySelector(
      '#illustration-suggestions .illustration-card[data-section-index="0"]',
    );
    const img = card?.querySelector("img.illustration-thumb");
    return {
      assetId: card instanceof HTMLElement ? card.dataset.assetId : null,
      reason: card?.querySelector("[data-reason]")?.getAttribute("data-reason") ?? "",
      src: img instanceof HTMLImageElement ? img.getAttribute("src") ?? "" : "",
    };
  });
  if (firstCard.assetId !== COFFEE_ID) {
    problems.push(`coffee section top pick is ${firstCard.assetId}, expected ${COFFEE_ID}`);
  }
  if (!firstCard.reason.includes("匹配关键词") || !firstCard.reason.includes("曦光")) {
    problems.push(`coffee card reason is not keyword-matched: ${JSON.stringify(firstCard.reason)}`);
  }
  if (!firstCard.src.startsWith("file://") && !firstCard.src.startsWith("asset://") && !firstCard.src.startsWith("data:")) {
    problems.push(`coffee card thumbnail has no file url: ${JSON.stringify(firstCard.src)}`);
  }

  // --- 插入 writes an asset:// image line at the coffee section boundary
  step = "insert";
  await page.click(`[data-insert-illustration="0"]`);
  await page.waitForFunction(
    (assetId) => (document.getElementById("draft-editor")?.value || "").includes(`asset://${assetId}`),
    COFFEE_ID,
    { timeout: 10_000 },
  );
  const editorValue = await page.inputValue("#draft-editor");
  const imageAt = editorValue.indexOf(`asset://${COFFEE_ID}`);
  const nextHeading = editorValue.indexOf("# 暮云风景章节");
  if (!(imageAt >= 0 && nextHeading >= 0 && imageAt < nextHeading)) {
    problems.push("inserted image did not land inside the coffee section");
  }
  await waitForText(page, "#illustration-status", "已插入");

  // --- 换一张 rotates the pick away from the inserted asset
  step = "swap";
  const swap = page.locator('[data-swap-illustration="0"]');
  if ((await swap.count()) > 0 && (await swap.isEnabled())) {
    await swap.click();
    const swapped = await page.evaluate(
      () =>
        document.querySelector(
          '#illustration-suggestions .illustration-card[data-section-index="0"]',
        )?.dataset.assetId ?? null,
    );
    if (swapped === COFFEE_ID) problems.push("换一张 did not rotate the section pick");
  }

  // --- Draft count and title are unchanged; no push or schedule channels ran
  step = "assert-draft-unchanged";
  if ((await page.locator("#draft-list .draft-select").count()) !== draftCount) {
    problems.push("智能配图 changed the draft count");
  }
  if ((await page.inputValue("#draft-title")) !== DRAFT_TITLE) {
    problems.push("智能配图 changed the draft title");
  }
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  if (!usedChannels.includes("media:suggest-illustrations")) {
    problems.push("智能配图 never invoked media:suggest-illustrations");
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`智能配图 invoked ${channel}`);
  }

  step = "close-panel";
  await page.click("#btn-illustration-close");
  await page.waitForFunction(() => !document.getElementById("illustration-panel"), undefined, {
    timeout: 10_000,
  });

  // Restore the shared workshop fixture for downstream flows.
  step = "restore-fixture";
  await page
    .locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" })
    .first()
    .click();
  await page.waitForFunction(
    (body) => document.getElementById("draft-editor")?.value !== body,
    BODY,
    { timeout: 10_000 },
  );

  return { illustrationCards: 1 };
  } catch (error) {
    throw new Error(`[illustration:${step}] ${error instanceof Error ? error.message : String(error)}`);
  }
}
