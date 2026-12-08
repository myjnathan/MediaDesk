// Local marketing-calendar smoke: seed an EXP-023 template and a daily EXP-001
// queue slot, list the upcoming 营销节点 in Today with countdowns/status badges,
// create a draft from a node ({{date}} expands to the node date), then schedule
// that node into the last open slot before nodeDate - leadDays. Strictly
// Draft-First: no push/publish IPC is ever invoked.
const TEMPLATE_NAME = "营销节点模板";
const TEMPLATE_BODY = "# {{title}}\n\n发布于 {{date}}\n";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch", "schedule:queue-next-slot"];
const ALL_WEEK = [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({ dayOfWeek, hour: 9, minute: 0 }));

async function waitForText(page, selector, needle, timeoutMs = 10_000) {
  await page.waitForFunction(
    ({ selector: target, needle: text }) =>
      (document.querySelector(target)?.textContent || "").includes(text),
    { selector, needle },
    { timeout: timeoutMs },
  );
}

function optionPresent(page, selectId, value) {
  return page.waitForFunction(
    ({ id, target }) =>
      [...document.querySelectorAll(`#${id} option`)].some((option) => option.value === target),
    { id: selectId, target: value },
    { timeout: 10_000 },
  );
}

// The furthest-out node is the safest to schedule: nodeDate - leadDays is still
// in the future, so at least one open slot exists strictly before the target.
function maxCountdownNode(page, listSelector) {
  return page.evaluate((selector) => {
    let best = null;
    for (const node of document.querySelectorAll(`${selector} [data-node-id]`)) {
      const countdown = Number(node.getAttribute("data-countdown-number"));
      if (!Number.isFinite(countdown)) continue;
      if (!best || countdown > best.countdown) {
        best = {
          id: node.getAttribute("data-node-id"),
          name: node.getAttribute("data-node-name"),
          date: node.getAttribute("data-node-date"),
          countdown,
        };
      }
    }
    return best;
  }, listSelector);
}

export async function runMarketingCalendarFlow({ page, app, problems }) {
  const seeded = await page.evaluate(
    async ({ name, body, slots }) => {
      const template = await window.creatorhub.invoke("templates:save", { name, body });
      if (!template?.ok) return { error: template?.error ?? { code: "UNKNOWN" } };
      const config = await window.creatorhub.invoke("schedule:queue-save", {
        platform: "wechat-mp",
        timezone: "Asia/Shanghai",
        slots,
      });
      if (!config?.ok) return { error: config?.error ?? { code: "UNKNOWN" } };
      return { templateId: template.data.template.id };
    },
    { name: TEMPLATE_NAME, body: TEMPLATE_BODY, slots: ALL_WEEK },
  );
  if (seeded.error || !seeded.templateId) {
    problems.push(`marketing-calendar seed failed: ${JSON.stringify(seeded.error)}`);
    return;
  }

  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // --- Today: the 营销日历 lists upcoming nodes with countdowns and status badges.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#marketing-calendar", { timeout: 10_000 });
  await page.click("#btn-calendar-refresh");
  await optionPresent(page, "calendar-template", seeded.templateId);
  await page.selectOption("#calendar-template", seeded.templateId);
  await page.waitForSelector("#calendar-node-list .calendar-node", { timeout: 10_000 });

  const nodeRows = await page.evaluate(() =>
    [...document.querySelectorAll("#calendar-node-list .calendar-node")].map((node) => ({
      countdown: node.getAttribute("data-countdown-number"),
      status: node.getAttribute("data-status"),
      tone: node.querySelector(".schedule-status")?.className || "",
      text: node.textContent || "",
    })),
  );
  if (nodeRows.length === 0) problems.push("marketing calendar rendered no upcoming nodes");
  for (const row of nodeRows) {
    if (row.countdown === null || row.status === null) {
      problems.push("calendar node is missing its countdown/status attributes");
    }
    if (!/天|今天|已过/.test(row.text)) {
      problems.push(`calendar node is missing its countdown text: "${row.text}"`);
    }
    if (!row.tone.split(/\s+/).includes("schedule-status")) {
      problems.push(`calendar node status is missing its token class: "${row.tone}"`);
    }
  }

  const createNode = await maxCountdownNode(page, "#calendar-node-list");
  if (!createNode || !createNode.id || !createNode.date) {
    problems.push("marketing calendar has no node to create a draft from");
    return;
  }

  // --- 以此节点新建草稿 opens the expanded draft in the Workshop editor.
  await page.click(
    `#calendar-node-list [data-node-id="${createNode.id}"] [data-action="calendar-create-draft"]`,
  );
  await waitForText(page, "#calendar-status", "已从节点");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    (date) => (document.getElementById("draft-editor")?.value || "").includes(date),
    createNode.date,
    { timeout: 10_000 },
  );
  const draftTitle = await page.inputValue("#draft-title");
  if (draftTitle !== createNode.name) {
    problems.push(`calendar draft title "${draftTitle}" !== node name "${createNode.name}"`);
  }

  const beforeIds = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("schedule:list");
    return result?.ok ? (result.data.items ?? []).map((item) => item.id) : null;
  });
  if (!Array.isArray(beforeIds)) problems.push("schedule:list failed before calendar scheduling");

  // --- 排期到队列 places the draft at the last open slot before nodeDate - leadDays.
  await page.click("#tab-schedule");
  await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#marketing-node-strip", { timeout: 10_000 });
  await optionPresent(page, "calendar-schedule-template", seeded.templateId);
  await page.selectOption("#calendar-schedule-template", seeded.templateId);
  await page.waitForSelector("#marketing-node-list .marketing-node", { timeout: 10_000 });

  const scheduleNode = await maxCountdownNode(page, "#marketing-node-list");
  if (!scheduleNode || !scheduleNode.id) {
    problems.push("marketing node strip has no node to schedule");
    return;
  }
  await page.click(
    `#marketing-node-list [data-node-id="${scheduleNode.id}"] [data-action="calendar-schedule-node"]`,
  );
  await waitForText(page, "#marketing-node-status", "已加入队列");

  const after = await page.evaluate(async (known) => {
    const result = await window.creatorhub.invoke("schedule:list");
    if (!result?.ok) return { error: result?.error ?? { code: "UNKNOWN" } };
    const knownSet = new Set(known);
    return { added: (result.data.items ?? []).filter((item) => !knownSet.has(item.id)) };
  }, beforeIds ?? []);
  if (after.error) {
    problems.push(`schedule:list failed after calendar scheduling: ${JSON.stringify(after.error)}`);
  } else if (!Array.isArray(after.added) || after.added.length === 0) {
    problems.push("calendar schedule-node wrote no new scheduled item");
  } else {
    const item = after.added[0];
    if (item.status !== "scheduled") problems.push(`calendar item status is ${item.status}, expected scheduled`);
    if (item.platform !== "wechat-mp") problems.push(`calendar item platform is ${item.platform}, expected wechat-mp`);
    if (!item.plannedAt) problems.push("calendar item has no plannedAt");
  }

  // --- Calendar channels were exercised; no push/publish path is ever touched.
  const calls = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["calendar:list-nodes", "calendar:create-draft", "calendar:schedule-node"]) {
    if (!calls.includes(channel)) problems.push(`marketing-calendar flow never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (calls.includes(channel)) problems.push(`marketing-calendar flow unexpectedly invoked ${channel}`);
  }
}
