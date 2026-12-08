// 链接追踪 smoke: enable a per-platform UTM preset, see the before/after link
// preview, copy the X text with the tagged link while the editor stays
// byte-identical, then disable tracking and confirm the preview drops the params.
const UTM_TITLE = "UTM 追踪测试";
const UTM_BODY = "# UTM 追踪测试\n\n正文里的链接：[文档](https://example.com/a?ref=1#top)";
const UTM_CAMPAIGN = "秋季新品";
const UTM_CAMPAIGN_2 = "winter-sale";
const UTM_TERM = "e2e-term";
const UTM_CONTENT = "e2e-content";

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

export async function runUtmFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const priorDraftId = await selectedDraftId(page);

  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.fill("#draft-title", UTM_TITLE);
  await page.fill("#draft-editor", UTM_BODY);
  await waitForValue(page, "#draft-editor", UTM_BODY);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // --- enable tracking for X and save the campaign preset
  await page.selectOption("#utm-platform", "x");
  if (!(await page.isChecked("#utm-enabled"))) await page.check("#utm-enabled");
  await page.fill("#utm-source", "x");
  await page.fill("#utm-medium", "social");
  await page.fill("#utm-campaign", UTM_CAMPAIGN);
  await page.fill("#utm-term", UTM_TERM);
  await page.fill("#utm-content", UTM_CONTENT);
  await page.click("#btn-utm-save");
  await waitForText(page, "#utm-status", "已保存");

  // --- before/after preview carries the tagged link
  await page.click("#btn-utm-preview");
  await page.waitForFunction(
    () => {
      const node = document.getElementById("utm-preview");
      return Boolean(node) && node.textContent.includes("utm_source=x");
    },
    undefined,
    { timeout: 10_000 },
  );
  const preview = await page.textContent("#utm-preview");
  if (!preview.includes("utm_campaign=")) problems.push(`UTM preview missing utm_campaign: ${preview}`);
  if (!preview.includes(`utm_term=${UTM_TERM}`)) problems.push(`UTM preview missing utm_term: ${preview}`);
  if (!preview.includes(`utm_content=${UTM_CONTENT}`)) problems.push(`UTM preview missing utm_content: ${preview}`);
  if (!preview.includes("ref=1")) problems.push(`UTM preview dropped ref=1: ${preview}`);
  if (!preview.includes("#top")) problems.push(`UTM preview dropped the #top fragment: ${preview}`);
  const before = await page.getAttribute("#utm-preview li[data-before]", "data-before").catch(() => null);
  if (!before || !before.includes("ref=1")) problems.push(`UTM preview before value is wrong: ${String(before)}`);

  // --- X copy payload carries the tags and the editor text is untouched
  const editorBefore = await page.inputValue("#draft-editor");
  await page.click("#btn-copy-tweet");
  await page.waitForFunction(
    () => {
      const node = document.getElementById("tweet-status");
      return Boolean(node) && node.getAttribute("data-tone") === "ok";
    },
    undefined,
    { timeout: 15_000 },
  );
  let copied = "";
  for (let attempt = 0; attempt < 100; attempt += 1) {
    copied = await app.evaluate(({ clipboard }) => clipboard.readText());
    if (copied.includes("utm_source")) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!copied.includes("utm_source=x")) problems.push(`X copy missing utm_source=x: ${copied}`);
  if (!copied.includes("utm_campaign=")) problems.push(`X copy missing utm_campaign: ${copied}`);
  if (!copied.includes(encodeURIComponent(UTM_CAMPAIGN))) {
    problems.push(`X copy did not percent-encode the CJK campaign: ${copied}`);
  }
  const editorAfter = await page.inputValue("#draft-editor");
  if (editorAfter !== editorBefore) problems.push("X copy mutated the editor text");

  // --- edit the campaign and re-save: term/content must survive the round-trip
  await page.fill("#utm-campaign", UTM_CAMPAIGN_2);
  await page.click("#btn-utm-save");
  await waitForText(page, "#utm-status", "已保存");
  await page.click("#btn-utm-preview");
  await page.waitForFunction(
    () => {
      const node = document.getElementById("utm-preview");
      return Boolean(node) && node.textContent.includes("utm_term=");
    },
    undefined,
    { timeout: 10_000 },
  );
  const resaved = await page.textContent("#utm-preview");
  if (!resaved.includes(`utm_term=${UTM_TERM}`)) {
    problems.push(`re-saved preview lost utm_term: ${resaved}`);
  }
  if (!resaved.includes(`utm_content=${UTM_CONTENT}`)) {
    problems.push(`re-saved preview lost utm_content: ${resaved}`);
  }
  if (!resaved.includes(`utm_campaign=${UTM_CAMPAIGN_2}`)) {
    problems.push(`re-saved preview lost the new campaign: ${resaved}`);
  }

  // --- disabling tracking removes the params from the next preview
  await page.uncheck("#utm-enabled");
  await page.click("#btn-utm-save");
  await waitForText(page, "#utm-status", "已保存");
  await page.click("#btn-utm-preview");
  await page.waitForFunction(
    () => {
      const node = document.getElementById("utm-preview");
      return Boolean(node) && node.textContent.includes("未启用");
    },
    undefined,
    { timeout: 10_000 },
  );
  const disabledPreview = await page.textContent("#utm-preview");
  if (disabledPreview.includes("utm_")) {
    problems.push(`disabled preview still shows UTM params: ${disabledPreview}`);
  }

  if (priorDraftId) await selectDraftById(page, priorDraftId);
}
