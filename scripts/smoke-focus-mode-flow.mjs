// Focus Mode E2E (EXP-037): seed a multi-paragraph draft, enable 专注模式 with
// the toolbar button and ⌘⇧F, and prove the mirror dims every segment except
// the caret's paragraph, follows the caret into another paragraph, stays
// legible during CJK IME composition, and leaves nothing dimmed when off.
// Draft-First holds: no push or schedule IPC fires.
const DRAFT_TITLE = "专注模式草稿";
const PARAGRAPHS = [
  "第一段：写作者在长稿里容易走神。",
  "",
  "第二段：专注模式只点亮当前这一句。",
  "",
  "第三段：其余文字降低对比度。",
];
const BODY = PARAGRAPHS.join("\n");
const SENTENCE = "第二段：专注模式只点亮当前这一句。";
const FIRST = "第一段：写作者在长稿里容易走神。";
const SHORTCUT = process.platform === "darwin" ? "Meta+Shift+F" : "Control+Shift+F";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];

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

async function setCaret(page, index) {
  await page.evaluate((offset) => {
    const node = document.getElementById("draft-editor");
    if (!(node instanceof HTMLTextAreaElement)) throw new Error("missing #draft-editor");
    node.focus();
    node.setSelectionRange(offset, offset);
    node.dispatchEvent(new Event("select", { bubbles: true }));
  }, index);
}

async function mirrorState(page) {
  return page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    const mirror = document.getElementById("focus-mirror");
    const active = mirror?.querySelector("[data-focus-active]") ?? null;
    const dims = mirror ? [...mirror.querySelectorAll(".focus-dim")] : [];
    return {
      mirrorPresent: mirror !== null,
      mirrorText: mirror?.textContent ?? null,
      value: node instanceof HTMLTextAreaElement ? node.value : null,
      activeText: active?.textContent ?? null,
      activeCount: mirror ? mirror.querySelectorAll("[data-focus-active]").length : 0,
      dimCount: dims.length,
      dimsAreDim: dims.every((item) => item.classList.contains("focus-dim")),
    };
  });
}

export async function runFocusModeFlow({ page, app, problems }) {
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
  await page.waitForFunction(
    () => document.getElementById("btn-focus-mode")?.hasAttribute("disabled") === false,
    undefined,
    { timeout: 10_000 },
  );

  await setCaret(page, BODY.indexOf("第二段") + 2);
  await page.click("#btn-focus-mode");
  await page.waitForSelector("#focus-mirror [data-focus-active]", { timeout: 10_000 });

  const pressed = await page.getAttribute("#btn-focus-mode", "aria-pressed");
  if (pressed !== "true") problems.push(`专注模式 button aria-pressed is ${pressed}, expected true`);

  const enabled = await mirrorState(page);
  if (!enabled.mirrorPresent) problems.push("专注模式 did not render the mirror layer");
  if (enabled.mirrorText !== enabled.value) {
    problems.push("mirror text does not match the textarea content");
  }
  if (enabled.activeCount !== 1) {
    problems.push(`mirror rendered ${enabled.activeCount} active segments, expected exactly 1`);
  }
  if (enabled.activeText !== SENTENCE) {
    problems.push(`active segment is "${enabled.activeText}", expected "${SENTENCE}"`);
  }
  if (enabled.dimCount < 2 || !enabled.dimsAreDim) {
    problems.push(`expected surrounding authored text to carry .focus-dim (got ${enabled.dimCount})`);
  }

  // The textarea stays editable; typing flips the status to 未保存.
  await page.type("#draft-editor", "补");
  await waitForText(page, "#editor-status", "未保存");

  // ⌘⇧F suspends and restores Focus Mode.
  await page.keyboard.press(SHORTCUT);
  await page.waitForFunction(() => !document.getElementById("focus-mirror"), undefined, {
    timeout: 10_000,
  });
  if ((await page.getAttribute("#btn-focus-mode", "aria-pressed")) !== "false") {
    problems.push("快捷键 did not toggle 专注模式 off");
  }
  await page.keyboard.press(SHORTCUT);
  await page.waitForSelector("#focus-mirror [data-focus-active]", { timeout: 10_000 });

  // Clicking into another paragraph moves the active marker there.
  await setCaret(page, 2);
  await page.waitForFunction(
    (expected) =>
      document.querySelector("#focus-mirror [data-focus-active]")?.textContent === expected,
    FIRST,
    { timeout: 10_000 },
  );
  const moved = await mirrorState(page);
  if (moved.activeText !== FIRST) {
    problems.push(`active marker did not move to the first paragraph (got "${moved.activeText}")`);
  }

  // During CJK IME composition the mirror is suspended and the textarea stays opaque.
  await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    if (node) node.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  });
  await page.waitForFunction(() => !document.getElementById("focus-mirror"), undefined, {
    timeout: 10_000,
  });
  const composing = await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    return {
      color: node ? getComputedStyle(node).color : "",
      ghost: node ? node.classList.contains("focus-editor-ghost") : true,
    };
  });
  if (composing.ghost || composing.color === "rgba(0, 0, 0, 0)") {
    problems.push(`textarea text is not opaque during composition (color=${composing.color})`);
  }
  await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    if (node) node.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
  });
  await page.waitForSelector("#focus-mirror [data-focus-active]", { timeout: 10_000 });

  // Toggling off removes every active/dim marker.
  await page.click("#btn-focus-mode");
  await page.waitForFunction(() => !document.getElementById("focus-mirror"), undefined, {
    timeout: 10_000,
  });
  const off = await page.evaluate(() => ({
    mirror: document.getElementById("focus-mirror") !== null,
    active: document.querySelectorAll("[data-focus-active]").length,
    activeClass: document.querySelectorAll(".focus-active").length,
    dim: document.querySelectorAll(".focus-dim").length,
  }));
  if (off.mirror || off.active !== 0 || off.activeClass !== 0 || off.dim !== 0) {
    problems.push(`toggling 专注模式 off left markers: ${JSON.stringify(off)}`);
  }

  const calls = await app.evaluate((offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset), since);
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (calls.includes(channel)) problems.push(`专注模式 unexpectedly invoked ${channel}`);
  }

  // Restore the shared workshop fixture for downstream flows.
  await page
    .locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" })
    .first()
    .click();
  await page.waitForFunction(
    (title) => document.getElementById("draft-title")?.value !== title,
    DRAFT_TITLE,
    { timeout: 10_000 },
  );

  return { focusMode: "paragraph-only mirror, caret follow, IME suspend, clean toggle" };
}
