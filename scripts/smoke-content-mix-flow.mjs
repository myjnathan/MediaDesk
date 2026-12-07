const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function configureMixSlots(page) {
  await page.selectOption("#queue-platform", "xiaohongshu");
  await page.waitForFunction(() =>
    document.getElementById("queue-slot-list")?.textContent?.includes("尚未配置时段"),
  );
  const slotPlan = await page.evaluate(() => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    const target = new Date(Date.now() + 90 * 60 * 1000);
    target.setMinutes(0, 0, 0);
    const day = target.getDay() === 0 ? 7 : target.getDay();
    return { timezone, day, hour: target.getHours() };
  });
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
  return slotPlan;
}

async function waitForAssignment(page, draftId, categoryId) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const assigned = await page.evaluate(async ({ id }) => {
      const result = await window.creatorhub.invoke("schedule:content-mix-get", {
        platform: "xiaohongshu",
        windowDays: 7,
      });
      return result?.ok ? result.data.state.assignments[id] ?? null : "__error__";
    }, { id: draftId });
    if (assigned === categoryId) return true;
    await delay(120);
  }
  return false;
}

async function assignDraft(page, draftId, categoryId) {
  await page.selectOption("#content-mix-draft", draftId);
  await page.selectOption("#content-mix-category", categoryId);
  await page.click("#btn-content-mix-assign");
  return waitForAssignment(page, draftId, categoryId);
}

const barsHas = (page, categoryId, attr, value) =>
  page.waitForFunction(
    ({ id, name, expected }) =>
      document
        .querySelector(`#content-mix-bars [data-category-id="${id}"]`)
        ?.getAttribute(name) === expected,
    { id: categoryId, name: attr, expected: value },
    { timeout: 10_000 },
  );

export async function runContentMixFlow({ page, app, problems }) {
  await page.waitForSelector("#schedule-content-mix", { timeout: 10_000 });
  const callsBefore = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  const seeded = await page.evaluate(async () => {
    const drafts = [];
    for (const title of ["配比种子 干货 A", "配比种子 干货 B", "配比种子 产品 C"]) {
      const result = await window.creatorhub.invoke("drafts:create", {
        title,
        markdown: `# ${title}\n\n正文。`,
      });
      if (!result?.ok) return { error: result?.error ?? null };
      drafts.push({ id: result.data.draft.id, title });
    }
    return { drafts };
  });
  if (seeded.error || !Array.isArray(seeded.drafts) || seeded.drafts.length !== 3) {
    problems.push(`content-mix seeding failed: ${JSON.stringify(seeded)}`);
    return;
  }
  const [howtoA, howtoB, productC] = seeded.drafts;

  try {
    await page.waitForFunction(
      (titles) => {
        const options = [...document.querySelectorAll("#content-mix-draft option")].map(
          (option) => option.textContent,
        );
        return titles.every((title) => options.includes(title));
      },
      seeded.drafts.map((draft) => draft.title),
      { timeout: 10_000 },
    );
  } catch {
    problems.push("content-mix draft select never listed the seeded drafts");
  }

  const slotPlan = await configureMixSlots(page);

  // Keep both 干货 samples on the configured slot weekday so the later weekly
  // takeaways flow does not read them as a paused day.
  const scheduled = await page.evaluate(async (plan) => {
    const now = Date.now();
    const plannedAtFor = (hourOffset) => {
      const hour = (plan.hour + hourOffset) % 24;
      const today = new Date(now);
      const weekday = today.getDay() === 0 ? 7 : today.getDay();
      const candidate = new Date(today);
      candidate.setDate(candidate.getDate() + ((plan.day - weekday + 7) % 7));
      candidate.setHours(hour, 0, 0, 0);
      if (candidate.getTime() <= now + 3_600_000) candidate.setDate(candidate.getDate() + 7);
      return candidate.toISOString();
    };
    return { plannedAt: [plannedAtFor(1), plannedAtFor(2)] };
  }, slotPlan);

  for (const [index, draft] of [howtoA, howtoB].entries()) {
    const created = await page.evaluate(
      async ({ draftId, plannedAt }) => {
        const result = await window.creatorhub.invoke("schedule:create", {
          draftId,
          platform: "xiaohongshu",
          plannedAt,
        });
        return result?.ok ? { ok: true } : { ok: false, error: result?.error ?? null };
      },
      { draftId: draft.id, plannedAt: scheduled.plannedAt[index] },
    );
    if (!created.ok) problems.push(`content-mix howto seed failed: ${JSON.stringify(created)}`);
  }

  await page.selectOption("#content-mix-platform", "xiaohongshu");
  await page.waitForSelector("#content-mix-share-howto", { timeout: 10_000 });
  await page.fill("#content-mix-share-howto", "40");
  await page.fill("#content-mix-share-product", "30");
  await page.fill("#content-mix-share-daily", "20");
  await page.fill("#content-mix-share-engagement", "10");
  await page.click("#btn-content-mix-save");
  await waitForStatus(page, "content-mix-status-line", "已保存内容配比目标。");

  if (!(await assignDraft(page, howtoA.id, "howto"))) {
    problems.push(`tagging draft ${howtoA.id} as howto never persisted`);
  }
  if (!(await assignDraft(page, howtoB.id, "howto"))) {
    problems.push(`tagging draft ${howtoB.id} as howto never persisted`);
  }
  if (!(await assignDraft(page, productC.id, "product"))) {
    problems.push(`tagging draft ${productC.id} as product never persisted`);
  }

  await page.click("#btn-content-mix-save");
  await waitForStatus(page, "content-mix-status-line", "已保存内容配比目标。");
  await barsHas(page, "howto", "data-over", "true");
  await barsHas(page, "product", "data-under", "true");
  const howtoFlag = (await page.textContent('#content-mix-bars [data-category-id="howto"]')) || "";
  if (!howtoFlag.includes("偏多")) problems.push(`howto bar missed the 偏多 flag ("${howtoFlag}")`);
  const howtoShare = await page.getAttribute('#content-mix-bars [data-category-id="howto"]', "data-share");
  if (howtoShare !== "100") problems.push(`howto share is ${howtoShare}, expected 100`);

  await page.click("#btn-content-mix-suggest");
  await barsHas(page, "product", "data-suggested", "true");
  const suggestionText = (await page.textContent("#content-mix-status-line")) || "";
  if (!suggestionText.includes("产品")) {
    problems.push(`suggestion status did not name 产品: "${suggestionText}"`);
  }

  await page.click("#btn-content-mix-fill");
  await waitForStatus(page, "content-mix-status-line", "已为 1 篇草稿加入开放时段");

  const queued = await page.evaluate(async (draftId) => {
    const result = await window.creatorhub.invoke("schedule:list");
    if (!result?.ok) return { error: result?.error ?? null };
    const items = result.data.items.filter(
      (item) => item.platform === "xiaohongshu" && item.draftId === draftId,
    );
    return { items: items.map((item) => ({ id: item.id, status: item.status })) };
  }, productC.id);
  if (queued.error || !Array.isArray(queued.items) || queued.items.length !== 1) {
    problems.push(`content-mix fill did not schedule exactly one product draft: ${JSON.stringify(queued)}`);
  } else if (queued.items[0].status !== "scheduled") {
    problems.push(`content-mix fill produced status "${queued.items[0].status}", expected "scheduled"`);
  }

  const callsAfter = await app.evaluate(() => globalThis.__mediadeskIpcCalls ?? []);
  const pushCalls = callsAfter
    .slice(callsBefore)
    .filter((channel) => channel === "studio:push-drafts" || channel === "studio:push-drafts-batch");
  if (pushCalls.length > 0) {
    problems.push(`content-mix fill fired ${pushCalls.length} push IPC calls (Draft-First violated)`);
  }

  return { queued: Array.isArray(queued.items) ? queued.items.length : 0 };
}
