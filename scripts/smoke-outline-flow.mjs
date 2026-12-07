// Document outline E2E (EXP-019): seed a multi-heading draft, open 大纲, check
// indented heading rows with per-section word counts, click to jump to the exact
// heading span, drag a section to reorder the editor markdown and the outline,
// and prove no Draft-First push or schedule write ran.
const DRAFT_TITLE = "大纲草稿";
const BODY = [
  "# 第一章 开篇",
  "",
  "第一章正文，讲 TypeScript 类型系统。",
  "",
  "## 1.1 小节",
  "",
  "小节正文。",
  "",
  "# 第二章 进阶",
  "",
  "第二章正文。",
  "",
  "# 第三章 收尾",
  "",
  "第三章正文。",
].join("\n");
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];
const ITEMS = "#outline-list .outline-item";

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

export async function runOutlineFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  const beforeCount = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    beforeCount,
    { timeout: 10_000 },
  );
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", BODY);
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    BODY,
    { timeout: 10_000 },
  );
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  await page.click("#btn-outline");
  await page.waitForSelector(ITEMS, { timeout: 20_000 });

  const count = await page.locator(ITEMS).count();
  if (count !== 4) problems.push(`outline listed ${count} headings, expected 4`);
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("#outline-list .outline-item")].map((node) => ({
      level: Number(node.dataset.level),
      words: Number(node.dataset.words),
      start: Number(node.dataset.start),
      end: Number(node.dataset.end),
      padding: parseFloat(getComputedStyle(node).paddingLeft),
      text: node.textContent || "",
    })),
  );
  const levels = rows.map((row) => row.level);
  if (levels.join(",") !== "1,2,1,1") problems.push(`unexpected heading levels: ${levels.join(",")}`);
  if (!(rows[1] && rows[0] && rows[1].padding > rows[0].padding)) {
    problems.push("nested heading is not indented deeper than a level-1 heading");
  }
  for (const [index, row] of rows.entries()) {
    if (!(Number.isFinite(row.words) && row.words > 0)) {
      problems.push(`heading ${index} word count ${row.words} is not positive`);
    }
    if (!row.text.includes("字")) problems.push(`heading ${index} does not show a word count`);
  }

  // Clicking the third heading selects exactly that heading's span.
  const target = rows[2];
  await page.locator('#outline-list .outline-item[data-index="2"] .outline-jump').click();
  const selection = await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    if (!(node instanceof HTMLTextAreaElement)) return null;
    return { start: node.selectionStart, end: node.selectionEnd, value: node.value };
  });
  if (!selection || !target) {
    problems.push("outline heading click did not reach the draft editor");
  } else {
    if (selection.start !== target.start || selection.end !== target.end) {
      problems.push(
        `selection ${selection.start}-${selection.end} does not match heading span ${target.start}-${target.end}`,
      );
    }
    if (selection.value.slice(target.start, target.end).indexOf("第二章 进阶") === -1) {
      problems.push("selected span does not contain the clicked heading text");
    }
  }

  // Drag the first chapter onto the second chapter and confirm both the outline
  // order and the editor markdown follow (array-move: A lands after the target).
  await page
    .locator('#outline-list .outline-item[data-index="0"] .outline-jump')
    .dragTo(page.locator('#outline-list .outline-item[data-index="2"]'));
  await page.waitForFunction(
    () => document.querySelector('#outline-list .outline-item[data-index="0"] .outline-text')?.textContent === "第二章 进阶",
    undefined,
    { timeout: 10_000 },
  );
  const order = await page.evaluate(() =>
    [...document.querySelectorAll("#outline-list .outline-item .outline-text")].map(
      (node) => node.textContent || "",
    ),
  );
  if (order[0] !== "第二章 进阶" || order[1] !== "第一章 开篇") {
    problems.push(`unexpected outline order after drag: ${JSON.stringify(order)}`);
  }
  const editorValue = await page.inputValue("#draft-editor");
  const second = editorValue.indexOf("# 第二章 进阶");
  const first = editorValue.indexOf("# 第一章 开篇");
  if (!(second >= 0 && first > second)) {
    problems.push("dragging a section did not reorder the editor markdown");
  }
  if (editorValue.indexOf("第一章正文") === -1 || editorValue.indexOf("小节正文") === -1) {
    problems.push("moved section lost part of its body");
  }

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  if (!usedChannels.includes("studio:outline")) {
    problems.push("outline never invoked studio:outline");
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`outline invoked ${channel}`);
  }

  await page.click("#btn-outline");
  await page.waitForFunction(() => !document.getElementById("outline-panel"), undefined, {
    timeout: 10_000,
  });

  // Restore the shared workshop fixture for downstream flows.
  await page
    .locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" })
    .first()
    .click();
  await page.waitForFunction(
    (body) => document.getElementById("draft-editor")?.value !== body,
    BODY,
    { timeout: 10_000 },
  );

  return { outlineHeadings: count };
}
