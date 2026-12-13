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

export async function runQueueFlow({ page, app, problems }) {
  // --- Per-platform weekly slots: save a slot, one-click queue, week-view placement
  await page.click("#btn-schedule-view-queue");
  await page.waitForSelector("#schedule-queue", { timeout: 10_000 });
  await page.waitForFunction(() => Boolean(document.getElementById("queue-draft")?.value), undefined, {
    timeout: 10_000,
  });

  // Pick the next whole hour at least ~30 min ahead, on a weekday slot so the
  // next-open-slot search always lands within 24h in the page's own zone.
  const slotPlan = await page.evaluate(() => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    const target = new Date(Date.now() + 90 * 60 * 1000);
    target.setMinutes(0, 0, 0);
    const day = target.getDay() === 0 ? 7 : target.getDay();
    return { timezone, day, hour: target.getHours() };
  });

  const configureSlot = async (platform) => {
    await page.selectOption("#queue-platform", platform);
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
  };

  await configureSlot("douyin");
  await page.waitForSelector('#queue-preview .queue-preview-item[data-slot-index="0"]', {
    timeout: 10_000,
  });

  const firstPlannedAt = await page.getAttribute(
    '#queue-preview .queue-preview-item[data-slot-index="0"]',
    "data-planned-at",
  );
  if (!firstPlannedAt) problems.push("queue preview exposed no plannedAt before queueing");

  const draftId = await page.inputValue("#queue-draft");
  await page.click("#btn-queue-draft");
  await waitForStatus(page, "queue-status-line", "已加入队列");

  if (firstPlannedAt) {
    try {
      await page.waitForFunction(
        (previous) => {
          const first = document.querySelector(
            '#queue-preview .queue-preview-item[data-slot-index="0"]',
          );
          return Boolean(first) && first.getAttribute("data-planned-at") !== previous;
        },
        firstPlannedAt,
        { timeout: 10_000 },
      );
    } catch {
      problems.push("下一时段 preview did not advance past the queued slot");
    }

    const queued = await page.evaluate(async (plannedAt) => {
      const result = await window.creatorhub.invoke("schedule:list");
      if (!result?.ok) return { error: result?.error ?? null };
      const item = result.data.items.find(
        (entry) => entry.plannedAt === plannedAt && entry.platform === "douyin",
      );
      return { item: item ? { id: item.id, status: item.status } : null };
    }, firstPlannedAt);
    if (!queued?.item || queued.item.status !== "scheduled") {
      problems.push(`queued draft did not create a scheduled item: ${JSON.stringify(queued)}`);
    } else {
      const dateKey = await page.evaluate((iso) => {
        const date = new Date(iso);
        const pad = (value) => String(value).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
      }, firstPlannedAt);
      await page.click("#btn-schedule-view-week");
      await page.waitForFunction(() => document.getElementById("schedule-week-view")?.hidden === false);
      const selector = `.schedule-day[data-date="${dateKey}"] .schedule-item[data-schedule-id="${queued.item.id}"]`;
      let rendered = false;
      for (let attempt = 0; attempt < 2 && !rendered; attempt += 1) {
        try {
          await page.waitForSelector(selector, { timeout: attempt === 0 ? 6_000 : 4_000 });
          rendered = true;
        } catch {
          await page.click("#btn-schedule-next-week");
          await delay(150);
        }
      }
      if (!rendered) problems.push(`queued item did not render under week cell ${dateKey}`);
      await page.click("#btn-schedule-view-queue");
      await page.waitForSelector("#schedule-queue", { timeout: 10_000 });
    }
  }

  // --- Guardrail: exhausting the horizon returns a clear message, never double-books
  await configureSlot("x");
  const auditBefore = await app.evaluate(() => (globalThis.__mediadeskIpcAudit ?? []).length);
  const fill = await page.evaluate(async (id) => {
    let queued = 0;
    for (; queued < 20; queued += 1) {
      const result = await window.creatorhub.invoke("schedule:queue-next-slot", {
        draftId: id,
        platform: "x",
      });
      if (!result?.ok) return { queued, error: result?.error ?? null };
    }
    return { queued, error: null };
  }, draftId);
  if (!fill.error || !/已全部占满/.test(fill.error.message ?? "")) {
    problems.push(`queue exhaustion did not surface the guardrail message: ${JSON.stringify(fill)}`);
  }
  if (fill.queued < 1) problems.push("queue exhaustion filled no slots before failing");

  const beforeUi = await page.evaluate(() => window.creatorhub.invoke("schedule:list"));
  await page.click("#btn-queue-draft");
  try {
    await page.waitForFunction(
      () => (document.getElementById("queue-status-line")?.textContent ?? "").includes("已全部占满"),
      undefined,
      { timeout: 10_000 },
    );
  } catch {
    problems.push(`queue-full guardrail message missing in the UI: "${await page.textContent("#queue-status-line")}"`);
  }
  const tone = await page.getAttribute("#queue-status-line", "data-tone");
  if (tone !== "error") problems.push(`queue-full status tone is ${tone}, expected error`);

  const afterUi = await page.evaluate(() => window.creatorhub.invoke("schedule:list"));
  const beforeCount = beforeUi?.ok ? beforeUi.data.items.length : -1;
  const afterCount = afterUi?.ok ? afterUi.data.items.length : -2;
  const filled = afterUi?.ok ? afterUi.data.items.filter((item) => item.platform === "x").length : -3;
  if (afterCount !== beforeCount) {
    problems.push(`queue-full double-booked: item count ${beforeCount} -> ${afterCount}`);
  }
  if (filled !== fill.queued) {
    problems.push(`expected ${fill.queued} x-platform schedule items, found ${filled}`);
  }

  // The only IPC failures this flow may cause are the expected queue-full refusals.
  const auditAll = await app.evaluate(() => globalThis.__mediadeskIpcAudit ?? []);
  const auditNew = auditAll.slice(auditBefore);
  const isExpected = (entry) =>
    entry.channel === "schedule:queue-next-slot" && entry.code === "SCHEDULE_INVALID";
  const expected = auditNew.filter(isExpected);
  const unexpected = auditNew.filter((entry) => !isExpected(entry));
  for (const entry of unexpected) problems.push(`ipc failure: ${entry.channel} -> ${entry.code}`);
  if (expected.length !== 2) {
    problems.push(`expected 2 queue guardrail refusals, saw ${expected.length}`);
  }
  return { guardrailRefusals: expected.length };
}
