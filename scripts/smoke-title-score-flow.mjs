// On-device headline-score smoke: the 标题评分 panel shows a token-styled score
// gauge plus dimension bars, re-scores live as the title changes, rewards adding
// a number and a question mark (dropping the 加入具体数字 hint), turns a 标题党
// word into an error-toned warning that clears when removed, and never fires a
// draft-push/schedule IPC.
const PUSH_CHANNELS = [
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "schedule:create",
  "schedule:queue-next-slot",
];

async function waitForScore(page, title, timeoutMs = 10_000) {
  await page.waitForFunction(
    (expected) =>
      document.getElementById("title-score-panel")?.getAttribute("data-title") === expected,
    title,
    { timeout: timeoutMs },
  );
}

async function scoreValue(page) {
  return page.evaluate(() => {
    const text = document.getElementById("title-score-value")?.textContent?.trim() ?? "";
    return Number(text);
  });
}

export async function runTitleScoreFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  if ((await page.getAttribute("#btn-title-score", "disabled")) !== null) {
    await page.locator("#draft-list .draft-select").first().click();
    await page.waitForFunction(
      () => document.getElementById("btn-title-score")?.hasAttribute("disabled") === false,
      undefined,
      { timeout: 10_000 },
    );
  }

  const originalTitle = await page.inputValue("#draft-title");
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  await page.click("#btn-title-score");
  await page.waitForSelector("#title-score-panel", { timeout: 10_000 });

  const dimensions = await page.locator("#title-score-panel .title-score-dim").count();
  if (dimensions < 6) problems.push(`title score panel shows ${dimensions} dimension bars, expected at least 6`);
  if ((await page.locator("#title-score-panel .title-score-gauge").count()) === 0) {
    problems.push("title score panel is missing its score gauge");
  }

  // A bland title: in range, and short of a concrete number.
  const bland = "每天睡好觉的方法";
  await page.fill("#draft-title", bland);
  await waitForScore(page, bland);
  const blandScore = await scoreValue(page);
  if (!Number.isFinite(blandScore) || blandScore < 0 || blandScore > 100) {
    problems.push(`title score out of range: ${blandScore}`);
  }
  if ((await page.locator('#title-score-panel .title-suggestion[data-id="ADD_NUMBERS"]').count()) === 0) {
    problems.push("bland title did not surface the 加入具体数字 hint");
  }

  // Adding a number and a question mark raises the score and removes the hint.
  const improved = "3个习惯，让你每天多睡1小时？";
  await page.fill("#draft-title", improved);
  await waitForScore(page, improved);
  const improvedScore = await scoreValue(page);
  if (!(improvedScore > blandScore)) {
    problems.push(`adding a number and question did not raise the score (${blandScore} -> ${improvedScore})`);
  }
  if ((await page.locator('#title-score-panel .title-suggestion[data-id="ADD_NUMBERS"]').count()) !== 0) {
    problems.push("improved title still shows the 加入具体数字 hint");
  }

  // A 标题党 word surfaces an error-toned warning and lowers the score.
  const clickbait = "震惊！3个习惯让你每天多睡1小时？";
  await page.fill("#draft-title", clickbait);
  await waitForScore(page, clickbait);
  const clickbaitScore = await scoreValue(page);
  const clickbaitFindings = page.locator('#title-score-panel .title-finding[data-code="TITLE_CLICKBAIT"]');
  if ((await clickbaitFindings.count()) === 0) {
    problems.push("标题党 word did not surface a TITLE_CLICKBAIT warning");
  } else {
    const tone = await clickbaitFindings.first().getAttribute("data-tone");
    const className = await clickbaitFindings.first().getAttribute("class");
    if (tone !== "error" || !String(className).includes("title-finding--error")) {
      problems.push(`TITLE_CLICKBAIT warning is not error-toned (tone=${tone}, class=${className})`);
    }
  }
  if (!(clickbaitScore < improvedScore)) {
    problems.push(`标题党 word did not lower the score (${improvedScore} -> ${clickbaitScore})`);
  }

  // Removing the clickbait word clears the warning.
  await page.fill("#draft-title", improved);
  await waitForScore(page, improved);
  if ((await page.locator('#title-score-panel .title-finding[data-code="TITLE_CLICKBAIT"]').count()) !== 0) {
    problems.push("TITLE_CLICKBAIT warning did not clear after removing the word");
  }

  const calls = await app.evaluate((offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset), since);
  if (!calls.includes("studio:title-score")) {
    problems.push("title score panel never invoked studio:title-score");
  }
  for (const channel of PUSH_CHANNELS) {
    if (calls.includes(channel)) problems.push(`title score flow unexpectedly invoked ${channel}`);
  }

  // Restore the shared draft title so later flows see the original.
  await page.fill("#draft-title", originalTitle);
  await page.click("#btn-title-score");
}
