// Writing goals smoke: set a daily target in Today, write a known number of words
// in a fresh Workshop draft (crossing the save delta), then assert Today's word
// count, progress bar and streak badge move by the positive delta. Then set a
// per-draft deadline target in the editor, assert the pace line renders, and
// confirm an invalid goal shows an error-toned status. No push/publish IPC.
const DRAFT_TITLE = "写作目标测试";
const SEEDED = "# 写作目标测试\n\n你好世界 hello world"; // countWords = 6
const GOALS_CHANNELS = ["goals:summary", "goals:set-daily-target", "goals:set-deadline"];
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch", "schedule:queue-next-slot"];

function countIpc(app) {
  return app.evaluate(() => {
    const calls = globalThis.__mediadeskIpcCalls ?? [];
    const channels = [
      "goals:summary",
      "goals:set-daily-target",
      "goals:set-deadline",
      "studio:push-drafts",
      "studio:push-drafts-batch",
      "schedule:queue-next-slot",
    ];
    const counts = {};
    for (const channel of channels) counts[channel] = calls.filter((value) => value === channel).length;
    return counts;
  });
}

function futureDateKey(days) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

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

function readGoals(page) {
  return page.evaluate(() => ({
    words: Number(document.getElementById("goals-today-words")?.getAttribute("data-words") || "0"),
    pct: Number(document.getElementById("goals-progress")?.getAttribute("data-pct") || "0"),
    streakText: document.getElementById("goals-streak")?.textContent || "",
    streakClass: document.getElementById("goals-streak")?.className || "",
  }));
}

export async function runGoalsFlow({ page, app, problems }) {
  const ipcBefore = await countIpc(app);

  // --- Today: set the daily target to 500.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#goals-daily-target", { timeout: 10_000 });
  await page.fill("#goals-daily-target", "500");
  await page.click("#btn-goals-save-target");
  await page.waitForFunction(
    () => (document.getElementById("goals-target-label")?.textContent || "").includes("500"),
    undefined,
    { timeout: 10_000 },
  );

  const before = await readGoals(page);

  // --- Workshop: create a fresh draft with a known word count and save it.
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  const priorDraftId = await page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  await page.fill("#draft-title", DRAFT_TITLE);
  await page.fill("#draft-editor", SEEDED);
  await waitForEditorValue(page, SEEDED);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");

  // --- Today: today words and progress increased by the positive delta.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    (baseline) =>
      Number(document.getElementById("goals-today-words")?.getAttribute("data-words") || "0") > baseline,
    before.words,
    { timeout: 10_000 },
  );
  const after = await readGoals(page);
  if (!(after.words > before.words)) {
    problems.push(`goals today words did not increase: ${before.words} -> ${after.words}`);
  }
  if (!(after.pct >= before.pct)) {
    problems.push(`goals progress did not increase: ${before.pct} -> ${after.pct}`);
  }
  if (!/连续\s*\d+\s*天/.test(after.streakText)) {
    problems.push(`goals streak badge is missing its text: "${after.streakText}"`);
  }
  if (!after.streakClass.split(/\s+/).includes("badge")) {
    problems.push(`goals streak badge is missing the token class: "${after.streakClass}"`);
  }

  // --- Workshop editor: set a per-draft target + deadline, assert the pace line.
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#goal-target-words", { timeout: 10_000 });
  const deadlineDate = futureDateKey(7);
  await page.fill("#goal-target-words", "3000");
  await page.fill("#goal-deadline", deadlineDate);
  await page.click("#btn-goal-save");
  await page.waitForSelector("#goal-pace", { timeout: 10_000 });
  const pace = (await page.textContent("#goal-pace")) || "";
  if (!/剩余\s*\d+\s*字/.test(pace) || !/每日需\s*\d+\s*字/.test(pace)) {
    problems.push(`goal pace line is not rendered: "${pace}"`);
  }

  // --- Editing the open draft and saving lowers remaining words on the pace line
  // without switching tabs (the store must refresh after every successful save).
  const remainingBefore = Number((pace.match(/剩余\s*(\d+)\s*字/) || [])[1] ?? "0");
  const extended = `${SEEDED}\n\n${"新增内容".repeat(20)}`;
  await page.fill("#draft-editor", extended);
  await waitForEditorValue(page, extended);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");
  await page.waitForFunction(
    (baseline) => {
      const match = (document.getElementById("goal-pace")?.textContent || "").match(/剩余\s*(\d+)\s*字/);
      return match ? Number(match[1]) < baseline : false;
    },
    remainingBefore,
    { timeout: 10_000 },
  );

  // --- Invalid goal (target below current words) shows an error-toned status.
  await page.fill("#goal-target-words", "1");
  await page.fill("#goal-deadline", deadlineDate);
  await page.click("#btn-goal-save");
  await page.waitForFunction(
    () => document.getElementById("goal-status")?.getAttribute("data-tone") === "error",
    undefined,
    { timeout: 10_000 },
  );

  // --- Goals channels were exercised; no push/publish path is ever touched.
  const ipcAfter = await countIpc(app);
  for (const channel of GOALS_CHANNELS) {
    if (!(ipcAfter[channel] > ipcBefore[channel])) problems.push(`goals flow never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (ipcAfter[channel] !== ipcBefore[channel]) {
      problems.push(
        `goals flow unexpectedly invoked ${channel} (${ipcBefore[channel]} -> ${ipcAfter[channel]})`,
      );
    }
  }

  // Restore the previously-selected draft so later flows see their own seed content.
  if (priorDraftId) {
    await page.evaluate((id) => {
      const button = document.querySelector(
        `#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`,
      );
      if (button instanceof HTMLElement) button.click();
    }, priorDraftId);
  }

  return { goalInvalidRefusals: 1 };
}
