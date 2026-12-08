// Screenshot 截图样机 E2E (EXP-020): seed one 2560×1600 PNG into the 素材库,
// open the mockup composer, frame it in a browser window on the X 链接卡 canvas
// with a token gradient, type a URL + caption, assert the traffic-light chrome,
// URL pill, image and framed caption land at the computed geometry, then export
// and save a PNG whose stored pixels match the canvas. Saving the same settings
// again must reuse the content-addressed 截图样机 entry (no duplicate), and no
// Draft-First push or schedule channel may run.
import crypto from "node:crypto";

const FIXTURE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];
const CANVAS_WIDTH = 1200;
const CANVAS_HEIGHT = 628;
const SCREEN = { x: 77, y: 131, width: 1046, height: 420 };
const CAPTION_Y = 536;
const FILE_NAME = "mockup-browser-link-1200x628.png";

function pngAt(width, height) {
  const bytes = Buffer.from(FIXTURE_BASE64, "base64");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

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

async function previewState(page) {
  return page.evaluate(() => {
    const node = document.getElementById("mockup-preview");
    if (!node) return null;
    const figure = node.getBoundingClientRect();
    const caption = node.querySelector("figcaption.mockup-caption");
    const captionRect = caption?.getBoundingClientRect() ?? null;
    const image = node.querySelector(".mockup-screen img");
    return {
      frame: node.getAttribute("data-frame"),
      canvas: node.getAttribute("data-canvas"),
      background: node.getAttribute("data-background"),
      width: node.getAttribute("data-width"),
      height: node.getAttribute("data-height"),
      screenX: node.getAttribute("data-screen-x"),
      screenY: node.getAttribute("data-screen-y"),
      screenWidth: node.getAttribute("data-screen-width"),
      screenHeight: node.getAttribute("data-screen-height"),
      captionY: node.getAttribute("data-caption-y"),
      hasCaption: node.getAttribute("data-has-caption"),
      chrome: Boolean(node.querySelector(".mockup-chrome--browser")),
      dots: node.querySelectorAll(".mockup-chrome--browser .mockup-dot").length,
      url: node.querySelector(".mockup-url-pill")?.textContent || "",
      imageSrc: (image?.getAttribute("src") || "").slice(0, 22),
      imageRect: image ? image.getBoundingClientRect().toJSON() : null,
      captionText: caption?.textContent || "",
      captionTopPercent:
        captionRect && figure.height > 0
          ? ((captionRect.top - figure.top) / figure.height) * 100
          : null,
      gradient: Boolean(node.querySelector(".mockup-bg--gradient")),
    };
  });
}

function check(problems, condition, message) {
  if (!condition) problems.push(message);
}

export async function runMockupFlow({ page, app, problems }) {
  const buffer = pngAt(2560, 1600);
  const assetId = crypto.createHash("sha256").update(buffer).digest("hex");
  const file = { id: assetId, name: "mockup-shot-2560.png", mimeType: "image/png", buffer };

  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  await page.setInputFiles("#media-import-input", [file]);
  await waitForText(page, "#media-status", "已导入 1 张素材");

  await page.click("#btn-open-mockup");
  await page.waitForSelector("#mockup-panel", { timeout: 10_000 });
  await page.waitForSelector(`[data-mockup-asset="${assetId}"]`, { timeout: 20_000 });
  await page.click(`[data-mockup-asset="${assetId}"]`);
  await page.waitForSelector("#mockup-preview", { timeout: 20_000 });

  await page.selectOption("#mockup-frame", "browser");
  await page.selectOption("#mockup-canvas", "link");
  await page.selectOption("#mockup-background", "gradient");
  await page.fill("#mockup-url", "example.com");
  await page.fill("#mockup-caption", "示例图注");

  await page.waitForFunction(
    (width) => document.getElementById("mockup-preview")?.getAttribute("data-screen-width") === width,
    String(SCREEN.width),
    { timeout: 30_000 },
  );

  const preview = await previewState(page);
  if (!preview) {
    problems.push("mockup preview did not render after selecting a 素材库 image");
    return { mockupSaved: 0 };
  }
  check(problems, preview.frame === "browser", `mockup frame is ${preview.frame}`);
  check(problems, preview.canvas === "link", `mockup canvas is ${preview.canvas}`);
  check(problems, preview.background === "gradient", `mockup background is ${preview.background}`);
  check(problems, preview.width === String(CANVAS_WIDTH), `mockup width is ${preview.width}`);
  check(problems, preview.height === String(CANVAS_HEIGHT), `mockup height is ${preview.height}`);
  check(problems, preview.screenX === String(SCREEN.x), `screen x is ${preview.screenX}`);
  check(problems, preview.screenY === String(SCREEN.y), `screen y is ${preview.screenY}`);
  check(problems, preview.screenWidth === String(SCREEN.width), `screen width is ${preview.screenWidth}`);
  check(problems, preview.screenHeight === String(SCREEN.height), `screen height is ${preview.screenHeight}`);
  check(problems, preview.captionY === String(CAPTION_Y), `caption y is ${preview.captionY}`);
  check(problems, preview.hasCaption === "true", "mockup preview reports no caption");
  check(problems, preview.chrome, "browser traffic-light chrome is missing");
  check(problems, preview.dots === 3, `browser chrome shows ${preview.dots} traffic lights`);
  check(problems, preview.url === "example.com", `URL pill reads "${preview.url}"`);
  check(problems, preview.imageSrc === "data:image/png;base64,", "screen image is not the 素材库 PNG");
  check(problems, preview.gradient, "gradient background layer is missing");
  check(problems, preview.captionText === "示例图注", `caption reads "${preview.captionText}"`);
  check(
    problems,
    preview.captionTopPercent !== null && Math.abs(preview.captionTopPercent - (CAPTION_Y / CANVAS_HEIGHT) * 100) < 2,
    `caption sits at ${preview.captionTopPercent}% instead of the framed ${CAPTION_Y}px`,
  );
  check(
    problems,
    preview.imageRect !== null &&
      preview.imageRect.width > 0 &&
      preview.imageRect.height > 0,
    "screen image has no laid-out box",
  );

  // Export the PNG and verify its pixel dimensions from the emitted data URL.
  await page.evaluate(() => {
    window.__mockupExport = null;
    const original = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function click() {
      if (this.download && this.href.startsWith("data:image/png")) {
        window.__mockupExport = { href: this.href, download: this.download };
        return;
      }
      return original.call(this);
    };
    window.__mockupRestoreAnchor = () => {
      HTMLAnchorElement.prototype.click = original;
    };
  });
  await page.click("#btn-mockup-export");
  await page.waitForFunction(() => Boolean(window.__mockupExport), undefined, { timeout: 30_000 });
  const exported = await page.evaluate(() => {
    const shot = window.__mockupExport;
    if (!shot) return null;
    const binary = atob(shot.href.split(",")[1].slice(0, 64));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const width = ((bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19]) >>> 0;
    const height = ((bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23]) >>> 0;
    return { download: shot.download, width, height };
  });
  await page.evaluate(() => window.__mockupRestoreAnchor?.());
  if (!exported) {
    problems.push("mockup export never produced a PNG data URL");
  } else {
    check(problems, exported.download === FILE_NAME, `mockup export filename is ${exported.download}`);
    check(
      problems,
      exported.width === CANVAS_WIDTH && exported.height === CANVAS_HEIGHT,
      `mockup export PNG is ${exported.width}×${exported.height}, expected ${CANVAS_WIDTH}×${CANVAS_HEIGHT}`,
    );
  }
  await waitForText(page, "#mockup-status", "已导出 PNG");

  // Save into 截图样机 and confirm the stored PNG's real dimensions + folder.
  await page.click("#btn-mockup-save");
  await waitForText(page, "#mockup-status", "已保存到素材库", 30_000);
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#media-folder-filter", "截图样机");
  await page.waitForFunction(
    (name) =>
      [...document.querySelectorAll("#media-grid .media-name")].some(
        (node) => (node.textContent || "").startsWith(name),
      ),
    FILE_NAME.replace(/\.png$/u, ""),
    { timeout: 20_000 },
  );
  const stored = await page.evaluate(() => {
    const row = [...document.querySelectorAll("#media-grid .media-name")].find((node) =>
      (node.textContent || "").startsWith("mockup-browser-link-1200x628"),
    );
    const tile = row?.closest("li.media-tile");
    return tile?.querySelector(".media-dims")?.textContent || "";
  });
  check(problems, stored.includes(`${CANVAS_WIDTH}×${CANVAS_HEIGHT}`), `stored mockup dims are "${stored}"`);

  // Saving the same settings again must reuse the content-hash entry.
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );
  await page.click("#btn-mockup-save");
  await waitForText(page, "#mockup-status", "已去重", 30_000);
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#media-folder-filter", "截图样机");
  const copies = await page.evaluate(() => {
    const names = [...document.querySelectorAll("#media-grid .media-name")].map(
      (node) => node.textContent || "",
    );
    return names.filter((name) => name.startsWith("mockup-browser-link-1200x628")).length;
  });
  check(problems, copies === 1, `saving the same mockup twice stored ${copies} copies`);
  await page.fill("#media-folder-filter", "");

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:mockup-render", "studio:mockup-save"]) {
    check(problems, usedChannels.includes(channel), `E2E never invoked ${channel}`);
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    check(problems, !usedChannels.includes(channel), `mockup flow invoked ${channel}`);
  }

  await page.click("#btn-mockup-close");
  await page.waitForFunction(() => !document.getElementById("mockup-panel"), undefined, {
    timeout: 10_000,
  });
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );

  return { mockupSaved: 1 };
}
