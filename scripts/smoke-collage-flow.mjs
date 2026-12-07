// Multi-image 图文拼版 E2E (EXP-018): seed five distinct PNGs into the 素材库,
// open the collage composer, pick all five under 九宫格, widen the gutter, check
// the 3×2 preview, export a 1080×1440 PNG, and save it into the 拼版 folder.
// The flow also proves no Draft-First push or schedule write ever ran.
import crypto from "node:crypto";

const FIXTURE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];
const GUTTER = 32;

function pngAt(width, height) {
  const bytes = Buffer.from(FIXTURE_BASE64, "base64");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

const FILES = [30, 31, 32, 33, 34].map((size, index) => {
  const buffer = pngAt(size, size);
  const id = crypto.createHash("sha256").update(buffer).digest("hex");
  return { id, name: `collage-fixture-${index + 1}.png`, mimeType: "image/png", buffer };
});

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

function setRange(page, selector, value) {
  return page.$eval(
    selector,
    (node, next) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(node, next);
      node.dispatchEvent(new Event("input", { bubbles: true }));
    },
    value,
  );
}

async function previewState(page) {
  return page.evaluate(() => {
    const node = document.getElementById("collage-preview");
    if (!node) return null;
    return {
      cells: node.getAttribute("data-cells"),
      columns: node.getAttribute("data-columns"),
      rows: node.getAttribute("data-rows"),
      gutter: node.getAttribute("data-gutter"),
      padding: node.getAttribute("data-padding"),
      width: node.getAttribute("data-width"),
      height: node.getAttribute("data-height"),
      renderedCells: node.querySelectorAll(".collage-preview-cell").length,
    };
  });
}

export async function runCollageFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Seed five distinct local PNGs through the 素材库 import input.
  await page.setInputFiles(
    "#media-import-input",
    FILES.map(({ name, mimeType, buffer }) => ({ name, mimeType, buffer })),
  );
  await waitForText(page, "#media-status", "已导入 5 张素材");

  await page.click("#btn-open-collage");
  await page.waitForSelector("#collage-panel", { timeout: 10_000 });
  await page.waitForFunction(
    (ids) => ids.every((id) => Boolean(document.querySelector(`[data-collage-asset="${id}"]`))),
    FILES.map((file) => file.id),
    { timeout: 20_000 },
  );

  await page.click("#collage-preset-grid-3x3");
  for (const file of FILES) {
    await page.click(`[data-collage-asset="${file.id}"]`);
  }

  await page.waitForFunction(
    () => document.getElementById("collage-preview")?.getAttribute("data-cells") === "5",
    undefined,
    { timeout: 20_000 },
  );
  let preview = await previewState(page);
  if (!preview) {
    problems.push("collage preview is missing after selecting five images");
    return { collageSaved: 0 };
  }
  for (const [key, expected] of [
    ["columns", "3"],
    ["rows", "2"],
    ["cells", "5"],
    ["width", "1080"],
    ["height", "1440"],
  ]) {
    if (preview[key] !== expected) {
      problems.push(`collage preview ${key} is ${preview[key]}, expected ${expected}`);
    }
  }
  if (preview.renderedCells !== 5) {
    problems.push(`collage preview rendered ${preview.renderedCells} cells, expected 5`);
  }

  // Change the gutter and prove the preview re-renders at the new spacing.
  await setRange(page, "#collage-gutter", String(GUTTER));
  await page.waitForFunction(
    (value) => document.getElementById("collage-preview")?.getAttribute("data-gutter") === value,
    String(GUTTER),
    { timeout: 20_000 },
  );
  preview = await previewState(page);
  if (preview?.cells !== "5" || preview?.columns !== "3" || preview?.rows !== "2") {
    problems.push(`collage grid changed after gutter edit: ${JSON.stringify(preview)}`);
  }
  await waitForText(page, "label[for=collage-gutter] .collage-control-label", `间距 ${GUTTER}px`);

  // Intercept the export anchor so the emitted PNG can be inspected in-page.
  await page.evaluate(() => {
    window.__collageExport = null;
    const original = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click() {
      if (this.download && this.href.startsWith("data:image/png")) {
        window.__collageExport = { href: this.href, download: this.download };
        return;
      }
      return original.call(this);
    };
    window.__collageRestoreAnchor = () => {
      HTMLAnchorElement.prototype.click = original;
    };
  });
  await page.click("#btn-collage-export");
  await page.waitForFunction(() => Boolean(window.__collageExport), undefined, { timeout: 30_000 });
  const exported = await page.evaluate(() => {
    const shot = window.__collageExport;
    if (!shot) return null;
    const binary = atob(shot.href.split(",")[1].slice(0, 64));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    return { download: shot.download, width, height };
  });
  await page.evaluate(() => window.__collageRestoreAnchor?.());
  if (!exported) {
    problems.push("collage export never produced a PNG data URL");
  } else {
    if (exported.download !== "collage-grid-3x3-1080x1440.png") {
      problems.push(`collage export filename is ${exported.download}`);
    }
    if (exported.width !== 1080 || exported.height !== 1440) {
      problems.push(`collage export PNG is ${exported.width}×${exported.height}, expected 1080×1440`);
    }
  }
  await waitForText(page, "#collage-status", "已导出 PNG");

  // Save into the 拼版 media folder and confirm the stored dimensions + folder.
  await page.click("#btn-collage-save");
  await waitForText(page, "#collage-status", "已保存到素材库");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForFunction(() => {
    const dims = [...document.querySelectorAll("#media-grid .media-dims")].map(
      (node) => node.textContent || "",
    );
    const names = [...document.querySelectorAll("#media-grid .media-name")].map(
      (node) => node.textContent || "",
    );
    return (
      dims.some((text) => text.includes("1080×1440")) &&
      names.some((name) => name.startsWith("collage-grid-3x3-1080x1440"))
    );
  }, undefined, { timeout: 20_000 });

  await page.fill("#media-folder-filter", "拼版");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll("#media-grid .media-name")].some((node) =>
        (node.textContent || "").startsWith("collage-grid-3x3-1080x1440"),
      ),
    undefined,
    { timeout: 20_000 },
  );
  await page.fill("#media-folder-filter", "");

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:collage-render", "studio:collage-save"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`collage flow invoked ${channel}`);
  }

  await page.click("#btn-collage-close");
  await page.waitForFunction(() => !document.getElementById("collage-panel"), undefined, {
    timeout: 10_000,
  });
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );

  return { collageSaved: 1 };
}
