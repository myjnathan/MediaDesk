// Local 校对 smoke (EXP-044): seed a draft with typos, open the 校对 panel, check
// the finding list and count badge, click a finding to select its exact source
// span, apply one hunk and confirm the panel rescans the remaining findings,
// then ignore a second one. The whole flow is local: no push/schedule IPC runs.
const DRAFT_TITLE = "校对草稿";
const DRAFT_BODY = "# 校对草稿\n\n在次强调，登陆公众号，帐号已就绪。";
const AFTER_APPLY = "# 校对草稿\n\n再次强调，登陆公众号，帐号已就绪。";
const PUSH_SCHEDULE = [
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "schedule:create",
  "schedule:reschedule",
  "schedule:queue-save",
  "schedule:complete",
];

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

export async function runProofreadFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Seed an isolated draft so the shared one is left untouched.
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

  await page.click("#btn-proofread");
  await page.waitForSelector("#proofread-panel", { timeout: 10_000 });
  await page.waitForFunction(
    () => document.querySelectorAll("#proofread-list .proofread-item").length === 3,
    undefined,
    { timeout: 10_000 },
  );
  await waitForText(page, "#proofread-count", "3");

  const listed = await page.evaluate(() =>
    [...document.querySelectorAll("#proofread-list .proofread-item")].map((node) => ({
      rule: node.getAttribute("data-rule-id"),
      start: Number(node.querySelector(".proofread-finding")?.getAttribute("data-start")),
      end: Number(node.querySelector(".proofread-finding")?.getAttribute("data-end")),
    })),
  );
  for (const rule of ["zai-ci", "denglu-login", "zhang-account"]) {
    if (!listed.some((finding) => finding.rule === rule)) {
      problems.push(`校对 panel is missing the ${rule} finding`);
    }
  }

  // Clicking a finding selects exactly its wrong span in the editor.
  await page.click('#proofread-list .proofread-item[data-rule-id="zai-ci"] .proofread-finding');
  const selection = await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    if (!(node instanceof HTMLTextAreaElement)) return null;
    return {
      selected: node.value.slice(node.selectionStart, node.selectionEnd),
      start: node.selectionStart,
      end: node.selectionEnd,
    };
  });
  if (!selection || selection.selected !== "在") {
    problems.push(`clicking the 在次 finding selected "${selection?.selected ?? "<none>"}"`);
  }
  const zai = listed.find((finding) => finding.rule === "zai-ci");
  if (zai && selection && (selection.start !== zai.start || selection.end !== zai.end)) {
    problems.push("校对 finding click did not land on its byte-exact span");
  }

  // 应用 rewrites only that hunk and rescans the remaining findings.
  await page.click('#proofread-list .proofread-item[data-rule-id="zai-ci"] [data-action="apply"]');
  await page.waitForFunction(
    (value) => document.getElementById("draft-editor")?.value === value,
    AFTER_APPLY,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    () => document.querySelectorAll("#proofread-list .proofread-item").length === 2,
    undefined,
    { timeout: 10_000 },
  );
  await waitForText(page, "#proofread-count", "2");
  await waitForText(page, "#proofread-status", "在 → 再");

  const remaining = await page.evaluate(() =>
    [...document.querySelectorAll("#proofread-list .proofread-item")].map((node) =>
      node.getAttribute("data-rule-id"),
    ),
  );
  if (remaining.includes("zai-ci")) problems.push("applied 在 finding is still listed");
  for (const rule of ["denglu-login", "zhang-account"]) {
    if (!remaining.includes(rule)) problems.push(`rescan dropped the ${rule} finding`);
  }

  // 忽略 persists a per-draft whitelist and rescans.
  await page.click(
    '#proofread-list .proofread-item[data-rule-id="denglu-login"] [data-action="ignore"]',
  );
  await page.waitForFunction(
    () => document.querySelectorAll("#proofread-list .proofread-item").length === 1,
    undefined,
    { timeout: 10_000 },
  );
  await waitForText(page, "#proofread-count", "1");
  const lastRule = await page.evaluate(() =>
    document.querySelector("#proofread-list .proofread-item")?.getAttribute("data-rule-id"),
  );
  if (lastRule !== "zhang-account") {
    problems.push(`ignoring 登陆 left "${lastRule ?? "<none>"}" instead of zhang-account`);
  }

  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of [
    "studio:proofread-scan",
    "studio:proofread-apply",
    "studio:proofread-ignore",
  ]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of PUSH_SCHEDULE) {
    if (usedChannels.includes(channel)) problems.push(`proofread flow invoked ${channel}`);
  }

  await page.click("#btn-proofread-close");
  await page.waitForFunction(() => !document.getElementById("proofread-panel"), undefined, {
    timeout: 10_000,
  });

  return { proofreadApplied: 1 };
}
