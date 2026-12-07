// X thread composer E2E (EXP-017): seed a long draft, split it into an ordered
// chain of X posts with X-weighted counts, edit and drag-reorder two cards,
// copy the whole thread to the system clipboard and prove no Draft-First push
// or schedule write ran.
const DRAFT_TITLE = "串推草稿";
const LONG_BODY = [
  "串推测试草稿。",
  "",
  "第一段：TypeScript 为大型前端项目提供了可维护的静态类型系统，让重构更安全。",
  "",
  "第二段：拆分算法只在段落、句子、子句或单词边界处切分，链接按 23 字符计。",
  "",
  "第三段：每条串推都会显示剩余字符数，编辑与拖动排序都会即时重算。",
  "",
  "第四段：长文拆分先把正文看作段落、句子、子句与单词组成的树，再自顶向下贪心装填，绝不把一个受保护的片段或单词拦腰截断。",
  "",
  "结束。",
].join("\n");
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];
const EDITED = "编辑后的第二条内容。";

function cards(page) {
  return page.locator("#thread-post-list .thread-post-card");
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

export async function runThreadComposerFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Seed a long draft and save it.
  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", LONG_BODY);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    LONG_BODY,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // Select the whole draft, then open the thread composer and smart-split.
  await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    if (!(node instanceof HTMLTextAreaElement)) throw new Error("draft editor missing");
    node.focus();
    node.setSelectionRange(0, node.value.length);
  });
  await page.click("#btn-thread-split");
  await page.waitForSelector("#thread-composer-panel", { timeout: 10_000 });
  await page.waitForSelector("#thread-post-list .thread-post-card", { timeout: 20_000 });

  const cardCount = await cards(page).count();
  if (cardCount < 2) {
    problems.push(`thread composer produced ${cardCount} posts, expected at least 2`);
    return { threadPosts: cardCount };
  }

  const remaining = await page.evaluate(() =>
    [...document.querySelectorAll("#thread-post-list .thread-post-card")].map((node) =>
      Number(node.dataset.remaining),
    ),
  );
  for (const [index, value] of remaining.entries()) {
    if (!(Number.isFinite(value) && value >= 0 && value <= 280)) {
      problems.push(`post ${index} remaining ${value} is outside [0, 280]`);
    }
  }

  // Edit the second card.
  await page.fill("#thread-post-body-1", EDITED);
  await page.waitForFunction(
    (text) => document.querySelectorAll("#thread-post-list .thread-post-card")[1]?.dataset.text === text,
    EDITED,
    { timeout: 10_000 },
  );

  // Drag the first card's handle onto the second to reorder, and confirm persistence.
  const handle = page.locator("#thread-post-list .thread-post-card").nth(0).locator(".thread-post-position");
  await handle.dragTo(cards(page).nth(1));
  await page.waitForFunction(
    (text) => document.querySelectorAll("#thread-post-list .thread-post-card")[0]?.dataset.text === text,
    EDITED,
    { timeout: 10_000 },
  );
  const order = await page.evaluate(() =>
    [...document.querySelectorAll("#thread-post-list .thread-post-card")].map(
      (node) => node.dataset.text ?? "",
    ),
  );
  const expectedClipboard = order.join("\n\n");

  // Copy the whole thread and assert the clipboard equals the cards joined by a
  // blank line.
  await page.click("#btn-thread-copy");
  await waitForText(page, "#thread-status", "已复制整条串推");
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  if (copied !== expectedClipboard) {
    problems.push("copied thread does not equal the post cards joined by blank lines");
  }

  // Draft-First invariant: the thread-plan channel fired, no push/schedule did.
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  if (!usedChannels.includes("studio:thread-plan")) {
    problems.push("thread composer never invoked studio:thread-plan");
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`thread composer invoked ${channel}`);
  }

  await page.click("#btn-thread-close");
  await page.waitForFunction(() => !document.getElementById("thread-composer-panel"), undefined, {
    timeout: 10_000,
  });

  // Restore the shared workshop fixture so downstream flows (chat diff) run against
  // their expected draft instead of this flow's seeded thread draft.
  await page
    .locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" })
    .first()
    .click();
  await page.waitForFunction(
    (body) => document.getElementById("draft-editor")?.value !== body,
    LONG_BODY,
    { timeout: 10_000 },
  );

  return { threadPosts: cardCount };
}
