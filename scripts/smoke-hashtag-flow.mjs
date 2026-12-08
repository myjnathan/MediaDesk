// Local hashtag library E2E (EXP-043): seed a draft with a duplicate tag, save a
// 5-tag 小红书 set, insert it twice (each tag lands exactly once after a blank
// line), audit the draft (tag count + duplicate warning in design-token
// styling), switch drafts and back to prove the library persists, and prove no
// push/schedule IPC ever fires.
const DRAFT_TITLE = "标签草稿";
const DRAFT_BODY = "# 标签草稿\n\n正文。 #重复 #重复";
const SET_NAME = "AI 写作";
const SET_TAGS = ["#OpenAI", "#小红书", "#AI写作", "#效率工具", "#写作"];
const PUSH_SCHEDULE = [
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "schedule:create",
  "schedule:reschedule",
  "schedule:queue-save",
  "schedule:complete",
];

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

export async function runHashtagFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Seed a draft whose body already repeats a tag that is not in the set.
  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  const draftId = await page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
  if (!draftId) problems.push("hashtag flow could not resolve the seeded draft id");
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", DRAFT_BODY);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    DRAFT_BODY,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // Open the panel and save a 小红书 set (full-width ＃ normalizes on save).
  await page.click("#btn-hashtag");
  await page.waitForSelector("#hashtag-panel", { timeout: 10_000 });
  await page.fill("#hashtag-name", SET_NAME);
  await page.selectOption("#hashtag-platform", "xiaohongshu");
  await page.fill("#hashtag-tags", SET_TAGS.join(" "));
  await page.click("#btn-hashtag-save");
  await waitForText(page, "#hashtag-status", "已保存标签集");

  await page.waitForSelector("#hashtag-set-list .hashtag-set[data-set-id]", { timeout: 20_000 });
  const setId = await page.evaluate(() => {
    const node = document.querySelector("#hashtag-set-list .hashtag-set[data-set-id]");
    return node instanceof HTMLElement ? node.dataset.setId ?? null : null;
  });
  if (!setId) problems.push("saved hashtag set did not render a data-set-id");
  const savedTags = await page.evaluate(() => {
    const node = document.querySelector("#hashtag-set-list .hashtag-set .hashtag-set-tags");
    return node?.textContent ?? "";
  });
  for (const tag of SET_TAGS) {
    if (!savedTags.includes(tag)) problems.push(`saved set is missing ${tag}`);
  }

  // First insert: all five tags appended after a blank line.
  await page.fill("#hashtag-count", "5");
  await page.click("#btn-hashtag-insert");
  await waitForText(page, "#hashtag-status", "已插入 5 个标签");
  const firstContent = await page.evaluate(() => document.getElementById("draft-editor")?.value ?? "");
  const block = firstContent.split("\n\n").pop() ?? "";
  if (block !== SET_TAGS.join(" ")) {
    problems.push(`inserted block "${block}" is not the set tags joined by spaces`);
  }
  for (const tag of SET_TAGS) {
    const count = firstContent.split(tag).length - 1;
    if (count !== 1) problems.push(`#hashtag insert left ${tag} ${count} times`);
  }

  // Second insert is idempotent: nothing new, content unchanged.
  await page.click("#btn-hashtag-insert");
  await waitForText(page, "#hashtag-status", "无需重复插入");
  const secondContent = await page.evaluate(
    () => document.getElementById("draft-editor")?.value ?? "",
  );
  if (secondContent !== firstContent) problems.push("second insert changed the draft content");

  // Audit: six unique tags (five set + #重复) and a duplicate warning, token-styled.
  await page.click("#btn-hashtag-audit");
  await waitForText(page, "#hashtag-audit-summary", "标签 6 个");
  const audit = await page.evaluate(() => {
    const warning = document.querySelector(
      '#hashtag-audit-warnings .hashtag-warning[data-code="duplicate-tag"]',
    );
    const style = warning ? getComputedStyle(warning) : null;
    const tokens = getComputedStyle(document.documentElement);
    return {
      hasWarning: Boolean(warning),
      borderColor: style?.borderLeftColor ?? "",
      brandBlue: tokens.getPropertyValue("--brand-blue").trim(),
    };
  });
  if (!audit.hasWarning) problems.push("audit did not flag a duplicate-tag warning");
  if (audit.borderColor.length === 0 || audit.borderColor === "rgba(0, 0, 0, 0)") {
    problems.push("duplicate warning is missing its design-token left border");
  }
  if (audit.brandBlue.length === 0) {
    problems.push("renderer chrome lost its design-tokens.css variables");
  }

  // Switch away and back: the local library survives a draft change.
  const afterCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    afterCount,
    { timeout: 10_000 },
  );
  await page.click(`#draft-list .draft-select[data-draft-id="${draftId}"]`);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    firstContent,
    { timeout: 10_000 },
  );
  await page.click("#btn-hashtag-close");
  await page.waitForFunction(() => !document.getElementById("hashtag-panel"), undefined, {
    timeout: 10_000,
  });
  await page.click("#btn-hashtag");
  await page.waitForSelector(`#hashtag-set-list .hashtag-set[data-set-id="${setId}"]`, {
    timeout: 20_000,
  });

  // Draft-First: every hashtag channel fired, none of the push/schedule ones.
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of [
    "studio:hashtag-list",
    "studio:hashtag-save",
    "studio:hashtag-insert",
    "studio:hashtag-audit",
  ]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_SCHEDULE) {
    if (usedChannels.includes(channel)) problems.push(`hashtag flow invoked ${channel}`);
  }

  await page.click("#btn-hashtag-close");
  await page.waitForFunction(() => !document.getElementById("hashtag-panel"), undefined, {
    timeout: 10_000,
  });

  return { hashtagSetsInserted: 1 };
}
