// Local idea-inbox smoke: capture an idea with a tag in Today, filter by that
// tag, convert it to a draft (Workshop opens with the prefilled title), find the
// card in 草稿 on return, then 排期 it into the next open EXP-001 slot. Strictly
// Draft-First: no push/publish IPC is ever invoked.
const IDEA_TITLE = "E2E 灵感：慢下来写作";
const IDEA_NOTE = "从一个真实的慢写作场景出发，写一篇方法文。";
const IDEA_TAG = "e2e灵感";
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

export async function runIdeaInboxFlow({ page, app, problems }) {
  const seeded = await page.evaluate(
    async ({ slots, title }) => {
      const config = await window.creatorhub.invoke("schedule:queue-save", {
        platform: "wechat-mp",
        timezone: "Asia/Shanghai",
        slots,
      });
      if (!config?.ok) return { error: config?.error ?? { code: "UNKNOWN" } };
      const listed = await window.creatorhub.invoke("ideas:list", {});
      for (const idea of listed?.ok ? listed.data.ideas ?? [] : []) {
        if (idea.title === title) {
          await window.creatorhub.invoke("ideas:delete", { id: idea.id });
        }
      }
      return {};
    },
    { slots: ALL_WEEK, title: IDEA_TITLE },
  );
  if (seeded.error) {
    problems.push(`idea-inbox seed failed: ${JSON.stringify(seeded.error)}`);
    return;
  }

  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // --- Today: capture an idea with a tag and see it land in 灵感.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#idea-inbox", { timeout: 10_000 });
  await page.fill("#idea-title", IDEA_TITLE);
  await page.fill("#idea-note", IDEA_NOTE);
  await page.fill("#idea-tags", IDEA_TAG);
  await page.click("#btn-idea-create");
  await waitForText(page, "#idea-inbox-status", "已收进灵感");

  const cardSelector = `#idea-column-inbox .idea-card[data-idea-title="${IDEA_TITLE}"]`;
  await page.waitForSelector(cardSelector, { timeout: 10_000 });
  const ideaId = await page.$eval(cardSelector, (card) => card.getAttribute("data-idea-id") ?? "");
  if (!ideaId) {
    problems.push("captured idea card has no data-idea-id");
    return;
  }
  const tagChip = await page.$eval(cardSelector, (card) =>
    (card.querySelector(".idea-tag")?.textContent || "").trim(),
  );
  if (tagChip !== IDEA_TAG) problems.push(`idea card tag chip "${tagChip}" !== "${IDEA_TAG}"`);

  // --- Tag filter keeps the tagged card; a miss search empties the column.
  await optionPresent(page, "idea-tag-filter", IDEA_TAG);
  await page.selectOption("#idea-tag-filter", IDEA_TAG);
  await page.waitForSelector(cardSelector, { timeout: 10_000 });
  await page.fill("#idea-search", "不存在的搜索词xyz");
  await page.waitForFunction(
    ({ selector }) => !document.querySelector(selector),
    { selector: cardSelector },
    { timeout: 10_000 },
  );
  await page.fill("#idea-search", "");
  await page.selectOption("#idea-tag-filter", "");
  await page.waitForSelector(cardSelector, { timeout: 10_000 });

  const beforeDrafts = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("workspace:snapshot");
    return result?.ok ? (result.data.drafts ?? []).map((draft) => draft.id) : null;
  });
  if (!Array.isArray(beforeDrafts)) problems.push("workspace:snapshot failed before idea conversion");

  // --- 转为草稿 opens the Workshop editor with the idea title/note prefilled.
  await page.click(`.idea-card[data-idea-id="${ideaId}"] [data-action="idea-convert"]`);
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    (title) => (document.getElementById("draft-title")?.value ?? "") === title,
    IDEA_TITLE,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    (note) => (document.getElementById("draft-editor")?.value ?? "").includes(note),
    IDEA_NOTE,
    { timeout: 10_000 },
  );

  const afterConvert = await page.evaluate(async (known) => {
    const result = await window.creatorhub.invoke("workspace:snapshot");
    if (!result?.ok) return { error: result?.error ?? { code: "UNKNOWN" } };
    const knownSet = new Set(known);
    return {
      created: (result.data.drafts ?? []).filter((draft) => !knownSet.has(draft.id)),
    };
  }, beforeDrafts ?? []);
  if (afterConvert.error) {
    problems.push(`workspace:snapshot failed after conversion: ${JSON.stringify(afterConvert.error)}`);
    return;
  }
  const created = afterConvert.created ?? [];
  if (created.length !== 1) {
    problems.push(`idea conversion created ${created.length} drafts, expected exactly 1`);
    return;
  }
  const draftId = created[0].id;

  // --- Back on Today the card now sits in 草稿, inbox is empty of it.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  const draftCardSelector = `#idea-column-draft .idea-card[data-idea-id="${ideaId}"]`;
  await page.waitForSelector(draftCardSelector, { timeout: 10_000 });
  const stillInbox = await page.$(`#idea-column-inbox .idea-card[data-idea-id="${ideaId}"]`);
  if (stillInbox) problems.push("converted idea still appears in the 灵感 column");

  // --- 排期 writes the next open EXP-001 slot; no auto-push.
  const nextSlot = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("schedule:queue-state");
    if (!result?.ok) return null;
    return (result.data.previews?.["wechat-mp"] ?? [])[0]?.plannedAt ?? null;
  });
  if (!nextSlot) problems.push("queue-state exposed no upcoming wechat-mp slot");

  const knownItems = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("schedule:list");
    return result?.ok ? (result.data.items ?? []).map((item) => item.id) : null;
  });
  if (!Array.isArray(knownItems)) problems.push("schedule:list failed before idea scheduling");

  await page.click(`#idea-column-draft .idea-card[data-idea-id="${ideaId}"] [data-action="idea-schedule"]`);
  await waitForText(page, "#idea-inbox-status", "已排期");
  await page.waitForSelector(
    `#idea-column-scheduled .idea-card[data-idea-id="${ideaId}"]`,
    { timeout: 10_000 },
  );

  const scheduled = await page.evaluate(async (known) => {
    const result = await window.creatorhub.invoke("schedule:list");
    if (!result?.ok) return { error: result?.error ?? { code: "UNKNOWN" } };
    const knownSet = new Set(known);
    return { added: (result.data.items ?? []).filter((item) => !knownSet.has(item.id)) };
  }, knownItems ?? []);
  if (scheduled.error) {
    problems.push(`schedule:list failed after idea scheduling: ${JSON.stringify(scheduled.error)}`);
  } else if (!Array.isArray(scheduled.added) || scheduled.added.length !== 1) {
    problems.push(`idea scheduling wrote ${scheduled.added?.length ?? 0} items, expected exactly 1`);
  } else {
    const item = scheduled.added[0];
    if (item.status !== "scheduled") problems.push(`idea item status is ${item.status}, expected scheduled`);
    if (item.platform !== "wechat-mp") problems.push(`idea item platform is ${item.platform}, expected wechat-mp`);
    if (item.draftId !== draftId) problems.push(`idea item draftId ${item.draftId} !== converted draft ${draftId}`);
    if (nextSlot && item.plannedAt !== nextSlot) {
      problems.push(`idea item plannedAt "${item.plannedAt}" !== next open slot "${nextSlot}"`);
    }
  }

  const ideaState = await page.evaluate(async (title) => {
    const result = await window.creatorhub.invoke("ideas:list", { search: title });
    const idea = result?.ok ? (result.data.ideas ?? []).find((entry) => entry.title === title) : null;
    return idea ? { status: idea.status, draftId: idea.draftId, scheduleItemId: idea.scheduleItemId } : null;
  }, IDEA_TITLE);
  if (!ideaState) {
    problems.push("idea disappeared after scheduling");
  } else {
    if (ideaState.status !== "scheduled") problems.push(`idea status is ${ideaState.status}, expected scheduled`);
    if (ideaState.draftId !== draftId) problems.push("idea draftId does not match the converted draft");
    if (!ideaState.scheduleItemId) problems.push("idea is missing its linked scheduleItemId");
  }

  // --- The whole flow is Draft-First: no push/publish channel is ever touched.
  const calls = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["ideas:create", "ideas:convert-to-draft", "ideas:schedule"]) {
    if (!calls.includes(channel)) problems.push(`idea-inbox flow never invoked ${channel}`);
  }
  for (const channel of PUSH_CHANNELS) {
    if (calls.includes(channel)) problems.push(`idea-inbox flow unexpectedly invoked ${channel}`);
  }
}
