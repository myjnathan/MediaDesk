// Selection-based quote card E2E (EXP-008): select a sentence in the draft
// editor, generate a 9:16 centered card with attribution, then save it to the
// local 素材库 and prove the PNG shows up there without any Draft-First push.
const DRAFT_TITLE = "金句卡片草稿";
const SENTENCE = "保持热爱，奔赴山海。";
const DRAFT_BODY = `前言。\n${SENTENCE}\n后记。`;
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

async function pushIndices(app) {
  return app.evaluate(
    () =>
      (globalThis.__mediadeskIpcCalls ?? []).flatMap((channel, index) =>
        ["studio:push-drafts", "studio:push-drafts-batch"].includes(channel) ? [index] : [],
      ),
  );
}

export async function runQuoteCardFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const priorDraftId = await page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
  const pushesBefore = await pushIndices(app);
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Seed a draft that contains a quotable sentence.
  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", DRAFT_BODY);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    DRAFT_BODY,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // Select just the sentence, then open the quote card panel.
  await page.evaluate((sentence) => {
    const node = document.getElementById("draft-editor");
    if (!(node instanceof HTMLTextAreaElement)) throw new Error("draft editor missing");
    const start = node.value.indexOf(sentence);
    node.focus();
    node.setSelectionRange(start, start + sentence.length);
  }, SENTENCE);
  await page.click("#btn-quote-card");
  await page.waitForSelector("#quote-card-panel", { timeout: 10_000 });
  await waitForText(page, "#quote-card-text", SENTENCE);
  await waitForText(page, "#quote-card-preview-size", "1080×1080");

  // 9:16, centered, with an author line.
  await page.click("#quote-card-ratio-story");
  await waitForText(page, "#quote-card-preview-size", "1080×1920");
  await page.click("#quote-card-align-center");
  await page.fill("#quote-card-author", "测试作者");
  await waitForText(page, "#quote-card-preview-attribution", "测试作者");
  const ratio = await page.getAttribute("#quote-card-preview", "data-ratio");
  if (ratio !== "story") problems.push(`quote preview data-ratio is not story: ${ratio}`);
  const align = await page.getAttribute("#quote-card-preview", "data-align");
  if (align !== "center") problems.push(`quote preview data-align is not center: ${align}`);

  // Save to the local material library; the drawer should show the PNG.
  await page.click("#btn-quote-card-save");
  await waitForText(page, "#quote-card-status", "已保存到素材库");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll("#media-grid .media-name")].some((node) =>
        (node.textContent || "").startsWith("quote-story-"),
      ),
    undefined,
    { timeout: 10_000 },
  );
  const tileName = await page.evaluate(() => {
    const node = [...document.querySelectorAll("#media-grid .media-name")].find((item) =>
      (item.textContent || "").startsWith("quote-story-"),
    );
    return node?.textContent ?? "";
  });
  if (!/^quote-story-1080x1920\.png$/.test(tileName.trim())) {
    problems.push(`saved quote tile has an unexpected name: ${tileName}`);
  }

  // Draft-First invariant: a quote card save never pushes or schedules.
  const pushesAfter = await pushIndices(app);
  if (pushesAfter.join(",") !== pushesBefore.join(",")) {
    problems.push("quote card save must never trigger a draft push");
  }
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:quote-card-render", "studio:quote-card-save"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (usedChannels.includes(channel)) problems.push(`quote card flow invoked ${channel}`);
  }

  await page.click("#btn-quote-card-close");
  await page.waitForFunction(() => !document.getElementById("quote-card-panel"), undefined, {
    timeout: 10_000,
  });

  // Restore the drawer to closed so later flows can open it themselves.
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );

  if (priorDraftId) {
    await page.evaluate((id) => {
      const button = document.querySelector(`#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`);
      if (button instanceof HTMLElement) button.click();
    }, priorDraftId);
  }

  return { quoteCardsSaved: 1 };
}
