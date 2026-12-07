// WeChat 链接转脚注 E2E (EXP-026): seed a draft with external links (two of
// them the same URL) and one mp.weixin.qq.com article link, enable 链接转脚注,
// and prove the live preview and #wechat-output carry superscript [n] markers
// plus a 引用链接 footer while the WeChat link stays a clickable anchor. 复制
// 公众号源码 must match the generated HTML, and the per-draft toggle survives
// switching drafts and back. No Draft-First push or schedule write may run.
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];
const DRAFT_TITLE = "E2E 链接脚注草稿";
const DRAFT_BODY = [
  "# 脚注示例",
  "",
  "第一处 [示例一](https://example.com/a) 与 [示例二](https://example.com/b)。",
  "",
  "重复 [示例一再现](https://example.com/a)。",
  "",
  "公众号 [站内文章](https://mp.weixin.qq.com/s/abc)。",
].join("\n");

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

async function selectDraft(page, draftId) {
  await page.click(`#draft-list .draft-select[data-draft-id="${draftId}"]`);
  await page.waitForFunction(
    (id) =>
      document
        .querySelector("#draft-list .draft-item.selected .draft-select")
        ?.getAttribute("data-draft-id") === id,
    draftId,
    { timeout: 10_000 },
  );
}

export async function runWechatFootnotesFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  await page.waitForSelector("#wechat-footnotes-toggle", { timeout: 10_000 });

  const priorDraftId = await selectedDraftId(page);
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  const footnoteDraftId = await selectedDraftId(page);
  if (!footnoteDraftId) {
    problems.push("footnote flow could not select the new draft");
    return;
  }
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", DRAFT_BODY);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  if (await page.isChecked("#wechat-footnotes-toggle")) {
    problems.push("footnote toggle defaulted on for a new draft");
  }

  await page.check("#wechat-footnotes-toggle");
  await page.waitForFunction(
    () => document.querySelectorAll("#wechat-preview sup.wechat-preview-footnote-ref").length >= 3,
    undefined,
    { timeout: 20_000 },
  );

  const preview = await page.evaluate(() => {
    const node = document.getElementById("wechat-preview");
    if (!node) return null;
    return {
      refs: [...node.querySelectorAll("sup.wechat-preview-footnote-ref")].map(
        (el) => el.textContent || "",
      ),
      list: node.querySelectorAll("#wechat-footnote-list .wechat-footnote-preview-item").length,
      text: node.textContent || "",
      anchor: Boolean(node.querySelector('a[href="https://mp.weixin.qq.com/s/abc"]')),
    };
  });
  if (!preview) {
    problems.push("WeChat preview container #wechat-preview is missing");
  } else {
    if (preview.refs[0] !== "[1]" || preview.refs[1] !== "[2]") {
      problems.push(`preview footnote refs are ${preview.refs.join(",")}, expected [1],[2]`);
    }
    if (!preview.refs.includes("[1]") || preview.refs.filter((ref) => ref === "[1]").length < 2) {
      problems.push("preview did not reuse [1] for the duplicate URL");
    }
    if (preview.list !== 2) problems.push(`preview 引用链接 list has ${preview.list} entries, expected 2`);
    if (!preview.text.includes("引用链接")) problems.push("preview is missing the 引用链接 footer");
    if (!preview.anchor) problems.push("preview did not keep the mp.weixin.qq.com link clickable");
  }

  await waitForOutput(page, "引用链接");
  const output = await page.inputValue("#wechat-output");
  if (!output.includes('class="wechat-footnote-ref"')) {
    problems.push("generated HTML is missing superscript footnote refs");
  }
  if (!output.includes('data-footnote-count="2"')) {
    problems.push("generated HTML footnote list does not report two entries");
  }
  if (!output.includes('href="https://mp.weixin.qq.com/s/abc"')) {
    problems.push("generated HTML dropped the clickable WeChat article link");
  }

  await page.click("#btn-copy-wechat");
  await page.waitForTimeout(250);
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  if (copied !== output) problems.push("copied 公众号源码 does not match #wechat-output");
  if (!copied.includes("引用链接") || !copied.includes('class="wechat-footnote-ref"')) {
    problems.push("copied 公众号源码 is missing the footnote refs or list");
  }

  // Per-draft persistence: another draft defaults the toggle off, switching back restores it.
  const otherDraftId = priorDraftId ?? footnoteDraftId;
  if (otherDraftId !== footnoteDraftId) {
    await selectDraft(page, otherDraftId);
    await page.waitForTimeout(150);
    if (await page.isChecked("#wechat-footnotes-toggle")) {
      problems.push("footnote toggle stayed on for a different draft");
    }
    await selectDraft(page, footnoteDraftId);
    await page.waitForFunction(
      () => document.getElementById("wechat-footnotes-toggle")?.checked === true,
      undefined,
      { timeout: 10_000 },
    );
  }
  if (priorDraftId) await selectDraft(page, priorDraftId);

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:wechat-theme"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`footnote flow invoked ${channel}`);
  }
}
