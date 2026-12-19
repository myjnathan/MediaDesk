// Workshop Pi Agent smoke: a prompt with no selected draft must run through
// PiAgentRuntime, render tool-trace chips, expose review-only paragraph hunks,
// clear on reset and abort an in-flight turn without uncaught errors.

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

async function configureStubLlm(page, stub, goodKey) {
  await page.click("#tab-accounts");
  await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-accounts-tab-ai");
  await page.waitForSelector("#llm-form", { timeout: 10_000 });
  await page.fill("#llm-base-url", stub.baseUrl);
  await page.fill("#llm-model", "e2e-model");
  await page.fill("#llm-api-key", goodKey);
  await page.click("#llm-form button[type=submit]");
  await page.waitForFunction(
    () => document.getElementById("llm-api-key")?.value === "",
    undefined,
    { timeout: 10_000 },
  );
  await waitForText(page, "#llm-status", "已配置");
  await page.click("#btn-accounts-tab-platforms");
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
}

async function findDraftId(page, title) {
  return page.evaluate(async (needle) => {
    const result = await window.creatorhub.invoke("workspace:snapshot", undefined);
    const drafts = result?.ok && Array.isArray(result.data?.drafts) ? result.data.drafts : [];
    const draft = drafts.find((item) => item?.title === needle);
    return typeof draft?.id === "string" ? draft.id : "";
  }, title);
}

const PRESETS = [
  ["llm-preset-anthropic", "https://api.anthropic.com", "claude-sonnet-4-5"],
  ["llm-preset-google", "https://generativelanguage.googleapis.com", "gemini-2.5-flash"],
  ["llm-preset-openai", "https://api.openai.com/v1", "gpt-4o-mini"],
  ["llm-preset-ollama", "http://127.0.0.1:11434/v1", "qwen2.5"],
];

async function verifyLlmPresets(page, problems) {
  await page.click("#tab-accounts");
  await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-accounts-tab-ai");
  await page.waitForSelector("#llm-form", { timeout: 10_000 });
  for (const [id, baseUrl, model] of PRESETS) {
    if ((await page.locator(`#${id}`).count()) === 0) {
      problems.push(`Pi preset button #${id} is missing`);
      continue;
    }
    await page.click(`#${id}`);
    await page.waitForFunction(
      ({ expected }) => document.getElementById("llm-model")?.value === expected,
      { expected: model },
      { timeout: 10_000 },
    );
    const actualUrl = await page.inputValue("#llm-base-url");
    if (actualUrl !== baseUrl) {
      problems.push(`Pi preset ${id} base URL ${actualUrl} !== ${baseUrl}`);
    }
  }
}

async function verifyCommandPalette(page, problems) {
  await page.click("#btn-command-palette");
  await page.waitForSelector("#command-palette", { timeout: 10_000 });
  await page.fill("#command-palette-input", "status");
  await page.waitForFunction(
    () =>
      (document.querySelector("#command-palette .command-palette-item.is-active")?.textContent ?? "").includes(
        "status",
      ),
    undefined,
    { timeout: 10_000 },
  );
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    () => (document.getElementById("command-palette-output")?.textContent ?? "").includes("draftsCount"),
    undefined,
    { timeout: 20_000 },
  );
  const output = await page.textContent("#command-palette-output");
  if (!(output ?? "").includes("draftFirstPolicy")) {
    problems.push(`command palette status output is missing draftFirstPolicy: ${output}`);
  }
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.getElementById("command-palette"), undefined, {
    timeout: 10_000,
  });
}

async function readSidebarWidth(page) {
  return page.evaluate(
    () => document.querySelector(".companion-sidebar")?.getBoundingClientRect().width ?? 0,
  );
}

async function verifyLayoutAndResizeGuards(page, problems) {
  // Dock-right: the handle sits on the left edge, so a leftward drag must widen.
  await page.click("#btn-sidebar-side");
  await page.waitForFunction(
    () => document.querySelector(".companion-sidebar")?.getAttribute("data-sidebar-mode") === "dock-right",
    undefined,
    { timeout: 10_000 },
  );
  const initialWidth = await readSidebarWidth(page);
  const handle = page.locator("#sidebar-resize-handle");
  const box = await handle.boundingBox();
  if (!box) {
    problems.push("Sidebar resize handle missing for dock-right pull test");
  } else {
    const midY = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, midY);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 140, midY, { steps: 6 });
    await page.mouse.up();
    const resizedWidth = await readSidebarWidth(page);
    if (resizedWidth < initialWidth + 80) {
      problems.push(`Dock-right leftward pull did not widen: ${initialWidth} -> ${resizedWidth}`);
    }
    await handle.dblclick();
  }
  await page.click("#btn-sidebar-side");
  await page.waitForFunction(
    () => document.querySelector(".companion-sidebar")?.getAttribute("data-sidebar-mode") === "dock-left",
    undefined,
    { timeout: 10_000 },
  );

  // Pet collapse swaps the hero for a status pill, then expands back.
  if (!(await page.isVisible("#btn-pet-collapse"))) {
    await page.click("#btn-muse-nameplate", { position: { x: 22, y: 18 } });
  }
  await page.click("#btn-pet-collapse");
  await page.waitForSelector("#pet-collapsed-pill", { timeout: 10_000 });
  const collapsed = await page.evaluate(
    () => document.querySelector('[data-muse-collapsed="true"]') !== null,
  );
  if (!collapsed) problems.push("Muse stage did not set data-muse-collapsed=true after collapse");
  await page.click("#btn-pet-expand");
  await page.waitForSelector("#pet-collapsed-pill", { state: "detached", timeout: 10_000 });

  // Anti-wrap guards: header, chat actions and draft pills stay single-row compact.
  const issues = await page.evaluate(() => {
    const found = [];
    const title = document.querySelector(".chat-header-title h3");
    const titleHeight = title ? title.getBoundingClientRect().height : 0;
    if (!title || titleHeight > 28) found.push(`.chat-header-title h3 height ${titleHeight}`);
    for (const el of document.querySelectorAll(".chat-msg-action-btn")) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 28) found.push(`.chat-msg-action-btn height ${rect.height}`);
    }
    for (const el of document.querySelectorAll("#draft-list .draft-select")) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 38) found.push(`.draft-select height ${rect.height}`);
    }
    return found;
  });
  for (const issue of issues) problems.push(`Anti-wrap layout guard failed: ${issue}`);
}

async function verifyLocalVideoReel(page, problems) {
  if ((await page.locator("#btn-generate-video").count()) === 0) {
    await page.click("#btn-rail-export");
    await page.waitForSelector("#btn-generate-video", { timeout: 10_000 });
  }
  await page.setInputFiles("#local-video-input", {
    name: "broken.webm", mimeType: "video/webm", buffer: Buffer.from("broken"),
  });
  await page.waitForSelector("#local-video-error", { timeout: 5000 });
  await page.click("#close-local-video");
  await page.waitForSelector("#local-video-player", { state: "detached" });
  await page.click("#btn-generate-video");
  await page.waitForSelector("#video-reel-preview", { timeout: 25_000 });
  const meta = (await page.textContent("#video-reel-meta")) ?? "";
  if (!meta.includes("720×1280")) problems.push(`Video reel meta missing 720×1280: ${meta}`);
  if (!meta.includes("KB")) problems.push(`Video reel meta missing KB size: ${meta}`);
  const href = await page.getAttribute("#btn-download-video", "href");
  if (!(href ?? "").startsWith("blob:")) problems.push(`Video download href not a blob URL: ${href}`);
  await page.waitForSelector("#reel-plan");
  await page.selectOption("#video-reel-aspect", "16:9");
  if (await page.locator("#btn-download-video").count()) problems.push("Old reel remained downloadable after aspect change");
}

export async function runPiAgentFlow({ page, stub, goodKey, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await verifyLlmPresets(page, problems);
  await configureStubLlm(page, stub, goodKey);

  const draftId = await findDraftId(page, "E2E 卡片草稿");
  if (!draftId) {
    problems.push("Pi agent flow could not find the shared E2E draft");
    return;
  }

  // The Pi loop only owns no-draft chat; close the editor so the prompt routes
  // to agent:prompt instead of the selected-draft studio:edit rewrite.
  if ((await page.locator("#btn-editor-close").count()) > 0) {
    await page.click("#btn-editor-close");
  }
  await page.waitForFunction(
    () => !document.getElementById("btn-editor-close"),
    undefined,
    { timeout: 10_000 },
  );

  // 1. A tool call must render a compact trace chip and a review-only diff.
  await page.fill("#chat-input", `PI_EDIT:${draftId}`);
  await page.click("#btn-chat-send");
  const activity = page.locator("#chat-log .chat-activity").last();
  await activity.waitFor({ timeout: 20_000 });
  if (await activity.evaluate((element) => element.open)) problems.push("Tool details should start collapsed");
  await activity.locator("summary").click();
  await page.waitForSelector("#chat-log .chat-tool-chip", { timeout: 20_000 });
  const chips = await page.locator("#chat-log .chat-tool-chip").allTextContents();
  if (!chips.some((text) => text.includes("propose_draft_edit"))) {
    problems.push(`Pi tool trace chip missing propose_draft_edit: ${chips.join(" | ")}`);
  }
  await page.waitForSelector("#chat-diff .chat-diff-hunk", { timeout: 20_000 });
  const hunkCount = await page.locator("#chat-diff .chat-diff-hunk").count();
  if (hunkCount !== 2) problems.push(`Pi diff expected 2 hunks, found ${hunkCount}`);
  await page
    .locator('#chat-diff [data-hunk-id="hunk-1"] button', { hasText: "接受" })
    .click();
  await page
    .locator('#chat-diff [data-hunk-id="hunk-2"] button', { hasText: "拒绝" })
    .click();
  const accepted = await page.getAttribute('#chat-diff [data-hunk-id="hunk-1"]', "data-accepted");
  const rejected = await page.getAttribute('#chat-diff [data-hunk-id="hunk-2"]', "data-accepted");
  if (accepted !== "true") problems.push("Pi diff hunk 1 was not accepted");
  if (rejected !== "false") problems.push("Pi diff hunk 2 was not rejected");
  // Discard so later flows still diff against the untouched draft base.
  await page.click("#btn-discard-diff");
  await page.waitForFunction(() => document.getElementById("chat-diff") === null, undefined, {
    timeout: 10_000,
  });

  // 2. Reset Session clears the transcript and its persisted history.
  await page.click("#btn-chat-reset");
  await page.waitForFunction(
    () => {
      const log = document.getElementById("chat-log");
      if (!log || !(log.textContent ?? "").includes("欢迎使用 MediaDesk")) return false;
      return log.querySelectorAll(".chat-message.user").length === 0;
    },
    undefined,
    { timeout: 10_000 },
  );

  // 3. Abort cancels an in-flight turn without an uncaught error.
  await page.fill("#chat-input", "PI_SLOW 请慢慢生成一段很长的回答");
  await page.click("#btn-chat-send");
  await page.waitForFunction(
    () => document.getElementById("btn-chat-stop")?.disabled === false,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#chat-input", "这一句还没发出");
  await page.press("#chat-input", "Enter");
  if ((await page.inputValue("#chat-input")) !== "这一句还没发出") {
    problems.push("Input was lost while a response was in progress");
  }
  await page.click("#btn-chat-stop");
  await page.waitForFunction(
    () => document.getElementById("btn-chat-stop")?.disabled === true,
    undefined,
    { timeout: 15_000 },
  );
  await waitForText(page, "#chat-log", "已停止生成。");

  // 4. Verify macOS-style sidebar drag-resize, wide toggle, and floating HUD mode.
  const initialWidth = await page.evaluate(
    () => document.querySelector(".companion-sidebar")?.getBoundingClientRect().width ?? 0,
  );
  const handle = page.locator("#sidebar-resize-handle");
  const handleBox = await handle.boundingBox();
  if (!handleBox) {
    problems.push("Sidebar resize handle #sidebar-resize-handle is missing");
  } else {
    await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(handleBox.x + 140, handleBox.y + handleBox.height / 2, { steps: 6 });
    await page.mouse.up();
    const resizedWidth = await page.evaluate(
      () => document.querySelector(".companion-sidebar")?.getBoundingClientRect().width ?? 0,
    );
    if (resizedWidth < initialWidth + 80) {
      problems.push(`Sidebar did not widen on drag: ${initialWidth} -> ${resizedWidth}`);
    }
    await handle.dblclick();
  }
  await page.click("#btn-sidebar-float");
  const floatMode = await page.getAttribute(".companion-sidebar", "data-sidebar-mode");
  if (floatMode !== "floating") {
    problems.push(`Expected floating sidebar mode after toggle, got ${floatMode}`);
  }
  await page.click("#btn-sidebar-float");
  const dockedMode = await page.getAttribute(".companion-sidebar", "data-sidebar-mode");
  if (dockedMode !== "dock-left") {
    problems.push(`Expected dock-left sidebar mode after restore, got ${dockedMode}`);
  }

  // Restore the shared draft selection for the following Phase-2 push flow.
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();
  await page.waitForFunction(
    () => (document.getElementById("draft-editor")?.value ?? "").includes("第一段正文。"),
    undefined,
    { timeout: 10_000 },
  );

  // 5. Layout guards (dock-right leftward pull, pet collapse, anti-wrap) and local reel export.
  await verifyLayoutAndResizeGuards(page, problems);
  await verifyLocalVideoReel(page, problems);

  // 6. ⌘K palette bridges to the MediaDesk CLI, runs `status`, and closes with Escape.
  await verifyCommandPalette(page, problems);
}
