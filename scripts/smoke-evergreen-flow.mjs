async function waitForStatus(page, id, needle, timeoutMs = 10_000) {
  try {
    await page.waitForFunction(
      ({ id: target, needle: text }) =>
        (document.getElementById(target)?.textContent || "").includes(text),
      { id, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(`#${id}`).catch(() => "<missing>");
    throw new Error(`status #${id} never showed "${needle}"; actual: "${actual}"`);
  }
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function markEvergreen(page, draftId) {
  await page.selectOption("#evergreen-platform", "wechat-mp");
  await page.selectOption("#evergreen-draft", draftId);
  await page.fill("#evergreen-interval", "7");
  await page.click("#btn-evergreen-save");
  await waitForStatus(page, "evergreen-status-line", "已加入常青库。");
}

async function configureSlots(page, slotPlan) {
  await page.selectOption("#queue-platform", "wechat-mp");
  await page.waitForFunction(() =>
    document.getElementById("queue-slot-list")?.textContent?.includes("尚未配置时段"),
  );
  await page.fill("#queue-timezone", slotPlan.timezone);
  await page.selectOption("#queue-slot-day", String(slotPlan.day));
  await page.fill("#queue-slot-hour", String(slotPlan.hour));
  await page.fill("#queue-slot-minute", "0");
  await page.click("#btn-queue-add-slot");
  await page.waitForFunction(
    () => document.querySelectorAll("#queue-slot-list .queue-slot").length === 1,
  );
  await page.click("#btn-queue-save");
  await waitForStatus(page, "queue-status-line", "已保存该平台的每周时段。");
}

async function revealWeekCell(page, dateKey) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bounds = await page.evaluate((target) => {
      const days = [...document.querySelectorAll("#schedule-week-grid .schedule-day")];
      return {
        min: days[0]?.getAttribute("data-date") ?? null,
        max: days[days.length - 1]?.getAttribute("data-date") ?? null,
        has: days.some((day) => day.getAttribute("data-date") === target),
      };
    }, dateKey);
    if (bounds.has) return true;
    if (!bounds.min || !bounds.max) return false;
    if (dateKey > bounds.max) await page.click("#btn-schedule-next-week");
    else if (dateKey < bounds.min) await page.click("#btn-schedule-prev-week");
    else return false;
    await delay(160);
  }
  return false;
}

export async function runEvergreenFlow({ page, app, problems }) {
  await page.click("#btn-schedule-view-week");
  await page.waitForFunction(() => document.getElementById("schedule-week-view")?.hidden === false);
  await page.waitForSelector("#schedule-evergreen", { timeout: 10_000 });

  const callsBefore = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  const seeded = await page.evaluate(async () => {
    const drafts = [];
    for (const title of ["常青种子 A", "常青种子 B"]) {
      const result = await window.creatorhub.invoke("drafts:create", {
        title,
        markdown: `# ${title}\n\n正文。`,
      });
      if (!result?.ok) return { error: result?.error ?? null };
      drafts.push({ id: result.data.draft.id, title });
    }
    return { drafts };
  });
  if (seeded.error || !Array.isArray(seeded.drafts)) {
    problems.push(`evergreen seeding failed: ${JSON.stringify(seeded)}`);
    return;
  }
  const firstDraft = seeded.drafts[0];

  try {
    await page.waitForFunction(
      (title) =>
        [...document.querySelectorAll("#evergreen-draft option")].some(
          (option) => option.textContent === title,
        ),
      firstDraft.title,
      { timeout: 10_000 },
    );
  } catch {
    problems.push("evergreen draft select never listed the seeded draft");
  }

  await markEvergreen(page, firstDraft.id);

  const slotPlan = await page.evaluate(() => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    const target = new Date(Date.now() + 90 * 60 * 1000);
    target.setMinutes(0, 0, 0);
    const day = target.getDay() === 0 ? 7 : target.getDay();
    return { timezone, day, hour: target.getHours() };
  });
  await configureSlots(page, slotPlan);

  await page.click("#btn-evergreen-recycle");
  await waitForStatus(page, "evergreen-status-line", "已回收 1 篇");

  const queued = await page.evaluate(async (draftId) => {
    const result = await window.creatorhub.invoke("schedule:list");
    if (!result?.ok) return { error: result?.error ?? null };
    const items = result.data.items.filter(
      (item) => item.platform === "wechat-mp" && item.draftId === draftId && item.status === "scheduled",
    );
    return { items: items.map((item) => ({ id: item.id, plannedAt: item.plannedAt })) };
  }, firstDraft.id);
  if (queued.error || !Array.isArray(queued.items) || queued.items.length !== 1) {
    problems.push(`evergreen recycle did not schedule exactly one item: ${JSON.stringify(queued)}`);
    return;
  }
  const item = queued.items[0];

  const dateKey = await page.evaluate((iso) => {
    const date = new Date(iso);
    const pad = (value) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }, item.plannedAt);

  if (!(await revealWeekCell(page, dateKey))) {
    problems.push(`week view never exposed the recycled slot's day ${dateKey}`);
  } else {
    const selector = `.schedule-day[data-date="${dateKey}"] .schedule-item[data-schedule-id="${item.id}"]`;
    try {
      await page.waitForSelector(selector, { timeout: 8_000 });
      const title = (await page.textContent(`${selector} .schedule-title`)) || "";
      if (!title.includes(firstDraft.title)) {
        problems.push(`recycled row title "${title}" does not show draft "${firstDraft.title}"`);
      }
      const badge = (await page.textContent(`${selector} .evergreen-badge`)) || "";
      if (!badge.includes("常青")) problems.push(`recycled row is missing the 常青 badge ("${badge}")`);
    } catch {
      problems.push(`recycled item never rendered under week cell ${dateKey}`);
    }
  }

  const beforeRepeat = await page.evaluate(async (draftId) => {
    const result = await window.creatorhub.invoke("schedule:list");
    return result?.ok
      ? result.data.items.filter((entry) => entry.platform === "wechat-mp" && entry.draftId === draftId).length
      : -1;
  }, firstDraft.id);

  await page.click("#btn-evergreen-recycle");
  await waitForStatus(page, "evergreen-status-line", "暂无到期");
  const noticeTone = await page.getAttribute("#evergreen-status-line", "data-tone");
  if (noticeTone !== "warn") {
    problems.push(`repeat recycle notice tone is "${noticeTone}", expected "warn"`);
  }

  const afterRepeat = await page.evaluate(async (draftId) => {
    const result = await window.creatorhub.invoke("schedule:list");
    return result?.ok
      ? result.data.items.filter((entry) => entry.platform === "wechat-mp" && entry.draftId === draftId).length
      : -2;
  }, firstDraft.id);
  if (afterRepeat !== beforeRepeat) {
    problems.push(`repeat recycle duplicated slots: ${beforeRepeat} -> ${afterRepeat}`);
  }

  const callsAfter = await app.evaluate(() => globalThis.__mediadeskIpcCalls ?? []);
  const newCalls = callsAfter.slice(callsBefore);
  const pushCalls = newCalls.filter(
    (channel) => channel === "studio:push-drafts" || channel === "studio:push-drafts-batch",
  );
  if (pushCalls.length > 0) {
    problems.push(`evergreen recycle fired ${pushCalls.length} push IPC calls (Draft-First violated)`);
  }

  return { queued: queued.items.length };
}
