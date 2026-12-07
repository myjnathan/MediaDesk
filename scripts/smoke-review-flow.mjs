// Daily Review smoke: capture selected Workshop paragraphs as review passages,
// grade them in the Today pane (保留 removes from today, 已掌握 retires), and
// repurpose one with 接着写 into a new local draft. No draft push/publish IPC.
const P1 = "第一段是铺垫，不必回顾。";
const P2 = "长期主义并不是一句口号，而是在无人喝彩时依然每天推进一小步。";
const P3 = "把复杂问题拆成可执行的小块，是创作者最朴素也最可靠的方法。";
const SEEDED = ["# 每日回顾测试", "", P1, "", P2, "", P3].join("\n");
const SHARED_TITLE = "每日回顾测试";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch", "schedule:queue-next-slot"];

async function waitForEditorValue(page, expected, timeoutMs = 10_000) {
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    expected,
    { timeout: timeoutMs },
  );
}

async function waitForText(page, selector, needle, timeoutMs = 10_000) {
  await page.waitForFunction(
    ({ selector: target, needle: text }) =>
      (document.querySelector(target)?.textContent || "").includes(text),
    { selector, needle },
    { timeout: timeoutMs },
  );
}

async function selectPassage(page, text, markdown) {
  const start = markdown.indexOf(text);
  if (start < 0) throw new Error(`passage not found in editor: ${text}`);
  await page.evaluate(
    ({ start: from, end }) => {
      const editor = document.getElementById("draft-editor");
      if (!editor) return;
      editor.focus();
      editor.setSelectionRange(from, end);
    },
    { start, end: start + text.length },
  );
}

async function selectDraftByTitle(page, title) {
  await page.evaluate((value) => {
    const buttons = [...document.querySelectorAll("#draft-list .draft-select")];
    const target = buttons.find((button) => (button.textContent || "").trim() === value);
    if (target instanceof HTMLElement) target.click();
  }, title);
}

async function queueInfo(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("#today-review .review-item")].map((node) => ({
      text: node.querySelector(".review-text")?.textContent || "",
      source: node.querySelector(".review-source")?.textContent || "",
      actions: [...node.querySelectorAll(".review-action")].map((button) =>
        button.getAttribute("data-action"),
      ),
    })),
  );
}

export async function runReviewFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const original = await page.inputValue("#draft-editor");
  const originalTitle = await page.inputValue("#draft-title");

  await page.fill("#draft-title", SHARED_TITLE);
  await page.fill("#draft-editor", SEEDED);
  await waitForEditorValue(page, SEEDED);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Capture two passages; the status line reports the today count after each save.
  await selectPassage(page, P2, SEEDED);
  await page.click("#btn-save-review");
  await waitForText(page, "#review-save-status", "1 条");
  await selectPassage(page, P3, SEEDED);
  await page.click("#btn-save-review");
  await waitForText(page, "#review-save-status", "2 条");

  // Today pane shows both passages with their source draft title and 4 actions.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    () => document.querySelectorAll("#today-review .review-item").length === 2,
    undefined,
    { timeout: 10_000 },
  );
  const queued = await queueInfo(page);
  if (queued[0]?.text !== P2 || queued[1]?.text !== P3) {
    problems.push(`daily review order/content mismatch: ${JSON.stringify(queued)}`);
  }
  for (const item of queued) {
    if (!item.source.includes(SHARED_TITLE)) {
      problems.push(`daily review item is missing its source title: ${item.source}`);
    }
    for (const action of ["keep", "master", "discard", "repurpose"]) {
      if (!item.actions.includes(action)) problems.push(`daily review item is missing ${action}`);
    }
  }

  // 保留 schedules the passage for tomorrow, so it leaves today's queue.
  await page.click('#today-review .review-item .review-action[data-action="keep"]');
  await page.waitForFunction(
    () => document.querySelectorAll("#today-review .review-item").length === 1,
    undefined,
    { timeout: 10_000 },
  );

  // 已掌握 retires the remaining passage permanently.
  await page.click('#today-review .review-item .review-action[data-action="master"]');
  await page.waitForFunction(
    () =>
      document.querySelectorAll("#today-review .review-item").length === 0 &&
      Boolean(document.getElementById("review-empty")),
    undefined,
    { timeout: 10_000 },
  );

  // Capture a new passage, then 接着写 seeds a Draft-First local draft.
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await selectPassage(page, P1, SEEDED);
  await page.click("#btn-save-review");
  await waitForText(page, "#review-save-status", "1 条");

  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    () => document.querySelectorAll("#today-review .review-item").length === 1,
    undefined,
    { timeout: 10_000 },
  );
  await page.click('#today-review .review-item .review-action[data-action="repurpose"]');
  await page.waitForFunction(
    () => document.getElementById("tab-workshop")?.getAttribute("aria-selected") === "true",
    undefined,
    { timeout: 10_000 },
  );
  await waitForEditorValue(page, P1);
  const repurposeTitle = await page.inputValue("#draft-title");
  if (!repurposeTitle.startsWith("接着写 · ")) {
    problems.push(`接着写 did not seed a repurpose draft title: ${repurposeTitle}`);
  }

  // Only review/draft-creation IPC ran; no push/publish path was touched.
  const calls = await app.evaluate(
    (offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["review:save-passage", "review:grade", "review:daily", "drafts:create"]) {
    if (!calls.includes(channel)) problems.push(`daily review never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (calls.includes(channel)) problems.push(`daily review unexpectedly invoked ${channel}`);
  }

  // Restore the shared draft so later flows see the original content.
  await selectDraftByTitle(page, SHARED_TITLE);
  await waitForEditorValue(page, SEEDED);
  await page.fill("#draft-title", originalTitle);
  await page.fill("#draft-editor", original);
  await waitForEditorValue(page, original);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");
}
