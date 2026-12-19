// Local image material library E2E: import a real PNG into the Workshop drawer,
// check tile metadata, tag + search filtering, click-to-insert at the caret,
// keep the library across a draft round-trip, and prove the in-use delete guard
// fails with a token-styled error without ever triggering a Draft-First push.
import crypto from "node:crypto";

const FIXTURE_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FIXTURE_BYTES = Buffer.from(FIXTURE_BASE64, "base64");
const FIXTURE_ID = crypto.createHash("sha256").update(FIXTURE_BYTES).digest("hex");
const ALT = "fixture";
const IMAGE = `![${ALT}](asset://${FIXTURE_ID})`;
const DRAFT_BODY = "开头\n结尾";

async function waitForText(page, selector, needle, timeoutMs = 10_000) {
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

async function selectedDraftId(page) {
  return page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
}

async function selectDraftByTitle(page, title) {
  await page.evaluate((value) => {
    const buttons = [...document.querySelectorAll("#draft-list .draft-select")];
    const target = buttons.find((button) => (button.textContent || "").trim() === value);
    if (target instanceof HTMLElement) target.click();
  }, title);
  await page.waitForFunction(
    (value) => {
      const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
      return button instanceof HTMLElement && (button.textContent || "").trim() === value;
    },
    title,
    { timeout: 10_000 },
  );
}

async function pushCallCount(app) {
  return app.evaluate(
    () => (globalThis.__mediadeskIpcCalls ?? []).filter((channel) => channel === "studio:push-drafts").length,
  );
}

export async function runMediaLibraryFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  const priorDraftId = await selectedDraftId(page);
  const pushesBefore = await pushCallCount(app);

  // A dedicated draft so the saved asset reference cannot disturb later flows.
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.fill("#draft-title", "素材库草稿");
  await page.fill("#draft-editor", DRAFT_BODY);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    DRAFT_BODY,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // --- Open the library drawer from the tool rail and import the local PNG fixture
  await page.click("#btn-rail-media");
  await page.waitForFunction(() => document.getElementById("media-library-drawer")?.open === true, undefined, {
    timeout: 10_000,
  });
  for (const id of ["btn-media-import", "media-import-input", "media-search", "media-folder-filter", "media-tag-filter"]) {
    if ((await page.locator(`#${id}`).count()) === 0) problems.push(`media drawer is missing #${id}`);
  }
  await page.setInputFiles("#media-import-input", {
    name: "fixture.png",
    mimeType: "image/png",
    buffer: FIXTURE_BYTES,
  });
  await page.waitForSelector(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"]`, { timeout: 10_000 });
  await waitForText(page, "#media-status", "已导入");

  const dims = await page.textContent(`[data-asset-dims="${FIXTURE_ID}"]`);
  if (!dims.includes("1×1")) problems.push(`tile dimensions are not shown: ${dims}`);
  if (!dims.includes(`${FIXTURE_BYTES.length} B`)) problems.push(`tile byte size is not shown: ${dims}`);

  // --- Add a tag through the meta editor, then filter by it
  await page.click(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"] .media-thumb`);
  await page.waitForSelector("#media-tags-input", { timeout: 10_000 });
  await page.fill("#media-tags-input", "封面");
  await page.click("#btn-media-save-meta");
  await waitForText(page, "#media-status", "已保存素材信息");
  await page.waitForFunction(
    () => document.querySelector("#media-grid .media-tag")?.textContent === "封面",
    undefined,
    { timeout: 10_000 },
  );

  await page.fill("#media-tag-filter", "封面");
  await page.waitForFunction(
    () => document.querySelectorAll("#media-grid .media-tile").length === 1,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#media-search", "FIXT");
  await page.waitForFunction(
    () => document.querySelectorAll("#media-grid .media-tile").length === 1,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#media-search", "missing");
  await waitForText(page, ".media-drawer .empty-line", "暂无素材");
  await page.fill("#media-search", "");
  await page.fill("#media-tag-filter", "");
  await page.waitForSelector(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"]`, { timeout: 10_000 });

  // --- Click 插入: the asset ref lands exactly at the editor caret
  await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    if (node instanceof HTMLTextAreaElement) {
      node.focus();
      node.setSelectionRange(2, 2);
    }
  });
  await page.click(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"] [data-insert-asset="${FIXTURE_ID}"]`);
  const expectedBody = `开头${IMAGE}\n结尾`;
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    expectedBody,
    { timeout: 10_000 },
  );
  await waitForText(page, "#media-status", "已插入");
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.selectionStart === value,
    2 + IMAGE.length,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // Render the exact text produced by click-to-insert, including inline images.
  const card = await page.evaluate((markdown) => window.creatorhub.invoke("studio:render-card", {
    markdown, title: "素材库草稿", theme: "apple",
  }), expectedBody);
  if (!card.ok) throw new Error("Library photo preview failed: " + card.error.code);
  const photo = card.data.pages.find(view => view.html.includes(FIXTURE_BASE64));
  if (!photo?.pngDataUrl || !photo.html.includes("<img") ||
      !photo.html.includes("开头") || !photo.html.includes("结尾") ||
      card.data.pages.some(view => /asset:\/\/|file:\/\//.test(view.html))) {
    throw new Error("Library insertion lost the photo, exposed a path or dropped adjacent prose");
  }

  // --- Switching drafts and back keeps the library loaded
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  if ((await page.locator("#media-grid .media-tile").count()) !== 1) {
    problems.push("switching drafts cleared the media library");
  }
  await selectDraftByTitle(page, "素材库草稿");
  await page.waitForSelector(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"]`, { timeout: 10_000 });

  // --- Deleting an in-use asset is refused and never pushes a draft
  await page.click(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"] [data-delete-asset="${FIXTURE_ID}"]`);
  await page.waitForFunction(
    () => {
      const node = document.getElementById("media-status");
      return Boolean(node) && node.textContent.trim().length > 0 && node.getAttribute("data-tone") === "error";
    },
    undefined,
    { timeout: 10_000 },
  );
  const color = await page.evaluate(() => getComputedStyle(document.getElementById("media-status")).color);
  if (color !== "rgb(215, 0, 21)") {
    problems.push(`in-use delete error is not token-styled with --status-danger: ${color}`);
  }
  if ((await page.locator(`#media-grid .media-tile[data-asset-id="${FIXTURE_ID}"]`).count()) !== 1) {
    problems.push("in-use asset was removed despite the ASSET_IN_USE guard");
  }
  if ((await pushCallCount(app)) !== pushesBefore) {
    problems.push("media library actions must never trigger studio:push-drafts");
  }

  const priorText = await page.inputValue("#draft-editor");
  await page.click(`[data-preview-asset="${FIXTURE_ID}"]`);
  await page.waitForSelector("#card-preview img", { timeout: 10_000 });
  const edited = await page.inputValue("#draft-editor");
  if (edited.length !== priorText.length + IMAGE.length) problems.push("Asset preview replaced existing text");
  if ((await pushCallCount(app)) !== pushesBefore) problems.push("Asset preview pushed a draft");
  await page.click("#btn-rail-media");

  if (priorDraftId) {
    await page.evaluate((id) => {
      const button = document.querySelector(`#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`);
      if (button instanceof HTMLElement) button.click();
    }, priorDraftId);
  }

  await page.click("#btn-rail-export");
  await page.waitForSelector("#btn-export-zip", { timeout: 10_000 });

  return { assetInUseRefusals: 1 };
}
