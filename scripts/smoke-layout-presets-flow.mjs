const SIGNATURE = 'data-divider="numbered"';

async function waitForOutput(page, needle, timeoutMs = 10_000) {
  try {
    await page.waitForFunction(
      (text) => (document.getElementById("wechat-output")?.value || "").includes(text),
      needle,
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.inputValue("#wechat-output").catch(() => "<missing>");
    throw new Error(`wechat output never contained "${needle}"; actual: "${actual.slice(0, 240)}"`);
  }
}

export async function runLayoutPresetsFlow({ page, app, problems }) {
  // The caller has already saved the first draft and is on the Workshop tab.
  await page.waitForSelector("#wechat-presets .wechat-preset", { timeout: 10_000 });
  const presetCount = await page.locator("#wechat-presets .wechat-preset").count();
  if (presetCount !== 5) problems.push(`expected 5 layout presets, found ${presetCount}`);

  await page.click("#wechat-preset-magazine");
  await page.waitForFunction(
    () => document.getElementById("wechat-preview")?.dataset.preset === "magazine",
    undefined,
    { timeout: 10_000 },
  );
  await waitForOutput(page, SIGNATURE);

  await page.fill("#wechat-line-height", "2");
  await page.fill("#wechat-first-line-indent", "2");
  await waitForOutput(page, "line-height:2;");
  await waitForOutput(page, "text-indent:2em;");

  const preview = await page.evaluate(() => {
    const node = document.getElementById("wechat-preview");
    if (!node) return null;
    return {
      preset: node.dataset.preset || "",
      lineHeight: node.style.getPropertyValue("--wechat-line-height").trim(),
      firstLineIndent: node.style.getPropertyValue("--wechat-first-line-indent").trim(),
      paragraphs: node.querySelectorAll(".wechat-preview-paragraph").length,
    };
  });
  if (!preview) {
    problems.push("WeChat preview container #wechat-preview is missing");
  } else {
    if (preview.preset !== "magazine") problems.push(`preview preset is ${preview.preset}, expected magazine`);
    if (preview.lineHeight !== "2") problems.push(`preview line-height var is ${preview.lineHeight}, expected 2`);
    if (preview.firstLineIndent !== "2em") {
      problems.push(`preview first-line-indent var is ${preview.firstLineIndent}, expected 2em`);
    }
    if (preview.paragraphs === 0) problems.push("preview rendered no paragraph blocks");
  }

  const output = await page.inputValue("#wechat-output");
  if (!output.includes(SIGNATURE)) problems.push("generated HTML is missing the numbered divider signature");
  if (!output.includes("line-height:2;")) problems.push("generated HTML is missing line-height:2;");
  if (!output.includes("text-indent:2em;")) problems.push("generated HTML is missing text-indent:2em;");

  await page.click("#btn-copy-wechat");
  await page.waitForTimeout(250);
  const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
  if (copied !== output) {
    problems.push("copied WeChat source does not match #wechat-output");
  }
  if (!copied.includes(SIGNATURE) || !copied.includes("line-height:2;")) {
    problems.push("copied WeChat source is missing the preset signature or layout values");
  }

  // Per-draft persistence: a new draft falls back to defaults, then switching back restores.
  await page.click("#btn-new-draft");
  await page.waitForFunction(
    () => (document.getElementById("draft-status-line")?.textContent || "").includes("已新建草稿"),
    undefined,
    { timeout: 10_000 },
  );
  const defaultChecked = await page.getAttribute("#wechat-preset-minimal", "aria-checked");
  if (defaultChecked !== "true") problems.push("new draft did not reset to the default minimal preset");

  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();
  await page.waitForFunction(
    () =>
      document.getElementById("wechat-preset-magazine")?.getAttribute("aria-checked") === "true" &&
      document.getElementById("wechat-line-height")?.value === "2" &&
      document.getElementById("wechat-first-line-indent")?.value === "2",
    undefined,
    { timeout: 10_000 },
  );
  const restoredPreset = await page.getAttribute("#wechat-preview", "data-preset");
  if (restoredPreset !== "magazine") problems.push(`restored preview preset is ${restoredPreset}`);
}
