// WeChat 互动组件 E2E (EXP-022): seed two distinct PNGs, add a 2-slide
// 滑动图集 and a 点击展开 to the composer, prove the reveal starts hidden and
// expands on click, switch panes and drafts and back to confirm per-draft
// persistence, then check the copied WeChat source carries begin="click"
// SMIL and zero <script>. No Draft-First push or schedule write may run.
import crypto from "node:crypto";

const FIXTURE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];
const DRAFT_TITLE = "E2E 互动组件草稿";
const DRAFT_BODY = "# 互动组件正文\n\n用于滑动图集与点击展开的排版测试。";

function pngAt(width, height) {
  const bytes = Buffer.from(FIXTURE_BASE64, "base64");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

const FILES = [211, 212].map((size, index) => {
  const buffer = pngAt(size, size);
  const id = crypto.createHash("sha256").update(buffer).digest("hex");
  return { id, name: `interactive-fixture-${index + 1}.png`, mimeType: "image/png", buffer };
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

async function waitForOutput(page, needle, timeoutMs = 20_000) {
  try {
    await page.waitForFunction(
      (text) => (document.getElementById("wechat-output")?.value || "").includes(text),
      needle,
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.inputValue("#wechat-output").catch(() => "<missing>");
    throw new Error(`wechat output never contained "${needle}"; actual: "${actual.slice(0, 240)}"`);
  }
}

function selectedDraftId(page) {
  return page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
}

export async function runInteractiveFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  await page.waitForSelector("#interactive-panel", { timeout: 10_000 });

  const priorDraftId = await selectedDraftId(page);
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Clear any leftover media filters, then create a draft to own the blocks.
  await page.evaluate(() => {
    for (const id of ["media-folder-filter", "media-tag-filter", "media-search"]) {
      const node = document.getElementById(id);
      if (node instanceof HTMLInputElement && node.value) {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
        setter.call(node, "");
        node.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
  });
  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  const draftId = await selectedDraftId(page);
  if (!draftId) {
    problems.push("interactive flow could not select the new draft");
    return { interactiveBlocks: 0 };
  }
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", DRAFT_BODY);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // Seed two distinct local PNGs and pick them in the 互动组件 asset list.
  await page.setInputFiles(
    "#media-import-input",
    FILES.map(({ name, mimeType, buffer }) => ({ name, mimeType, buffer })),
  );
  await waitForText(page, "#media-status", "已导入 2 张素材");
  for (const file of FILES) {
    await page.waitForSelector(`[data-interactive-asset="${file.id}"]`, { timeout: 20_000 });
    await page.click(`[data-interactive-asset="${file.id}"]`);
  }
  await page.waitForFunction(
    () => document.querySelectorAll("#interactive-asset-list .interactive-asset.selected").length === 2,
    undefined,
    { timeout: 10_000 },
  );

  await page.click("#btn-interactive-add");
  await waitForText(page, "#interactive-status", "已添加互动组件");
  await page.waitForFunction(
    () =>
      document.querySelectorAll(
        '#interactive-preview [data-interactive="slide-gallery"] .interactive-preview-slide',
      ).length === 2,
    undefined,
    { timeout: 20_000 },
  );

  await page.selectOption("#interactive-kind", "reveal");
  await page.waitForSelector("#interactive-title", { timeout: 10_000 });
  await page.fill("#interactive-title", "点击展开完整清单");
  await page.fill("#interactive-body", "隐藏的正文内容，点击后显示。");
  await page.click("#btn-interactive-add");
  await page.waitForFunction(
    () => document.querySelectorAll("#interactive-preview .interactive-preview-block").length === 2,
    undefined,
    { timeout: 20_000 },
  );

  // The reveal body starts hidden; clicking the header flips aria-expanded.
  const reveal = await page.evaluate(() => {
    const header = document.querySelector("[data-interactive-reveal]");
    if (!header) return null;
    const body = header.parentElement?.querySelector(".interactive-preview-body");
    return {
      expanded: header.getAttribute("aria-expanded"),
      hidden: body ? body.hasAttribute("hidden") : null,
    };
  });
  if (!reveal) {
    problems.push("interactive preview is missing the click-reveal header");
  } else {
    if (reveal.expanded !== "false") problems.push(`reveal aria-expanded is ${reveal.expanded}, expected false`);
    if (reveal.hidden !== true) problems.push("reveal body did not start hidden");
    await page.click("[data-interactive-reveal]");
    await page.waitForFunction(
      () => {
        const header = document.querySelector("[data-interactive-reveal]");
        const body = header?.parentElement?.querySelector(".interactive-preview-body");
        return (
          header?.getAttribute("aria-expanded") === "true" &&
          Boolean(body) &&
          !body.hasAttribute("hidden")
        );
      },
      undefined,
      { timeout: 10_000 },
    );
  }

  await waitForOutput(page, 'data-interactive="slide-gallery"');
  await waitForOutput(page, 'begin="click"');

  // Switch panes and back: the composer state survives without a reload.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  const paneBlocks = await page.locator("#interactive-preview .interactive-preview-block").count();
  if (paneBlocks !== 2) problems.push(`pane switch lost interactive blocks (${paneBlocks}/2)`);

  // Switch drafts and back: blocks reload from the StorageDriver.
  if (priorDraftId && priorDraftId !== draftId) {
    await page.click(`#draft-list .draft-select[data-draft-id="${priorDraftId}"]`);
    await page.waitForFunction(
      (id) =>
        document
          .querySelector("#draft-list .draft-item.selected .draft-select")
          ?.getAttribute("data-draft-id") === id,
      priorDraftId,
      { timeout: 10_000 },
    );
    await page.waitForFunction(
      () => (document.getElementById("interactive-preview")?.textContent || "").includes("尚未添加互动组件"),
      undefined,
      { timeout: 20_000 },
    );
    await page.click(`#draft-list .draft-select[data-draft-id="${draftId}"]`);
    await page.waitForFunction(
      (id) =>
        document
          .querySelector("#draft-list .draft-item.selected .draft-select")
          ?.getAttribute("data-draft-id") === id,
      draftId,
      { timeout: 10_000 },
    );
    await page.waitForFunction(
      () =>
        document.querySelectorAll(
          '#interactive-preview [data-interactive="slide-gallery"] .interactive-preview-slide',
        ).length === 2 && Boolean(document.querySelector("[data-interactive-reveal]")),
      undefined,
      { timeout: 20_000 },
    );
    await waitForOutput(page, 'begin="click"');
  }

  await page.click("#btn-copy-wechat");
  await page.waitForTimeout(250);
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  if (!copied.includes('begin="click"')) {
    problems.push("copied WeChat source is missing begin=\"click\" SMIL");
  }
  if (copied.includes("<script")) problems.push("copied WeChat source contains a <script> tag");
  if ((copied.match(/<img\b/g) ?? []).length < 2) {
    problems.push("copied WeChat source is missing the gallery images");
  }
  if (copied.includes(":root {")) {
    problems.push("copied WeChat source leaks a bare :root block as visible text");
  }
  if (copied.includes("var(--studio-")) {
    problems.push("copied WeChat source contains unresolved theme variables");
  }
  const interactiveStart = copied.indexOf('class="wechat-interactive');
  const interactiveSection = interactiveStart >= 0 ? copied.slice(interactiveStart) : "";
  if (!/fill="#[0-9a-fA-F]{3,8}"/.test(interactiveSection)) {
    problems.push("copied WeChat interactive markup is missing concrete theme colors");
  }

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:wechat-interactive", "studio:wechat-theme"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`interactive flow invoked ${channel}`);
  }

  return { interactiveBlocks: 1 };
}
