// Cross-draft wiki-link E2E: draft A links to draft B and also mentions B's
// title as plain text. Opening B shows A under 链接提及 and the plain text under
// 未链接提及; 转为链接 rewrites A's markdown, the mention moves to 链接提及, and
// clicking the backlink selects A. No Draft-First push may fire.
const TARGET_TITLE = "关联目标草稿";
const SOURCE_TITLE = "关联来源草稿";
const SOURCE_BODY = [
  "开头",
  `参见 [[${TARGET_TITLE}]]。`,
  `另外提及 ${TARGET_TITLE} 作为普通文字。`,
  "结尾",
].join("\n");
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];

async function waitForText(page, selector, needle, timeoutMs = 10_000) {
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

async function waitForEditor(page, expected, timeoutMs = 10_000) {
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    expected,
    { timeout: timeoutMs },
  );
}

async function createDraft(page, title, body) {
  const before = await page.locator("#draft-list .draft-select").count();
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    (count) => document.querySelectorAll("#draft-list .draft-select").length > count,
    before,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    () => document.getElementById("draft-title")?.value === "未命名草稿",
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#draft-title", title);
  await page.fill("#draft-editor", body);
  await waitForEditor(page, body);
  await page.click("#btn-editor-save");
  await waitForText(page, "#editor-status", "已保存");
  await page.waitForFunction(
    () => document.querySelector(".editor-panel .row-between .count")?.textContent === "已同步",
    undefined,
    { timeout: 10_000 },
  );
}

async function draftIdByTitle(page, title) {
  return page.evaluate((value) => {
    const buttons = [...document.querySelectorAll("#draft-list .draft-select")];
    const target = buttons.find((button) => (button.textContent || "").trim() === value);
    return target instanceof HTMLElement ? (target.dataset.draftId ?? null) : null;
  }, title);
}

async function selectDraftByTitle(page, title) {
  await page.evaluate((value) => {
    const buttons = [...document.querySelectorAll("#draft-list .draft-select")];
    const target = buttons.find((button) => (button.textContent || "").trim() === value);
    if (target instanceof HTMLElement) target.click();
  }, title);
  await page.waitForFunction(
    (value) => {
      const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
      return button instanceof HTMLElement && (button.textContent || "").trim() === value;
    },
    title,
    { timeout: 10_000 },
  );
}

async function ensurePanelOpen(page) {
  const open = await page.evaluate(() => Boolean(document.getElementById("backlinks-panel")));
  if (!open) await page.click("#btn-backlinks");
  await page.waitForSelector("#backlinks-panel", { timeout: 10_000 });
}

export async function runLinksFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const priorDraftId = await page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);
  const pushesBefore = await app.evaluate(() =>
    (globalThis.__mediadeskIpcCalls ?? []).flatMap((channel, index) =>
      ["studio:push-drafts", "studio:push-drafts-batch"].includes(channel) ? [index] : [],
    ),
  );

  // Target draft B (no mention of itself).
  await createDraft(page, TARGET_TITLE, "# 目标正文\n\n这里是目标草稿的正文。");
  const targetId = await draftIdByTitle(page, TARGET_TITLE);
  if (!targetId) throw new Error("target draft id was not found in the draft list");

  // Source draft A: one wiki-link to B plus one plain-text mention of B's title.
  await createDraft(page, SOURCE_TITLE, SOURCE_BODY);
  const sourceId = await draftIdByTitle(page, SOURCE_TITLE);
  if (!sourceId) throw new Error("source draft id was not found in the draft list");

  // Open B and the 关联 panel.
  await selectDraftByTitle(page, TARGET_TITLE);
  await ensurePanelOpen(page);
  await page.waitForSelector(
    `#backlinks-panel .backlink-entry[data-draft-id="${sourceId}"]`,
    { timeout: 10_000 },
  );
  const unlinkedSelector = `#backlinks-panel .unlinked-entry[data-draft-id="${sourceId}"]`;
  await page.waitForSelector(unlinkedSelector, { timeout: 10_000 });

  const context = (await page.textContent(unlinkedSelector)) || "";
  if (!context.includes(TARGET_TITLE)) {
    problems.push(`unlinked mention context does not show the title: ${context}`);
  }

  // 转为链接 rewrites A's markdown and opens A in the editor.
  const expectedConverted = SOURCE_BODY.replace(
    `另外提及 ${TARGET_TITLE} 作为`,
    `另外提及 [[${targetId}|${TARGET_TITLE}]] 作为`,
  );
  await page.click(`${unlinkedSelector} [data-convert-mention]`);
  await waitForText(page, "#backlinks-status", "已转为链接");
  await waitForEditor(page, expectedConverted);
  await page.waitForFunction(
    (id) => {
      const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
      return button instanceof HTMLElement && button.dataset.draftId === id;
    },
    sourceId,
    { timeout: 10_000 },
  );

  // Back on B, the mention now appears under 链接提及 and no longer as unlinked.
  await selectDraftByTitle(page, TARGET_TITLE);
  await ensurePanelOpen(page);
  await page.waitForFunction(
    (id) =>
      document.querySelectorAll(`#backlinks-panel .backlink-entry[data-draft-id="${CSS.escape(id)}"]`)
        .length >= 2,
    sourceId,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    (id) =>
      document.querySelectorAll(`#backlinks-panel .unlinked-entry[data-draft-id="${CSS.escape(id)}"]`)
        .length === 0,
    sourceId,
    { timeout: 10_000 },
  );

  // Clicking a backlink entry jumps to the mentioning draft.
  await page.click(`#backlinks-panel .backlink-entry[data-draft-id="${sourceId}"]`);
  await page.waitForFunction(
    (id) => {
      const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
      return button instanceof HTMLElement && button.dataset.draftId === id;
    },
    sourceId,
    { timeout: 10_000 },
  );
  await waitForEditor(page, expectedConverted);

  const after = await app.evaluate((_electron, offset) => {
    const calls = globalThis.__mediadeskIpcCalls ?? [];
    return {
      used: calls.slice(offset),
      pushIndices: calls.flatMap((channel, index) =>
        ["studio:push-drafts", "studio:push-drafts-batch"].includes(channel) ? [index] : [],
      ),
    };
  }, since);
  const pushesAfter = after.pushIndices;
  const usedChannels = after.used;
  if (pushesAfter.join(",") !== pushesBefore.join(",")) {
    problems.push("cross-draft link actions must never trigger a draft push");
  }
  for (const channel of ["links:backlinks", "links:unlinked", "links:convert"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    const at = usedChannels.indexOf(channel);
    if (at >= 0) {
      problems.push(
        `links flow unexpectedly invoked ${channel} at call +${at}/${usedChannels.length}: ` +
          usedChannels.slice(Math.max(0, at - 6), at + 6).join(","),
      );
    }
  }

  if (priorDraftId) {
    await page.evaluate((id) => {
      const button = document.querySelector(`#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`);
      if (button instanceof HTMLElement) button.click();
    }, priorDraftId);
  }

  return { backlinks: 2, converted: 1 };
}
