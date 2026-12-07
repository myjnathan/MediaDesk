// Ray.so-style code card E2E (EXP-016): seed a ```ts fence, select it, generate
// a syntax-highlighted card with line numbers and a filename, save the PNG into
// the local 代码卡片 folder and prove no Draft-First push or schedule write ran.
const DRAFT_TITLE = "代码卡片草稿";
const CODE = 'const x = "hi" // note';
const DRAFT_BODY = ["代码说明。", "", "```ts", CODE, "```", "", "尾注。"].join("\n");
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

export async function runCodeCardFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });

  const priorDraftId = await page.evaluate(() => {
    const button = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return button instanceof HTMLElement ? (button.dataset.draftId ?? null) : null;
  });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Seed a draft containing a fenced TypeScript block.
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

  // Select the whole fenced block, then open the code card panel.
  await page.evaluate(() => {
    const node = document.getElementById("draft-editor");
    if (!(node instanceof HTMLTextAreaElement)) throw new Error("draft editor missing");
    const start = node.value.indexOf("```ts");
    const close = node.value.indexOf("```", start + 3);
    if (start < 0 || close < 0) throw new Error("fence not found");
    node.focus();
    node.setSelectionRange(start, close + 3);
  });
  await page.click("#btn-code-card");
  await page.waitForSelector("#code-card-panel", { timeout: 10_000 });
  await page.waitForSelector("#code-card-preview", { timeout: 20_000 });

  const language = await page.inputValue("#code-card-language");
  if (language !== "ts") problems.push(`code card language is ${language}, expected ts`);

  await page.click("#code-card-line-numbers");
  await page.fill("#code-card-filename", "app.ts");
  await page.waitForFunction(
    () =>
      document.getElementById("code-card-preview")?.getAttribute("data-line-numbers") === "true",
    undefined,
    { timeout: 10_000 },
  );
  await waitForText(page, "#code-card-preview-filename", "app.ts");
  await waitForText(page, "#code-card-preview-size", "×");

  // Highlighted token spans must cover the source line at exact pixel dimensions.
  const shot = await page.evaluate(() => {
    const node = document.getElementById("code-card-preview");
    if (!node) return null;
    const tokens = [...node.querySelectorAll(".code-card-preview-line .code-token")];
    const firstLine = tokens.map((token) => token.textContent || "").join("");
    return {
      width: node.getAttribute("data-width"),
      height: node.getAttribute("data-height"),
      styleWidth: node.style.width,
      styleHeight: node.style.height,
      lineNumbers: node.getAttribute("data-line-numbers"),
      lineCount: node.getAttribute("data-line-count"),
      size: document.getElementById("code-card-preview-size")?.textContent ?? "",
      gutter: node.querySelector(".code-card-preview-gutter")?.textContent ?? "",
      className: tokens.map((token) => token.className).join(" "),
      firstLine,
    };
  });
  if (!shot) {
    problems.push("code card preview is missing");
  } else {
    if (shot.width !== shot.size.split("×")[0]) {
      problems.push(`code card size label ${shot.size} disagrees with width ${shot.width}`);
    }
    if (shot.height !== shot.size.split("×")[1]) {
      problems.push(`code card size label ${shot.size} disagrees with height ${shot.height}`);
    }
    if (shot.styleWidth !== `${shot.width}px` || shot.styleHeight !== `${shot.height}px`) {
      problems.push(
        `code card preview is styled ${shot.styleWidth}×${shot.styleHeight}, expected exact pixels`,
      );
    }
    if (shot.lineNumbers !== "true") problems.push("code card preview lost line numbers");
    if (shot.lineCount !== "1" || shot.gutter !== "1") {
      problems.push(`code card line/gutter count is ${shot.lineCount}/${shot.gutter}, expected 1/1`);
    }
    if (shot.firstLine !== CODE) {
      problems.push(`code card token text ${JSON.stringify(shot.firstLine)} != ${CODE}`);
    }
    for (const kind of ["keyword", "string", "comment"]) {
      if (!shot.className.includes(`code-token-${kind}`)) {
        problems.push(`code card preview has no ${kind} token span`);
      }
    }
  }

  // Repeated render must be byte-identical through the bridge.
  const repeat = await page.evaluate(async () => {
    const payload = {
      code: 'const x = "hi" // note',
      language: "ts",
      ratio: "auto",
      theme: "apple",
      padding: 48,
      lineNumbers: true,
      filename: "app.ts",
      windowChrome: true,
    };
    const first = await window.creatorhub.invoke("studio:code-card-render", payload);
    const second = await window.creatorhub.invoke("studio:code-card-render", payload);
    return {
      ok: first?.ok === true && second?.ok === true,
      identical: first?.data?.html === second?.data?.html,
    };
  });
  if (!repeat.ok) problems.push("repeated code card render failed through the bridge");
  if (!repeat.identical) problems.push("repeated code card render was not byte-identical");

  // Save the PNG to the local 素材库 under 代码卡片.
  await page.click("#btn-code-card-save");
  await waitForText(page, "#code-card-status", "已保存到素材库");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#media-search", "");
  await page.fill("#media-tag-filter", "");
  await page.fill("#media-folder-filter", "代码卡片");
  const expectedName = `code-ts-${shot?.width}x${shot?.height}.png`;
  await page.waitForFunction(
    (name) =>
      [...document.querySelectorAll("#media-grid .media-name")].some(
        (node) => (node.textContent || "").trim() === name,
      ),
    expectedName,
    { timeout: 20_000 },
  );
  const dims = await page.evaluate((name) => {
    const tile = [...document.querySelectorAll("#media-grid .media-name")].find(
      (node) => (node.textContent || "").trim() === name,
    );
    return tile?.closest(".media-tile")?.querySelector(".media-dims")?.textContent ?? "";
  }, expectedName);
  if (!dims.includes(`${shot?.width}×${shot?.height}`)) {
    problems.push(`saved code card dims ${dims} != ${shot?.width}×${shot?.height}`);
  }

  // Draft-First invariant: no push, no schedule write, both code card channels fired.
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:code-card-render", "studio:code-card-save"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`code card flow invoked ${channel}`);
  }

  await page.click("#btn-code-card-close");
  await page.waitForFunction(() => !document.getElementById("code-card-panel"), undefined, {
    timeout: 10_000,
  });
  await page.fill("#media-folder-filter", "");
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );

  if (priorDraftId) {
    await page.evaluate((id) => {
      const button = document.querySelector(
        `#draft-list .draft-select[data-draft-id="${CSS.escape(id)}"]`,
      );
      if (button instanceof HTMLElement) button.click();
    }, priorDraftId);
  }

  return { codeCardsSaved: 1 };
}
