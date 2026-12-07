// Local performance log & weekly takeaways E2E: seed completed schedule items plus
// performance records, then assert the Today 本周复盘 rows are data-backed, the
// Schedule 表现 heatmap reflects the seeded weekday×hour bucket, and 采纳时段
// merges the slot into the queue config / 下一时段 preview without any push IPC.
const RECORD_CHANNELS = ["analytics:overview", "analytics:record-performance", "analytics:apply-bucket"];
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch", "schedule:queue-next-slot"];

async function countChannels(app) {
  return app.evaluate(() => {
    const channels = [
      "analytics:overview",
      "analytics:record-performance",
      "analytics:apply-bucket",
      "studio:push-drafts",
      "studio:push-drafts-batch",
      "schedule:queue-next-slot",
    ];
    const calls = globalThis.__mediadeskIpcCalls ?? [];
    const counts = {};
    for (const channel of channels) counts[channel] = calls.filter((value) => value === channel).length;
    return counts;
  });
}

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

export async function runAnalyticsFlow({ page, app, problems }) {
  const ipcBefore = await countChannels(app);

  const seed = await page.evaluate(async () => {
    const invoke = (channel, payload) => window.creatorhub.invoke(channel, payload);
    const recentUtc = (isoWeekday, hour, weeksAgo) => {
      const now = new Date();
      const date = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hour, 0, 0, 0),
      );
      for (let guard = 0; guard < 60; guard += 1) {
        const daysAhead = (date.getTime() - now.getTime()) / 86_400_000;
        if (date.getUTCDay() === isoWeekday % 7 && daysAhead <= -2) break;
        date.setUTCDate(date.getUTCDate() - 1);
      }
      date.setUTCDate(date.getUTCDate() - 7 * weeksAgo);
      return date.toISOString();
    };
    const createCompleted = async (draftId, platform, plannedAt) => {
      const created = await invoke("schedule:create", { draftId, platform, plannedAt });
      if (!created?.ok) return { error: created?.error ?? { code: "UNKNOWN" } };
      const completed = await invoke("schedule:complete", { id: created.data.item.id });
      if (!completed?.ok) return { error: completed?.error ?? { code: "UNKNOWN" } };
      return { id: created.data.item.id };
    };

    const errors = [];
    // Three completed uisdc posts on the same Wednesday 10:00 UTC bucket (rates 10/20/30%).
    for (let index = 0; index < 3; index += 1) {
      const item = await createCompleted(`E2E 表现 ${index + 1}`, "uisdc", recentUtc(3, 10, index + 1));
      if (item.error) {
        errors.push(item.error);
        continue;
      }
      const recorded = await invoke("analytics:record-performance", {
        itemId: item.id,
        views: 100,
        likes: (index + 1) * 10,
        comments: 0,
        saves: 0,
      });
      if (!recorded?.ok) errors.push(recorded?.error ?? { code: "UNKNOWN" });
    }

    // sspai keeps only a Monday queue slot while a completed post went out on Friday.
    const config = await invoke("schedule:queue-save", {
      platform: "sspai",
      timezone: "UTC",
      slots: [{ dayOfWeek: 1, hour: 9, minute: 0 }],
    });
    if (!config?.ok) errors.push(config?.error ?? { code: "UNKNOWN" });
    const paused = await createCompleted("E2E 暂停日", "sspai", recentUtc(5, 15, 1));
    if (paused.error) errors.push(paused.error);

    // A completed uisdc post logged later through the Schedule quick-entry form.
    const quicklog = await createCompleted("E2E 手动记录", "uisdc", recentUtc(2, 12, 1));
    if (quicklog.error) errors.push(quicklog.error);

    return { errors, quicklogId: quicklog.id ?? null };
  });

  if (seed.errors.length > 0) {
    problems.push(`analytics seed failed: ${JSON.stringify(seed.errors)}`);
    return;
  }
  if (!seed.quicklogId) {
    problems.push("analytics seed did not create the quick-log item");
    return;
  }

  // --- Today: 本周复盘 rows are exactly the data-backed takeaways.
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    () => {
      const kinds = new Set(
        [...document.querySelectorAll("#takeaway-list .takeaway-row")].map((row) =>
          row.getAttribute("data-takeaway-kind"),
        ),
      );
      return ["TOP_POST", "BEST_BUCKET", "PAUSED_DAY"].every((kind) => kinds.has(kind));
    },
    undefined,
    { timeout: 10_000 },
  );
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll("#takeaway-list .takeaway-row")].map((row) => {
      const apply = row.querySelector('[data-action="apply-bucket"]');
      return {
        kind: row.getAttribute("data-takeaway-kind"),
        cls: row.className,
        text: row.textContent || "",
        platform: apply?.getAttribute("data-platform") ?? null,
        day: apply?.getAttribute("data-day") ?? null,
        hour: apply?.getAttribute("data-hour") ?? null,
        timezone: apply?.getAttribute("data-timezone") ?? null,
      };
    }),
  );
  const allowedKinds = new Set(["TOP_POST", "BEST_BUCKET", "PAUSED_DAY"]);
  const unexpectedKinds = rows.map((row) => row.kind).filter((kind) => !allowedKinds.has(kind));
  if (unexpectedKinds.length > 0) {
    problems.push(`unexpected takeaway kinds (fabricated rows?): ${JSON.stringify(unexpectedKinds)}`);
  }
  // Time-of-day can push early-morning queue slots onto the next weekday, adding
  // extra PAUSED_DAY rows for platforms seeded by the schedule/content-mix flows;
  // require the three data-backed kinds rather than a fixed row count.
  for (const kind of ["TOP_POST", "BEST_BUCKET", "PAUSED_DAY"]) {
    if (!rows.some((row) => row.kind === kind)) problems.push(`weekly takeaways missing ${kind}`);
  }
  for (const row of rows) {
    if (!row.cls.split(/\s+/).includes(`takeaway-${String(row.kind).toLowerCase()}`)) {
      problems.push(`takeaway row ${row.kind} is missing its token class: "${row.cls}"`);
    }
  }
  const top = rows.find((row) => row.kind === "TOP_POST");
  if (!top || !top.text.includes("最佳表现") || !top.text.includes("E2E 表现 3") || !top.text.includes("互动率 30%")) {
    problems.push(`TOP_POST row is not data-backed: ${JSON.stringify(top)}`);
  }
  const best = rows.find((row) => row.kind === "BEST_BUCKET");
  if (
    !best ||
    best.platform !== "uisdc" ||
    best.day !== "3" ||
    best.hour !== "10" ||
    best.timezone !== "UTC" ||
    !best.text.includes("样本 3") ||
    !best.text.includes("中位 20%")
  ) {
    problems.push(`BEST_BUCKET row is not data-backed: ${JSON.stringify(best)}`);
  }
  const paused = rows.find((row) => row.kind === "PAUSED_DAY");
  if (!paused || !paused.text.includes("有发布历史但未排入队列")) {
    problems.push(`PAUSED_DAY row is not data-backed: ${JSON.stringify(paused)}`);
  }

  // --- 采纳时段: merges the queue slot, creates no schedule item.
  const scheduleBefore = await page.evaluate(() => window.creatorhub.invoke("schedule:list"));
  await page.click('#takeaway-list li[data-takeaway-kind="BEST_BUCKET"] [data-action="apply-bucket"]');
  await waitForStatus(page, "takeaway-status", "已采纳时段");
  const scheduleAfter = await page.evaluate(() => window.creatorhub.invoke("schedule:list"));
  const beforeCount = scheduleBefore?.ok ? scheduleBefore.data.items.length : -1;
  const afterCount = scheduleAfter?.ok ? scheduleAfter.data.items.length : -2;
  if (afterCount !== beforeCount) {
    problems.push(`采纳时段 changed schedule items: ${beforeCount} -> ${afterCount}`);
  }
  const queueState = await page.evaluate(() => window.creatorhub.invoke("schedule:queue-state"));
  const uisdcConfig = queueState?.ok
    ? queueState.data.configs.find((config) => config.platform === "uisdc")
    : null;
  const hasSlot =
    uisdcConfig?.slots?.some(
      (slot) => slot.dayOfWeek === 3 && slot.hour === 10 && slot.minute === 0,
    ) ?? false;
  if (!hasSlot || uisdcConfig.timezone !== "UTC") {
    problems.push(`采纳时段 did not persist the BEST_BUCKET slot: ${JSON.stringify(uisdcConfig)}`);
  }

  // --- Schedule: 表现 heatmap reflects the seeded bucket.
  await page.click("#tab-schedule");
  await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
  try {
    await page.waitForFunction(
      () => {
        const cell = document.querySelector(
          '#analytics-heatmap .heatmap-cell[data-day="3"][data-hour="10"]',
        );
        return Boolean(cell) && cell.getAttribute("data-count") === "3";
      },
      undefined,
      { timeout: 10_000 },
    );
  } catch {
    problems.push("表现 heatmap does not show the seeded Wednesday 10:00 bucket");
  }
  const median = await page.getAttribute(
    '#analytics-heatmap .heatmap-cell[data-day="3"][data-hour="10"]',
    "data-median",
  );
  if (median !== "0.2") problems.push(`heatmap bucket median is ${median}, expected 0.2`);

  // --- 记录表现 quick-entry records a completed item through the UI.
  const rowSelector = `#quicklog-list .quicklog-row[data-item-id="${seed.quicklogId}"]`;
  await page.waitForSelector(rowSelector, { timeout: 10_000 });
  await page.fill(`${rowSelector} [data-metric="views"]`, "100");
  await page.fill(`${rowSelector} [data-metric="likes"]`, "1");
  await page.fill(`${rowSelector} [data-metric="comments"]`, "0");
  await page.fill(`${rowSelector} [data-metric="saves"]`, "0");
  await page.click(`${rowSelector} [data-action="record-performance"]`);
  await waitForStatus(page, "analytics-log-status", "已记录表现");
  const overview = await page.evaluate(() => window.creatorhub.invoke("analytics:overview"));
  const logged =
    overview?.ok &&
    overview.data.records.some(
      (record) => record.itemId === seed.quicklogId && record.views === 100 && record.likes === 1,
    );
  if (!logged) problems.push("quick-entry did not persist the performance record");

  // --- 下一时段 preview carries the adopted slot for the platform.
  await page.selectOption("#queue-platform", "uisdc");
  try {
    await page.waitForFunction(
      () => {
        const slot = document.querySelector(
          '#queue-slot-list .queue-slot[data-day="3"][data-hour="10"]',
        );
        const preview = [...document.querySelectorAll("#queue-preview .queue-preview-item")];
        return Boolean(slot) && preview.some((item) => item.getAttribute("data-weekday") === "周三");
      },
      undefined,
      { timeout: 10_000 },
    );
  } catch {
    const snapshot = await page.evaluate(() => ({
      slots: [...document.querySelectorAll("#queue-slot-list .queue-slot")].map((item) => ({
        day: item.getAttribute("data-day"),
        hour: item.getAttribute("data-hour"),
      })),
      preview: [...document.querySelectorAll("#queue-preview .queue-preview-item")].map((item) =>
        item.getAttribute("data-weekday"),
      ),
    }));
    problems.push(`下一时段 preview / slot list missing the adopted slot: ${JSON.stringify(snapshot)}`);
  }
  const preview = await page.evaluate(() =>
    [...document.querySelectorAll("#queue-preview .queue-preview-item")].map((item) => ({
      weekday: item.getAttribute("data-weekday"),
      plannedAt: item.getAttribute("data-planned-at"),
    })),
  );
  if (!preview.some((item) => item.weekday === "周三")) {
    problems.push(`下一时段 preview does not include the adopted Wednesday slot: ${JSON.stringify(preview)}`);
  }
  const slotRow = await page.evaluate(
    () =>
      [...document.querySelectorAll("#queue-slot-list .queue-slot")].map((item) => ({
        day: item.getAttribute("data-day"),
        hour: item.getAttribute("data-hour"),
        minute: item.getAttribute("data-minute"),
      })),
  );
  if (!slotRow.some((slot) => slot.day === "3" && slot.hour === "10" && slot.minute === "0")) {
    problems.push(`queue slot list is missing the adopted slot: ${JSON.stringify(slotRow)}`);
  }

  // --- Analytics channels were exercised; no push/publish channel was touched.
  const ipcAfter = await countChannels(app);
  for (const channel of RECORD_CHANNELS) {
    if (!(ipcAfter[channel] > ipcBefore[channel])) {
      problems.push(`analytics flow never invoked ${channel}`);
    }
  }
  for (const channel of PUSH_CHANNELS) {
    if (ipcAfter[channel] !== ipcBefore[channel]) {
      problems.push(
        `analytics flow unexpectedly invoked ${channel} (${ipcBefore[channel]} -> ${ipcAfter[channel]})`,
      );
    }
  }
}
