// Draft template library smoke: save the open draft as a template with
// {{title}}/{{date}}/{{time}}/{{weekday}}/{{cursor}} plus an unknown {{author}},
// watch the resolved preview warn about the unknown token, create a draft from
// the template with the title/date filled and the caret at the cursor marker,
// insert mid-paragraph without losing the surrounding prose, and confirm the
// list survives a draft switch. The whole flow must stay draft-first: it may
// resolve templates and create drafts, but never schedule, push or publish.
const PUSH_CHANNELS = [
  "studio:push-drafts",
  "studio:push-drafts-batch",
  "schedule:create",
  "schedule:queue-next-slot",
];

const TEMPLATE_NAME = "模板草稿";
const BODY = ["# {{title}}", "", "今天 {{date}} {{time}} {{weekday}}。", "", "{{cursor}}写点东西。{{author}}", ""].join("\n");
const CURSOR_LEAD = "写点东西。";

async function waitForText(page, selector, needle, timeoutMs = 10_000) {
  await page.waitForFunction(
    ({ selector: target, needle: text }) =>
      (document.querySelector(target)?.textContent || "").includes(text),
    { selector, needle },
    { timeout: timeoutMs },
  );
}

async function ensureSelectedDraft(page) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  if ((await page.getAttribute("#btn-save-template", "disabled")) !== null) {
    await page.locator("#draft-list .draft-select").first().click();
    await page.waitForFunction(
      () => document.getElementById("btn-save-template")?.hasAttribute("disabled") === false,
      undefined,
      { timeout: 10_000 },
    );
  }
}

async function caretState(page, selector) {
  return page.evaluate((id) => {
    const node = document.getElementById(id);
    if (!node) return { ok: false };
    return { ok: true, value: node.value, start: node.selectionStart, end: node.selectionEnd };
  }, selector);
}

export async function runTemplatesFlow({ page, app, problems }) {
  await ensureSelectedDraft(page);
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Save the open draft as a template.
  await page.click("#btn-new-draft");
  await waitForText(page, "#draft-status-line", "已新建草稿");
  await page.waitForFunction(
    () => document.getElementById("btn-save-template")?.hasAttribute("disabled") === false,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#draft-title", TEMPLATE_NAME);
  await page.fill("#draft-editor", BODY);
  await page.click("#btn-save-template");

  await page.waitForSelector("#template-panel", { timeout: 10_000 });
  await page.waitForSelector("#template-preview", { timeout: 10_000 });
  await waitForText(page, "#template-status", "已保存为模板");

  const preview = await page.textContent("#template-preview");
  if (!preview.includes(TEMPLATE_NAME)) problems.push("template preview did not fill {{title}}");
  if (!/\d{4}-\d{2}-\d{2}/.test(preview)) problems.push("template preview did not fill {{date}}");
  if (!/星期[一二三四五六日天]/.test(preview)) problems.push("template preview did not fill {{weekday}}");
  if (preview.includes("{{date}}") || preview.includes("{{cursor}}")) {
    problems.push("template preview left a known token unexpanded");
  }
  if ((await page.locator("#template-list .template-item").count()) === 0) {
    problems.push("template library list is empty after saving");
  }
  const warning = page.locator("#template-warning");
  if ((await warning.count()) === 0) {
    problems.push("unknown {{author}} token did not surface a warning");
  } else if (!(await warning.textContent()).includes("author")) {
    problems.push("template warning does not name the unknown variable");
  }

  const templateCount = await page.locator("#template-list .template-item").count();

  // Create a draft from the template: title/date resolve and the caret sits at {{cursor}}.
  await page.click("#btn-new-from-template");
  await waitForText(page, "#draft-status-line", "已从模板新建草稿");
  await page.waitForFunction(
    (name) => document.getElementById("draft-title")?.value === name,
    TEMPLATE_NAME,
    { timeout: 10_000 },
  );
  const created = await caretState(page, "draft-editor");
  if (!created.ok) {
    problems.push("editor textarea missing after creating from template");
  } else {
    if (!created.value.includes(TEMPLATE_NAME)) problems.push("created draft lost the resolved title");
    if (!/\d{4}-\d{2}-\d{2}/.test(created.value)) problems.push("created draft did not resolve {{date}}");
    if (!/星期[一二三四五六日天]/.test(created.value)) problems.push("created draft did not resolve {{weekday}}");
    if (created.value.includes("{{cursor}}")) problems.push("created draft kept the {{cursor}} marker");
    const cursorIndex = created.value.indexOf(CURSOR_LEAD);
    if (cursorIndex < 0) problems.push("created draft is missing the text after {{cursor}}");
    else if (created.start !== cursorIndex) {
      problems.push(`caret was not placed at the cursor marker (start=${created.start}, expected=${cursorIndex})`);
    }
  }

  // Insert the template mid-paragraph: the prose before and after must survive.
  const prose = "第一段前文，第二段后文。";
  await page.fill("#draft-editor", prose);
  const splitAt = prose.indexOf("第二段");
  await page.evaluate((offset) => {
    const node = document.getElementById("draft-editor");
    node.focus();
    node.setSelectionRange(offset, offset);
  }, splitAt);
  await page.click("#btn-insert-template");
  await page.waitForFunction(
    () => document.getElementById("template-panel")?.getAttribute("data-mode") === "insert",
    undefined,
    { timeout: 10_000 },
  );
  await page.locator("#template-list .template-item .template-insert").first().click();
  await waitForText(page, "#template-status", "已插入模板");

  const inserted = await caretState(page, "draft-editor");
  if (!inserted.ok) {
    problems.push("editor textarea missing after inserting a template");
  } else {
    if (!inserted.value.startsWith("第一段前文，")) problems.push("template insert dropped the leading prose");
    if (!inserted.value.endsWith("第二段后文。")) problems.push("template insert dropped the trailing prose");
    if (!inserted.value.includes(TEMPLATE_NAME)) problems.push("inserted template is missing the resolved title");
    if (!/\d{4}-\d{2}-\d{2}/.test(inserted.value)) problems.push("inserted template did not resolve {{date}}");
    if (!inserted.value.slice(inserted.start).startsWith(CURSOR_LEAD)) {
      problems.push("insert caret was not placed at the template cursor");
    }
  }

  // The library keeps its entries when the selected draft changes.
  const currentId = await page.evaluate(() => {
    const selected = document.querySelector("#draft-list .draft-item.selected .draft-select");
    return selected?.getAttribute("data-draft-id") ?? null;
  });
  const other = page.locator(`#draft-list .draft-select:not([data-draft-id="${currentId}"])`).first();
  if ((await other.count()) === 0) {
    problems.push("no other draft to switch to while checking template persistence");
  } else {
    await other.click();
    await page.waitForFunction(
      () => document.getElementById("template-panel") !== null,
      undefined,
      { timeout: 10_000 },
    );
    const afterSwitch = await page.locator("#template-list .template-item").count();
    if (afterSwitch !== templateCount) {
      problems.push(`template list changed across a draft switch (${templateCount} -> ${afterSwitch})`);
    }
    if (!(await page.textContent("#template-list")).includes(TEMPLATE_NAME)) {
      problems.push("template library lost its entry after switching drafts");
    }
  }

  const calls = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["templates:save", "templates:resolve", "drafts:create"]) {
    if (!calls.includes(channel)) problems.push(`template flow never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    const at = calls.indexOf(channel);
    if (at >= 0) {
      const context = calls.slice(Math.max(0, at - 4), at + 3).join(" -> ");
      problems.push(`template flow unexpectedly invoked ${channel} (context: ${context})`);
    }
  }
}
