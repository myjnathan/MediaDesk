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

const ROWS = [
  ["批量甲", "正文甲", "bulk-a"],
  ["批量乙", "正文乙", "bulk-b"],
  ["批量丙", "正文丙", "bulk-c"],
];

function markdownTable() {
  const lines = [
    "| 平台 | 标题 | 正文 | 外部ID |",
    "| --- | --- | --- | --- |",
    ...ROWS.map(([title, body, externalId]) => `| 少数派 | ${title} | ${body} | ${externalId} |`),
  ];
  return lines.join("\n");
}

function localDateKey(iso) {
  const date = new Date(iso);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export async function runBulkImportFlow({ page, app, problems }) {
  await page.waitForSelector("#schedule-bulk-import", { timeout: 10_000 });
  const callsBefore = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  // Three sspai slots on one future Shanghai weekday so the three auto-queued
  // rows land in order and the next-slot preview must jump a whole week.
  const slotPlan = await page.evaluate(async () => {
    const shanghaiNow = new Date(Date.now() + 8 * 3_600_000);
    const base = new Date(
      Date.UTC(shanghaiNow.getUTCFullYear(), shanghaiNow.getUTCMonth(), shanghaiNow.getUTCDate() + 2),
    );
    const dayOfWeek = base.getUTCDay() === 0 ? 7 : base.getUTCDay();
    const slots = [9, 11, 13].map((hour) => ({ dayOfWeek, hour, minute: 0 }));
    const result = await window.creatorhub.invoke("schedule:queue-save", {
      platform: "sspai",
      timezone: "Asia/Shanghai",
      slots,
    });
    return result?.ok
      ? { ok: true, dayOfWeek }
      : { ok: false, error: result?.error ?? null };
  });
  if (!slotPlan.ok) {
    problems.push(`bulk-import slot seeding failed: ${JSON.stringify(slotPlan.error)}`);
    return;
  }

  const previewBefore = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("schedule:queue-state");
    if (!result?.ok) return null;
    return (result.data.previews.sspai ?? []).map((slot) => slot.plannedAt);
  });
  if (!Array.isArray(previewBefore) || previewBefore.length === 0) {
    problems.push(`sspai next-slot preview was empty before import: ${JSON.stringify(previewBefore)}`);
  }

  const table = markdownTable();
  await page.fill("#bulk-import-text", table);
  await page.selectOption("#bulk-import-timezone", "Asia/Shanghai");
  if (!(await page.isChecked("#bulk-import-auto-queue"))) {
    problems.push("批量排期 auto-queue checkbox was not enabled by default");
    await page.check("#bulk-import-auto-queue");
  }

  await page.click("#btn-bulk-import-preview");
  await waitForStatus(page, "bulk-import-status-line", "预览完成");
  await page.waitForFunction(() => document.querySelectorAll("#bulk-import-rows tr").length === 3, undefined, {
    timeout: 10_000,
  });
  const statuses = await page.$$eval("#bulk-import-rows tr", (rows) =>
    rows.map((row) => row.getAttribute("data-status")),
  );
  if (statuses.join(",") !== "ok,ok,ok") {
    problems.push(`bulk-import preview statuses were ${statuses.join(",")}, expected ok,ok,ok`);
  }
  const summaryText = (await page.textContent("#bulk-import-summary")) || "";
  if (!summaryText.includes("可导入 3")) {
    problems.push(`bulk-import summary did not show 3 importable rows: "${summaryText}"`);
  }

  const apiPlan = await page.evaluate(async (text) => {
    const result = await window.creatorhub.invoke("schedule:bulk-import-preview", {
      text,
      timezone: "Asia/Shanghai",
      autoQueue: true,
      updateExisting: false,
    });
    if (!result?.ok) return { error: result?.error ?? null };
    return {
      rows: result.data.plan.rows.map((row) => ({
        status: row.status,
        title: row.title,
        plannedAt: row.plannedAt,
        slotSource: row.slotSource,
      })),
    };
  }, table);
  if (apiPlan.error || !Array.isArray(apiPlan.rows) || apiPlan.rows.length !== 3) {
    problems.push(`bulk-import IPC preview failed: ${JSON.stringify(apiPlan)}`);
    return;
  }
  const seededTimes = apiPlan.rows.map((row) => row.plannedAt);
  if (apiPlan.rows.some((row) => row.status !== "ok" || row.slotSource !== "queue" || !row.plannedAt)) {
    problems.push(`bulk-import IPC preview did not queue all three rows: ${JSON.stringify(apiPlan.rows)}`);
  }

  await page.click("#btn-bulk-import-apply");
  await waitForStatus(page, "bulk-import-status-line", "已导入 3 条");

  const listed = await page.evaluate(async (times) => {
    const result = await window.creatorhub.invoke("schedule:list");
    if (!result?.ok) return { error: result?.error ?? null };
    const items = result.data.items.filter(
      (item) => item.platform === "sspai" && times.includes(item.plannedAt),
    );
    return { items: items.map((item) => ({ id: item.id, status: item.status, plannedAt: item.plannedAt })) };
  }, seededTimes);
  if (listed.error || !Array.isArray(listed.items) || listed.items.length !== 3) {
    problems.push(`bulk-import apply did not create 3 sspai items: ${JSON.stringify(listed)}`);
    return;
  }
  if (listed.items.some((item) => item.status !== "scheduled")) {
    problems.push(`bulk-import items were not all scheduled: ${JSON.stringify(listed.items)}`);
  }

  // Each imported item renders under its own week cell.
  await page.click("#btn-schedule-view-week");
  await page.waitForFunction(() => document.getElementById("schedule-week-view")?.hidden === false);
  for (const item of listed.items) {
    const dateKey = localDateKey(item.plannedAt);
    const selector = `.schedule-day[data-date="${dateKey}"] .schedule-item[data-schedule-id="${item.id}"]`;
    let rendered = false;
    for (let attempt = 0; attempt < 4 && !rendered; attempt += 1) {
      if ((await page.locator(selector).count()) > 0) {
        rendered = true;
        break;
      }
      await page.click("#btn-schedule-next-week");
      await delay(150);
    }
    if (!rendered) problems.push(`bulk-imported item ${item.id} did not render under week cell ${dateKey}`);
  }

  // The next-slot preview must move past the three freshly occupied slots.
  const previewAfter = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("schedule:queue-state");
    if (!result?.ok) return null;
    return (result.data.previews.sspai ?? []).map((slot) => slot.plannedAt);
  });
  if (!Array.isArray(previewAfter) || previewAfter.length === 0) {
    problems.push(`sspai next-slot preview was empty after import: ${JSON.stringify(previewAfter)}`);
  } else if (seededTimes.includes(previewAfter[0])) {
    problems.push(`next-slot preview still pointed at a just-occupied slot: ${previewAfter[0]}`);
  } else if (previewBefore?.length && Date.parse(previewAfter[0]) <= Date.parse(previewBefore[previewBefore.length - 1])) {
    problems.push(
      `next-slot preview did not advance: before=${previewBefore[0]}, after=${previewAfter[0]}`,
    );
  }

  // The queue panel shows the advanced preview after the import refreshed it.
  await page.selectOption("#queue-platform", "sspai");
  if (previewAfter?.length) {
    try {
      await page.waitForFunction(
        (expected) =>
          document
            .querySelector('#queue-preview .queue-preview-item[data-slot-index="0"]')
            ?.getAttribute("data-planned-at") === expected,
        previewAfter[0],
        { timeout: 10_000 },
      );
    } catch {
      problems.push("queue panel preview did not reflect the advanced sspai slots");
    }
  }

  const callsAfter = await app.evaluate(() => globalThis.__mediadeskIpcCalls ?? []);
  const pushCalls = callsAfter
    .slice(callsBefore)
    .filter((channel) => channel === "studio:push-drafts" || channel === "studio:push-drafts-batch");
  if (pushCalls.length > 0) {
    problems.push(`bulk import fired ${pushCalls.length} push IPC calls (Draft-First violated)`);
  }

  return { imported: listed.items.length };
}
