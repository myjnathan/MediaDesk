// Local 自动化流程 E2E (EXP-030): a 草稿保存 rule chains the 文风检查 check and
// the 生成 3:4 金句卡片 artifact, fires on the Workshop save funnel, lists both
// actions as 完成 in the run log, writes the PNG to the 素材库, leaves the
// schedule untouched and never fires a push/publish IPC (Draft-First).
const RULE_NAME = "保存后检查并发卡片";
const DRAFT_TITLE = "自动化金句草稿";
const DRAFT_BODY = [
  "# 自动化金句草稿",
  "",
  "> 保持热爱，奔赴山海。",
  "",
  "这是自动化流程运行后留下的正文段落。",
].join("\n");
const PUSH_CHANNELS = [
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "schedule:queue-next-slot",
  "studio:publish",
  "publish",
];
const QUOTE_PNG = /^quote-xhs-\d+x\d+\.png$/;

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
        [
          "studio:push-drafts",
          "studio:push-drafts-batch",
          "schedule:queue-next-slot",
          "studio:publish",
          "publish",
        ].includes(channel)
          ? [index]
          : [],
      ),
  );
}

async function readScheduleIds(page) {
  return page.evaluate(async () => {
    const result = await window.creatorhub.invoke("schedule:list");
    return result?.ok ? result.data.items.map((item) => item.id).sort() : null;
  });
}

async function readMediaAssets(page) {
  return page.evaluate(async () => {
    const result = await window.creatorhub.invoke("media:list");
    return result?.ok
      ? result.data.assets.map((asset) => ({ id: asset.id, fileName: asset.fileName }))
      : null;
  });
}

export async function runAutomationFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#automation-panel", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Create 草稿保存 → 文风检查 + 生成 3:4 金句卡片.
  await page.fill("#automation-rule-name", RULE_NAME);
  await page.check("#automation-action-style-check");
  await page.check("#automation-action-quote-card");
  await page.click("#btn-automation-save-rule");
  await waitForText(page, "#automation-status", "已保存自动化规则");
  await page.waitForSelector("#automation-rules .automation-rule", { timeout: 10_000 });
  const ruleId = await page.evaluate(() => {
    const node = document.querySelector("#automation-rules .automation-rule");
    return node?.getAttribute("data-rule-id") ?? "";
  });
  if (!ruleId) problems.push("automation rule did not receive an id");

  // Snapshot the schedule and 素材库 before the save so side effects are provable.
  const scheduleBefore = await readScheduleIds(page);
  if (!scheduleBefore) problems.push("could not read schedule:list before automation");
  const mediaBefore = await readMediaAssets(page);
  if (!mediaBefore) problems.push("could not read media:list before automation");
  const pushesBefore = await pushIndices(app);

  // Seed a draft and save it through the Workshop funnel.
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

  // The run log lists both actions as 完成 for this rule.
  const runSelector = `#automation-run-log .automation-run[data-rule="${ruleId}"][data-dry-run="false"]`;
  await page.waitForSelector(runSelector, { timeout: 20_000 });
  await page.waitForFunction(
    (selector) => document.querySelectorAll(`${selector} .automation-run-action`).length >= 2,
    runSelector,
    { timeout: 20_000 },
  );
  const runStatus = await page.getAttribute(runSelector, "data-status");
  if (runStatus !== "success") {
    problems.push(`automation run status is ${runStatus}, expected success`);
  }
  const outcomes = await page.evaluate((selector) => {
    const row = document.querySelector(selector);
    return [...(row?.querySelectorAll(".automation-run-action") ?? [])].map((node) => ({
      action: node.getAttribute("data-action"),
      status: node.getAttribute("data-status"),
      text: node.textContent ?? "",
    }));
  }, runSelector);
  for (const action of ["style-check", "quote-card"]) {
    const outcome = outcomes.find((item) => item.action === action);
    if (!outcome) problems.push(`automation run log is missing the ${action} action`);
    else if (outcome.status !== "ok" || !outcome.text.includes("完成")) {
      problems.push(`automation ${action} did not succeed: ${JSON.stringify(outcome)}`);
    }
  }

  // A real PNG lands in the 素材库.
  const mediaAfter = await readMediaAssets(page);
  if (!mediaAfter) {
    problems.push("could not read media:list after automation");
  } else {
    const beforeIds = new Set((mediaBefore ?? []).map((asset) => asset.id));
    const added = mediaAfter.filter((asset) => !beforeIds.has(asset.id));
    if (!added.some((asset) => QUOTE_PNG.test(asset.fileName))) {
      problems.push(`automation did not add a 3:4 quote PNG to the 素材库: ${JSON.stringify(added)}`);
    }
  }

  // The rule only chains a check and an artifact, so the schedule list is intact.
  const scheduleAfter = await readScheduleIds(page);
  if (JSON.stringify(scheduleAfter) !== JSON.stringify(scheduleBefore)) {
    problems.push("automation changed the schedule list even though it has no queue action");
  }

  // Draft-First: no push/publish/queue IPC fired during the save.
  const pushesAfter = await pushIndices(app);
  if (pushesAfter.length !== pushesBefore.length) {
    problems.push("automation save fired a push/publish IPC");
  }
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  if (!usedChannels.includes("automation:save-rule")) {
    problems.push("E2E never invoked automation:save-rule");
  }
  for (const channel of PUSH_CHANNELS) {
    if (usedChannels.includes(channel)) problems.push(`automation flow invoked ${channel}`);
  }

  // Remove the rule so later flows do not re-run automation on their saves.
  await page.click(`#automation-delete-${ruleId}`);
  await waitForText(page, "#automation-status", "已删除自动化规则");
  await page.waitForFunction(
    () => document.querySelectorAll("#automation-rules .automation-rule").length === 0,
    undefined,
    { timeout: 10_000 },
  );

  return { automationRules: 1 };
}
