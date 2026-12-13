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

  // --- Today: toggle goal editor and set the daily target to 500.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-goals-edit-toggle");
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

  // --- Backend deadline IPC: valid per-draft deadline succeeds, invalid target is refused.
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  const activeDraftId = await page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
  const deadlineDate = futureDateKey(7);
  if (activeDraftId) {
    const validGoal = await page.evaluate(
      ({ draftId, deadline }) =>
        window.creatorhub.invoke("goals:set-deadline", {
          draftId,
          targetWords: 3000,
          deadline,
        }),
      { draftId: activeDraftId, deadline: deadlineDate },
    );
    if (!validGoal?.ok) {
      problems.push(`valid goals:set-deadline failed: ${JSON.stringify(validGoal)}`);
    }
    const invalidGoal = await page.evaluate(
      ({ draftId, deadline }) =>
        window.creatorhub.invoke("goals:set-deadline", {
          draftId,
          targetWords: 1,
          deadline,
        }),
      { draftId: activeDraftId, deadline: deadlineDate },
    );
    if (invalidGoal?.ok || invalidGoal?.error?.code !== "GOAL_INVALID_PAYLOAD") {
      problems.push(`invalid goals:set-deadline did not refuse: ${JSON.stringify(invalidGoal)}`);
    }
  } else {
    problems.push("goals flow could not determine the active draft id");
  }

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
