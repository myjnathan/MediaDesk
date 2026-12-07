// Local draft version history E2E (EXP-015): create a draft, save two different
// revisions, open 版本历史 and verify newest-first rows with token-based source
// badges and word deltas, inspect the paragraph diff, then restore the older
// version and confirm a 恢复前 checkpoint lands on top. The flow never invokes
// a Draft-First push channel.
const TITLE_A = "历史测试草稿 A";
const TITLE_B = "历史测试草稿 B";
const CONTENT_A = "# 版本 A\n\n这是第一段历史内容 A。\n\n这是第二段历史内容 A。";
const CONTENT_B = "# 版本 B\n\n这是第一段历史内容 B。\n\n这是第二段历史内容 B。";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];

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

async function saveRevision(page, title, content, tone) {
  await page.fill("#draft-title", title);
  await page.fill("#draft-editor", content);
  await page.click("#btn-editor-save");
  await page.waitForFunction(
    (needle) => (document.getElementById("editor-status")?.textContent || "").includes(needle),
    "已保存",
    { timeout: 15_000 },
  );
  if (tone === "error") {
    throw new Error(`saving ${title} failed: ${await page.textContent("#editor-status")}`);
  }
}

function readVersions(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("#version-history-list .version-row")].map((row) => ({
      id: row.getAttribute("data-snapshot-id") ?? "",
      source: row.getAttribute("data-source") ?? "",
      wordCount: Number(row.getAttribute("data-word-count") ?? "0"),
      wordDelta: Number(row.getAttribute("data-word-delta") ?? "0"),
      badge: row.querySelector(".version-badge")?.textContent?.trim() ?? "",
      deltaText: row.querySelector(".version-delta")?.textContent?.trim() ?? "",
    })),
  );
}

export async function runHistoryFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-item.selected .draft-select", { timeout: 10_000 });
  const previousDraftId = await page.evaluate(
    () =>
      document
        .querySelector("#draft-list .draft-item.selected .draft-select")
        ?.getAttribute("data-draft-id") ?? "",
  );
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Fresh draft so the history rows belong only to this flow.
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.waitForSelector("#draft-editor", { timeout: 10_000 });

  await saveRevision(page, TITLE_A, CONTENT_A, "ok");
  await saveRevision(page, TITLE_B, CONTENT_B, "ok");

  // Open the history panel from the editor toolbar.
  await page.click("#btn-version-history");
  await page.waitForSelector("#version-history-panel", { timeout: 10_000 });
  await page.waitForFunction(
    () => document.querySelectorAll("#version-history-list .version-row").length >= 2,
    undefined,
    { timeout: 15_000 },
  );

  const versions = await readVersions(page);
  if (versions.length < 2) {
    problems.push(`version history listed ${versions.length} rows, expected at least 2`);
  } else {
    const [newest, older] = versions;
    if (newest.source !== "manual-save") {
      problems.push(`newest history row source is ${newest.source}, expected manual-save`);
    }
    if (older.source !== "manual-save") {
      problems.push(`older history row source is ${older.source}, expected manual-save`);
    }
    if (newest.badge !== "保存") {
      problems.push(`newest history badge is "${newest.badge}", expected 保存`);
    }
    if (newest.wordCount <= 0 || older.wordCount <= 0) {
      problems.push(`history word counts are not positive (${newest.wordCount}, ${older.wordCount})`);
    }
    if (newest.wordDelta !== newest.wordCount - older.wordCount) {
      problems.push(
        `newest word delta ${newest.wordDelta} does not match ${newest.wordCount} - ${older.wordCount}`,
      );
    }
    if (!newest.deltaText.includes("字")) {
      problems.push(`version delta text "${newest.deltaText}" is missing the 字 suffix`);
    }
    if (!newest.id || newest.id === older.id) {
      problems.push("version history rows do not carry distinct snapshot ids");
    }
  }

  // Token-only styling and no nested card surfaces introduced by the panel.
  const craft = await page.evaluate(() => {
    const panel = document.getElementById("version-history-panel");
    const nested = panel
      ? panel.querySelectorAll(".bento-card, .studio-section, .liquid-surface, .platform-card, .session-card")
          .length
      : -1;
    const offenders = [];
    for (const sheet of document.styleSheets) {
      let rules;
      try {
        rules = [...sheet.cssRules];
      } catch {
        continue;
      }
      for (const rule of rules) {
        const text = rule.cssText || "";
        const selector = rule.selectorText || "";
        if (selector.includes("version-history") && /#(?:[0-9a-f]{3,8})\b|rgba?\(/i.test(text)) {
          offenders.push(text.slice(0, 160));
        }
      }
    }
    return { nested, offenders };
  });
  if (craft.nested !== 0) {
    problems.push(`version history panel introduces ${craft.nested} nested card surfaces`);
  }
  for (const rule of craft.offenders) {
    problems.push(`version history rule uses a literal color: ${rule}`);
  }

  // Selecting the older version renders a paragraph diff with both directions.
  await page.locator("#version-history-list .version-row").last().click();
  await page.waitForSelector("#version-history-diff", { timeout: 10_000 });
  const diff = await page.evaluate(() => ({
    added: document.querySelectorAll("#version-history-diff .diff-line.added").length,
    removed: document.querySelectorAll("#version-history-diff .diff-line.removed").length,
  }));
  if (diff.added === 0) problems.push("version diff has no added paragraphs");
  if (diff.removed === 0) problems.push("version diff has no removed paragraphs");

  // Restore: current B is checkpointed first, then A lands in the editor.
  await page.click("#btn-version-restore");
  await page.waitForFunction(
    (expected) => document.getElementById("draft-title")?.value === expected,
    TITLE_A,
    { timeout: 15_000 },
  );
  const restoredContent = await page.inputValue("#draft-editor");
  if (restoredContent !== CONTENT_A) {
    problems.push(`restored editor content is "${restoredContent}", expected the A revision`);
  }
  if (!(await page.textContent("#history-status")).includes("已恢复该版本")) {
    problems.push(`restore status did not announce the restored version: ${await page.textContent("#history-status")}`);
  }
  await page.waitForFunction(
    () =>
      document.querySelector("#version-history-list .version-row")?.getAttribute("data-source") ===
      "restore-checkpoint",
    undefined,
    { timeout: 15_000 },
  );
  const afterRestore = await readVersions(page);
  const checkpoint = afterRestore[0];
  if (!checkpoint || checkpoint.source !== "restore-checkpoint") {
    problems.push("restore did not add a 恢复前 checkpoint at the top of the history list");
  } else if (checkpoint.badge !== "恢复前") {
    problems.push(`restore checkpoint badge is "${checkpoint.badge}", expected 恢复前`);
  }
  if (afterRestore.filter((row) => row.source === "manual-save").length < 2) {
    problems.push("restore dropped the manual-save history rows");
  }

  await page.click("#btn-version-history");
  await page.waitForFunction(() => !document.getElementById("version-history-panel"), undefined, {
    timeout: 10_000,
  });

  // Hand the earlier draft back to the flows that follow this one.
  if (previousDraftId) {
    await page.click(`#draft-list .draft-select[data-draft-id="${previousDraftId}"]`);
    await page.waitForFunction(
      (expected) =>
        document
          .querySelector("#draft-list .draft-item.selected .draft-select")
          ?.getAttribute("data-draft-id") === expected,
      previousDraftId,
      { timeout: 10_000 },
    );
  }

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:history-list", "studio:history-preview", "studio:history-restore"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (usedChannels.includes(channel)) problems.push(`history flow invoked ${channel}`);
  }

  return { historyRestored: true };
}
