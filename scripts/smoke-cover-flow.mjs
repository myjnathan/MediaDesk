// WeChat cover composer E2E (EXP-014): open a seeded draft, open 封面, type a
// title, pick the 素材库 fixture, drag the focal point left, then generate the
// paired 2.35:1 + 1:1 previews and save both PNGs to the media library. The
// flow also proves no Draft-First push channel is ever invoked.
import crypto from "node:crypto";

const FIXTURE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FIXTURE_ID = crypto
  .createHash("sha256")
  .update(Buffer.from(FIXTURE_BASE64, "base64"))
  .digest("hex");
const TITLE = "封面合成测试标题";
const FOCUS_X = "0.2";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];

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

export async function runCoverFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-item.selected .draft-select", {
    timeout: 10_000,
  });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Open the 封面 composer from the editor toolbar.
  await page.click("#btn-open-cover");
  await page.waitForSelector("#cover-panel", { timeout: 10_000 });

  await page.fill("#cover-title", TITLE);
  await page.waitForFunction(
    (id) => Boolean(document.querySelector(`#cover-base-image option[value="${id}"]`)),
    FIXTURE_ID,
    { timeout: 10_000 },
  );
  await page.selectOption("#cover-base-image", FIXTURE_ID);
  await setRange(page, "#cover-focus-x", FOCUS_X);
  await waitForText(page, "label[for=cover-focus-x] .cover-control-label", "20%");

  await page.click("#btn-cover-render");
  await page.waitForSelector("#cover-preview-hero", { timeout: 20_000 });
  await page.waitForSelector("#cover-preview-square", { timeout: 20_000 });

  for (const [ratio, width, height] of [
    ["hero", "1080", "460"],
    ["square", "1080", "1080"],
  ]) {
    const actual = await page.evaluate((target) => {
      const node = document.getElementById(`cover-preview-${target}`);
      return node
        ? {
            width: node.getAttribute("data-width"),
            height: node.getAttribute("data-height"),
            focusX: node.getAttribute("data-focus-x"),
          }
        : null;
    }, ratio);
    if (!actual) {
      problems.push(`cover ${ratio} preview is missing`);
      continue;
    }
    if (actual.width !== width || actual.height !== height) {
      problems.push(
        `cover ${ratio} preview is ${actual.width}×${actual.height}, expected ${width}×${height}`,
      );
    }
    if (actual.focusX !== FOCUS_X) {
      problems.push(`cover ${ratio} preview focus is ${actual.focusX}, expected ${FOCUS_X}`);
    }
  }

  // Save both ratios into the media library and confirm the exact pixel sizes.
  await page.click("#btn-cover-save");
  await waitForText(page, "#cover-status", "已保存到素材库");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForFunction(() => {
    const dims = [...document.querySelectorAll("#media-grid .media-dims")].map(
      (node) => node.textContent || "",
    );
    return dims.some((text) => text.includes("1080×460")) && dims.some((text) => text.includes("1080×1080"));
  }, undefined, { timeout: 20_000 });
  const names = await page.evaluate(() =>
    [...document.querySelectorAll("#media-grid .media-name")].map((node) => node.textContent || ""),
  );
  for (const prefix of ["wechat-cover-hero-1080x460", "wechat-cover-square-1080x1080"]) {
    if (!names.some((name) => name.startsWith(prefix))) {
      problems.push(`media library is missing saved cover ${prefix}`);
    }
  }

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:cover-render", "studio:cover-save"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (usedChannels.includes(channel)) problems.push(`cover flow invoked ${channel}`);
  }

  await page.click("#btn-cover-close");
  await page.waitForFunction(() => !document.getElementById("cover-panel"), undefined, {
    timeout: 10_000,
  });
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );

  return { coverCardsSaved: 2 };
}
