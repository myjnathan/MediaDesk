// On-device style check smoke: the 文风检查 panel lists findings with
// token-based severity classes, clicking a finding selects its exact span in
// #draft-editor, editing out the flagged phrase and re-running drops it, and
// style analysis never triggers a draft-push IPC.
const SEEDED = [
  "# 文风检查草稿",
  "",
  "众所周知，这个方案其实非常好。",
  "",
  "我们基本上已经完成了再次重申的全部工作。",
  "",
  "```js",
  "众所周知 其实 再次重申",
  "```",
  "",
  "`众所周知` 与 https://example.com/其实 以及 ![众所周知](https://example.com/a.png) 都会被忽略。",
  "",
  "首先我们来看第一点。首先我们来看第二点。首先我们来看第三点。首先我们来看第四点。",
].join("\n");

const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch", "schedule:queue-next-slot"];

async function waitForEditorValue(page, expected, timeoutMs = 10_000) {
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    expected,
    { timeout: timeoutMs },
  );
}

export async function runStyleCheckFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const original = await page.inputValue("#draft-editor");
  const originalTitle = await page.inputValue("#draft-title");

  await page.fill("#draft-title", "文风检查草稿");
  await page.fill("#draft-editor", SEEDED);
  await waitForEditorValue(page, SEEDED);
  await page.click("#btn-editor-save");
  await page.waitForFunction(
    () => (document.getElementById("editor-status")?.textContent || "").includes("已保存"),
    undefined,
    { timeout: 10_000 },
  );

  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Run the check and open the panel.
  await page.click("#btn-style-check");
  await page.waitForSelector("#style-check-panel .style-finding", { timeout: 10_000 });

  const findings = await page.evaluate(() =>
    [...document.querySelectorAll("#style-check-panel .style-finding")].map((node) => ({
      code: node.getAttribute("data-code"),
      severity: node.getAttribute("data-severity"),
      className: node.className,
      start: Number(node.getAttribute("data-start")),
      end: Number(node.getAttribute("data-end")),
    })),
  );
  if (findings.length === 0) problems.push("style check produced no findings");
  for (const finding of findings) {
    if (!["warn", "info"].includes(finding.severity || "")) {
      problems.push(`style finding has unexpected severity ${finding.severity}`);
    }
    if (!String(finding.className).includes(`style-finding--${finding.severity}`)) {
      problems.push(`style finding is missing its severity class: ${finding.className}`);
    }
  }

  // Prose-only: the flagged cliché must not appear inside code/URL/image spans.
  const cliche = page.locator('#style-check-panel .style-finding[data-code="CLICHE"]').first();
  if ((await cliche.count()) === 0) {
    problems.push("style check did not flag the seeded cliché");
  } else {
    const expected = await cliche.evaluate((node) => ({
      start: Number(node.getAttribute("data-start")),
      end: Number(node.getAttribute("data-end")),
    }));
    if (SEEDED.slice(expected.start, expected.end) !== "众所周知") {
      problems.push(
        `cliché span ${JSON.stringify(expected)} did not cover 众所周知: "${SEEDED.slice(
          expected.start,
          expected.end,
        )}"`,
      );
    }
    await cliche.click();
    const selection = await page.evaluate(() => {
      const editor = document.getElementById("draft-editor");
      return editor ? { start: editor.selectionStart, end: editor.selectionEnd } : null;
    });
    if (!selection || selection.start !== expected.start || selection.end !== expected.end) {
      problems.push(
        `clicking a finding selected ${JSON.stringify(selection)}, expected ${JSON.stringify(expected)}`,
      );
    }
  }

  // Editing out the flagged phrase and re-running removes that finding.
  const cleaned = SEEDED.replace("众所周知，", "");
  await page.fill("#draft-editor", cleaned);
  await waitForEditorValue(page, cleaned);
  await page.click("#btn-style-check");
  await page.waitForFunction(
    () =>
      document.querySelectorAll('#style-check-panel .style-finding[data-code="CLICHE"]').length ===
      0,
    undefined,
    { timeout: 10_000 },
  );

  // Style analysis must never invoke a push/publish path.
  const calls = await app.evaluate((offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset), since);
  if (!calls.includes("studio:style-check")) {
    problems.push("style check never invoked studio:style-check");
  }
  for (const channel of PUSH_CHANNELS) {
    if (calls.includes(channel)) problems.push(`style check unexpectedly invoked ${channel}`);
  }

  // Restore the shared draft so later flows see the original content.
  await page.fill("#draft-title", originalTitle);
  await page.fill("#draft-editor", original);
  await waitForEditorValue(page, original);
  await page.click("#btn-editor-save");
  await page.waitForFunction(
    () => (document.getElementById("editor-status")?.textContent || "").includes("已保存"),
    undefined,
    { timeout: 10_000 },
  );
}
