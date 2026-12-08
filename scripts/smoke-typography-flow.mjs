// Chinese typography normalizer smoke: the 排版规范 panel lists spacing and
// punctuation hunks, leaves a fenced code block untouched, applying the
// selected hunks rewrites #draft-editor through the normal save funnel, and the
// whole flow never invokes a push/publish/schedule IPC channel.
const SEEDED = [
  "# 排版草稿",
  "",
  "我用AI写2026年的10W+文章,真的...",
  "",
  "```js",
  "const a = 1, b = 2; // 代码里的,标点...",
  "```",
  "",
  "数值 1.5 / v1.2 / 9:30 保留。",
].join("\n");

const FENCE = ["```js", "const a = 1, b = 2; // 代码里的,标点...", "```"].join("\n");
const EXPECTED_BODY = "我用 AI 写 2026 年的 10W+ 文章，真的……";

async function waitForEditorValue(page, expected, timeoutMs = 10_000) {
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    expected,
    { timeout: timeoutMs },
  );
}

export async function runTypographyFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const original = await page.inputValue("#draft-editor");
  const originalTitle = await page.inputValue("#draft-title");

  await page.fill("#draft-title", "排版冒烟草稿");
  await page.fill("#draft-editor", SEEDED);
  await waitForEditorValue(page, SEEDED);
  await page.click("#btn-editor-save");
  await page.waitForFunction(
    () => (document.getElementById("editor-status")?.textContent || "").includes("已保存"),
    undefined,
    { timeout: 10_000 },
  );

  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  await page.click("#btn-typography");
  await page.waitForSelector("#typography-panel", { timeout: 10_000 });
  await page.click("#btn-typography-check");
  await page.waitForFunction(
    () => document.querySelectorAll("#typography-hunks .typography-hunk").length > 0,
    undefined,
    { timeout: 10_000 },
  );

  const hunks = await page.evaluate(() =>
    [...document.querySelectorAll("#typography-hunks .typography-hunk")].map((node) => ({
      rule: node.getAttribute("data-hunk-rule"),
      kind: node.getAttribute("data-hunk-kind"),
      start: Number(node.getAttribute("data-start")),
      end: Number(node.getAttribute("data-end")),
    })),
  );
  if (!hunks.some((hunk) => hunk.rule === "cjk-latin-spacing")) {
    problems.push("typography preview did not list a cjk-latin-spacing hunk");
  }
  if (!hunks.some((hunk) => hunk.rule === "fullwidth-punctuation")) {
    problems.push("typography preview did not list a fullwidth-punctuation hunk");
  }

  const fenceStart = SEEDED.indexOf(FENCE);
  const fenceEnd = fenceStart + FENCE.length;
  for (const hunk of hunks) {
    if (hunk.start < fenceEnd && hunk.end > fenceStart) {
      problems.push(`typography hunk ${hunk.rule} overlaps the fenced code block`);
    }
  }

  await page.click("#btn-typography-apply");
  await page.waitForFunction(
    (body) => (document.getElementById("draft-editor")?.value || "").includes(body),
    EXPECTED_BODY,
    { timeout: 10_000 },
  );
  let applied = await page.inputValue("#draft-editor");
  if (!applied.includes(FENCE)) {
    problems.push("fenced code block changed after typography apply");
  }

  // The applied text persists through the normal editor save path.
  await page.click("#btn-editor-save");
  await page.waitForFunction(
    () => (document.getElementById("editor-status")?.textContent || "").includes("已保存"),
    undefined,
    { timeout: 10_000 },
  );
  applied = await page.inputValue("#draft-editor");
  if (!applied.includes(EXPECTED_BODY) || !applied.includes(FENCE)) {
    problems.push("typography result did not persist through the save path");
  }

  const calls = await app.evaluate((offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset), since);
  for (const channel of ["studio:typography-check", "studio:typography-apply", "studio:edit"]) {
    if (!calls.includes(channel)) problems.push(`typography flow never invoked ${channel}`);
  }
  // Read-only background schedule queries may fire on a timer; only writes to
  // the push/publish/schedule paths would violate Draft-First.
  const MUTATING_CHANNELS = [
    "schedule:create",
    "schedule:reschedule",
    "schedule:complete",
    "schedule:queue-save",
    "schedule:queue-next-slot",
    "schedule:evergreen-save",
    "schedule:evergreen-remove",
    "schedule:evergreen-recycle",
    "schedule:content-mix-save",
    "schedule:content-mix-assign",
    "schedule:content-mix-fill",
    "schedule:bulk-import-apply",
    "calendar:schedule-node",
    "ideas:schedule",
    "x:open-composer",
  ];
  for (const channel of calls) {
    if (channel.startsWith("studio:push") || MUTATING_CHANNELS.includes(channel)) {
      problems.push(`typography flow unexpectedly invoked ${channel}`);
    }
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
