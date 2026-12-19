// Per-platform copy variants smoke: over-limit copy blocks the Draft-First push
// with a token-styled error, 恢复主稿 restores the master text, a saved variant
// survives a draft round-trip, and the push transport carries the variant copy
// (never auto-published).
const MASTER_TITLE = "变体测试";
const MASTER_BODY = "# 变体测试\n\n主正文内容。";
const XHS_OVER = "中".repeat(11); // 22 weighted > xiaohongshu's 20 title ceiling
const VARIANT_TITLE = "视频号版本标题";
const VARIANT_BODY = "视频号版本正文内容。";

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

async function waitForValue(page, selector, expected, timeoutMs = 10_000) {
  await page.waitForFunction(
    ({ selector: target, expected: value }) => document.querySelector(target)?.value === value,
    { selector, expected },
    { timeout: timeoutMs },
  );
}

async function selectDraftByTitle(page, title) {
  await page.evaluate((value) => {
    const buttons = [...document.querySelectorAll("#draft-list .draft-select")];
    const target = buttons.find((button) => (button.textContent || "").trim() === value);
    if (target instanceof HTMLElement) target.click();
  }, title);
}

async function selectedDraftId(page) {
  return page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
}

async function selectDraftById(page, draftId) {
  await page.evaluate((id) => {
    const button = document.querySelector(`#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`);
    if (button instanceof HTMLElement) button.click();
  }, draftId);
  await page.waitForFunction(
    (id) => {
      const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
      return button instanceof HTMLElement && button.dataset.draftId === id;
    },
    draftId,
    { timeout: 10_000 },
  );
}

export async function runChannelVariantsFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  // Later flows (chat diff) assume the previously selected draft is still active.
  const priorDraftId = await selectedDraftId(page);

  // Seed a dedicated draft whose short master title still fits xiaohongshu.
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.fill("#draft-title", MASTER_TITLE);
  await page.fill("#draft-editor", MASTER_BODY);
  await waitForValue(page, "#draft-editor", MASTER_BODY);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  const pushCount = await app.evaluate(() => (globalThis.__mediadeskDraftPushes ?? []).length);

  // --- xiaohongshu: over-limit title blocks the Draft-First push
  await page.selectOption("#push-platform", "xiaohongshu");
  await waitForText(page, "#variant-title-count", "/ 20");
  await page.fill("#variant-title", XHS_OVER);
  await waitForText(page, "#variant-title-count", "剩余 -2");
  if (!(await page.isDisabled("#btn-push-drafts"))) {
    problems.push("over-limit xiaohongshu variant did not disable 推入草稿箱");
  }
  if ((await page.locator("#variant-error").count()) === 0) {
    problems.push("over-limit variant did not surface #variant-error");
  } else {
    const color = await page.evaluate(
      () => getComputedStyle(document.getElementById("variant-error")).color,
    );
    if (color !== "rgb(215, 0, 21)") {
      problems.push(`variant error is not token-styled with --status-danger: ${color}`);
    }
  }

  // --- 恢复主稿 puts back the exact master copy and unblocks the push
  await page.click("#btn-restore-master-variant");
  await waitForText(page, "#variant-status", "已恢复主稿");
  if ((await page.inputValue("#variant-title")) !== MASTER_TITLE) {
    problems.push("恢复主稿 did not restore the master title");
  }
  if ((await page.inputValue("#variant-body")) !== MASTER_BODY) {
    problems.push("恢复主稿 did not restore the master body");
  }
  if (await page.isDisabled("#btn-push-drafts")) {
    problems.push("恢复主稿 left 推入草稿箱 disabled");
  }

  // --- wechat-channels: a valid variant saves and survives a draft round-trip
  await page.selectOption("#push-platform", "wechat-channels");
  await waitForText(page, "#variant-title-count", "/ 30");
  await page.fill("#variant-title", VARIANT_TITLE);
  await page.fill("#variant-body", VARIANT_BODY);
  if (await page.isDisabled("#btn-save-variant")) {
    problems.push("valid wechat-channels variant left 保存版本 disabled");
  }
  await page.click("#btn-save-variant");
  await waitForText(page, "#variant-status", "已保存");

  // Create a second draft, then switch back: the saved variant must reload.
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.waitForFunction(
    (value) => document.getElementById("variant-title")?.value !== value,
    VARIANT_TITLE,
    { timeout: 10_000 },
  );
  await selectDraftByTitle(page, MASTER_TITLE);
  await waitForValue(page, "#variant-title", VARIANT_TITLE);
  await waitForValue(page, "#variant-body", VARIANT_BODY);

  // --- Draft-First push carries the variant copy and never auto-publishes
  await page.click("#btn-push-drafts");
  await page.waitForFunction(
    () => {
      const node = document.getElementById("push-status");
      return Boolean(node) && node.textContent.includes("未发布") && node.getAttribute("data-tone") === "ok";
    },
    undefined,
    { timeout: 15_000 },
  );
  const pushes = await app.evaluate(
    (offset) => (globalThis.__mediadeskDraftPushes ?? []).slice(offset),
    pushCount,
  );
  const last = pushes[pushes.length - 1];
  if (!last) {
    problems.push("variant push did not reach the E2E transport");
  } else {
    if (last.title !== VARIANT_TITLE) problems.push(`variant push title mismatch: ${JSON.stringify(last.title)}`);
    if (last.markdown !== VARIANT_BODY) problems.push(`variant push markdown mismatch: ${JSON.stringify(last.markdown)}`);
    if (last.platform !== "wechat-channels") problems.push(`variant push platform mismatch: ${JSON.stringify(last.platform)}`);
  }

  // Rejoin the master body while retaining the platform title, then change the master.
  await page.click("#reset-variant-body");
  await waitForValue(page, "#variant-body", MASTER_BODY);
  if (!(await page.isDisabled("#btn-push-drafts"))) problems.push("unsaved variant allowed push");
  await page.selectOption("#push-platform", "wechat-mp");
  await waitForValue(page, "#variant-title", MASTER_TITLE);
  await page.selectOption("#push-platform", "wechat-channels");
  await waitForValue(page, "#variant-title", VARIANT_TITLE);
  await waitForValue(page, "#variant-body", MASTER_BODY);
  await page.click("#btn-save-variant");
  await waitForText(page, "#variant-status", "已保存");
  const revised = "时间改为周五下午三点。";
  await page.fill("#draft-editor", revised);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");
  await waitForValue(page, "#variant-body", revised);
  await page.click("#btn-push-drafts");
  await page.waitForFunction(() => document.querySelector("#push-status")?.textContent.includes("未发布"),
    undefined, { timeout: 10_000 });
  const deliveries = await app.evaluate(async (offset) => {
    const until = Date.now() + 5000;
    while ((globalThis.__mediadeskDraftPushes ?? []).length < offset + 2 && Date.now() < until) {
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    return globalThis.__mediadeskDraftPushes ?? [];
  }, pushCount);
  const latest = deliveries.at(-1);
  if (deliveries.length !== pushCount + 2 || latest?.title !== VARIANT_TITLE ||
      latest?.markdown !== revised || latest?.platform !== "wechat-channels") {
    problems.push("title-only platform copy did not deliver revised master body");
  }

  // Drop the saved variant and hand the previously selected draft back to the
  // flows that run after this one.
  await page.click("#btn-restore-master-variant");
  await waitForText(page, "#variant-status", "已恢复主稿");
  if (priorDraftId) await selectDraftById(page, priorDraftId);
}
