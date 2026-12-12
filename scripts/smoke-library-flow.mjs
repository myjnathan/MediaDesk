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

function localDateKey(iso) {
  const date = new Date(iso);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function seedLibrary(page, problems) {
  const seeded = await page.evaluate(async () => {
    const pad = (value) => String(value).padStart(2, "0");
    const key = (offset) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    };
    const make = async (title, body) => {
      const result = await window.creatorhub.invoke("drafts:create", {
        title,
        markdown: `# ${title}\n\n${body}`,
      });
      return result?.ok ? { id: result.data.draft.id, title } : { error: result?.error ?? null };
    };
    const dueA = await make("稿件总表 本周 A", "一二三".repeat(20));
    const dueB = await make("稿件总表 本周 B", "一二三四五".repeat(28));
    const farC = await make("稿件总表 远期 C", "一二三四五六七".repeat(37));
    if (dueA.error || dueB.error || farC.error) {
      return { error: dueA.error ?? dueB.error ?? farC.error };
    }
    const goals = [];
    for (const [draft, offset] of [
      [dueA, 2],
      [dueB, 4],
      [farC, 40],
    ]) {
      const result = await window.creatorhub.invoke("goals:set-deadline", {
        draftId: draft.id,
        targetWords: 5000,
        deadline: key(offset),
      });
      if (!result?.ok) goals.push({ draftId: draft.id, error: result?.error ?? null });
    }
    const assignErrors = [];
    for (const draft of [dueA, dueB]) {
      const result = await window.creatorhub.invoke("schedule:content-mix-assign", {
        platform: "xiaohongshu",
        draftId: draft.id,
        categoryId: "howto",
      });
      if (!result?.ok) assignErrors.push({ draftId: draft.id, error: result?.error ?? null });
    }
    return { draftIds: { dueA: dueA.id, dueB: dueB.id, farC: farC.id }, goals, assignErrors };
  });
  if (seeded.error || !seeded.draftIds) {
    problems.push(`library seeding failed: ${JSON.stringify(seeded)}`);
    return null;
  }
  if (seeded.goals.length > 0) {
    problems.push(`library deadline seeding failed: ${JSON.stringify(seeded.goals)}`);
  }
  if (seeded.assignErrors.length > 0) {
    problems.push(`library platform assignment failed: ${JSON.stringify(seeded.assignErrors)}`);
  }
  return seeded.draftIds;
}

async function ensureWeekCell(page, dateKey, scheduleId) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bounds = await page.evaluate((target) => {
      const days = [...document.querySelectorAll("#schedule-week-grid .schedule-day")];
      return {
        min: days[0]?.getAttribute("data-date") ?? null,
        max: days[days.length - 1]?.getAttribute("data-date") ?? null,
        has: days.some((day) => day.getAttribute("data-date") === target),
      };
    }, dateKey);
    if (bounds.has) break;
    if (!bounds.min || !bounds.max) break;
    if (dateKey > bounds.max) await page.click("#btn-schedule-next-week");
    else if (dateKey < bounds.min) await page.click("#btn-schedule-prev-week");
    else break;
    await delay(160);
  }
  return page
    .locator(
      `.schedule-day[data-date="${dateKey}"] .schedule-item[data-schedule-id="${scheduleId}"]`,
    )
    .count();
}

export async function runLibraryFlow({ page, app, problems }) {
  const ids = await seedLibrary(page, problems);
  if (!ids) return { scheduled: 0 };

  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-draft-library");
  await page.waitForSelector("#draft-library-panel", { timeout: 10_000 });
  await page.waitForSelector('#library-view-tabs [data-view-id="builtin:due-this-week"]', {
    timeout: 10_000,
  });

  // --- 本周到期 view: only drafts inside the 7-day deadline window
  await page.click('#library-view-tabs [data-view-id="builtin:due-this-week"]');
  try {
    await page.waitForFunction(
      (draftIds) => {
        const idsOnPage = [...document.querySelectorAll("#library-table tr[data-draft-id]")].map(
          (row) => row.getAttribute("data-draft-id"),
        );
        return draftIds.every((id) => idsOnPage.includes(id));
      },
      [ids.dueA, ids.dueB],
      { timeout: 10_000 },
    );
  } catch {
    problems.push("本周到期 view never listed the two due seeded drafts");
  }
  const farVisible = await page.locator(`#library-table tr[data-draft-id="${ids.farC}"]`).count();
  if (farVisible !== 0) problems.push("本周到期 view listed the far-deadline draft");
  const dueCounts = await page.evaluate(() => {
    const rows = document.querySelectorAll("#library-table tr[data-draft-id]").length;
    const text = document.getElementById("library-total")?.textContent ?? "";
    const match = text.match(/共\s*(\d+)\s*篇/);
    return { rows, total: match ? Number(match[1]) : -1, text };
  });
  if (dueCounts.rows === 0 || dueCounts.rows !== dueCounts.total) {
    problems.push(`本周到期 count mismatch: ${JSON.stringify(dueCounts)}`);
  }

  // --- Sort by 字数: descending, due B (longer) before due A
  await page.click("#library-sort-wordCount");
  try {
    await page.waitForFunction(
      ({ a, b }) => {
        const order = [...document.querySelectorAll("#library-table tr[data-draft-id]")].map((row) =>
          row.getAttribute("data-draft-id"),
        );
        return order.includes(a) && order.includes(b) && order.indexOf(b) < order.indexOf(a);
      },
      { a: ids.dueA, b: ids.dueB },
      { timeout: 10_000 },
    );
  } catch {
    problems.push("sorting by 字数 did not reorder the due rows");
  }
  const wordCounts = await page.evaluate(() =>
    [...document.querySelectorAll("#library-table tr[data-draft-id]")].map((row) =>
      Number(row.getAttribute("data-word-count")),
    ),
  );
  for (let index = 1; index < wordCounts.length; index += 1) {
    if (wordCounts[index] > wordCounts[index - 1]) {
      problems.push(`字数 sort is not descending: ${wordCounts.join(", ")}`);
      break;
    }
  }

  // --- Bulk select and queue into the next open EXP-001 slots
  for (const draftId of [ids.dueA, ids.dueB]) {
    await page.click(`#library-table tr[data-draft-id="${draftId}"] .library-row-select`);
  }
  await page.waitForFunction(
    () => (document.getElementById("library-total")?.textContent ?? "").includes("已选 2"),
    undefined,
    { timeout: 10_000 },
  );

  const callsBefore = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);
  await page.click("#btn-library-queue");
  try {
    await waitForStatus(page, "draft-library-status-line", "已加入排期队列");
  } catch {
    const text = await page.textContent("#draft-library-status-line").catch(() => "<missing>");
    problems.push(`bulk queue did not schedule the selected drafts: "${text}"`);
  }

  const scheduled = await page.evaluate(async (draftIds) => {
    const result = await window.creatorhub.invoke("schedule:list");
    if (!result?.ok) return { error: result?.error ?? null };
    const items = result.data.items
      .filter((item) => draftIds.includes(item.draftId))
      .map((item) => ({
        id: item.id,
        draftId: item.draftId,
        status: item.status,
        platform: item.platform,
        plannedAt: item.plannedAt,
      }));
    return { items };
  }, [ids.dueA, ids.dueB]);
  if (scheduled.error || !Array.isArray(scheduled.items) || scheduled.items.length !== 2) {
    problems.push(`bulk queue did not create exactly two schedule items: ${JSON.stringify(scheduled)}`);
    return { scheduled: 0 };
  }
  for (const item of scheduled.items) {
    if (item.status !== "scheduled" || item.platform !== "xiaohongshu" || !item.plannedAt) {
      problems.push(`queued item is not a scheduled xiaohongshu slot: ${JSON.stringify(item)}`);
    }
  }

  const callsAfter = await app.evaluate(() => globalThis.__mediadeskIpcCalls ?? []);
  const pushCalls = callsAfter
    .slice(callsBefore)
    .filter(
      (channel) =>
        channel === "studio:push-drafts" ||
        channel === "studio:push-drafts-batch" ||
        channel === "x:open-composer",
    );
  if (pushCalls.length > 0) {
    problems.push(`library queue fired ${pushCalls.length} push/publish IPC calls (Draft-First violated)`);
  }

  // --- Schedule week view renders the queued items
  await page.click("#tab-schedule");
  await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-schedule-view-week");
  await page.waitForFunction(() => document.getElementById("schedule-week-view")?.hidden === false);
  const targets = scheduled.items
    .map((item) => ({ ...item, dateKey: localDateKey(item.plannedAt) }))
    .sort((left, right) => (left.dateKey < right.dateKey ? -1 : left.dateKey > right.dateKey ? 1 : 0));
  for (const target of targets) {
    const rendered = await ensureWeekCell(page, target.dateKey, target.id);
    if (rendered === 0) {
      problems.push(`queued item ${target.id} did not render under week cell ${target.dateKey}`);
    }
  }

  // --- Named view with a platform filter survives a panel close/reopen
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  if (!(await page.locator("#draft-library-panel").isVisible())) {
    await page.click("#btn-draft-library");
    await page.waitForSelector("#draft-library-panel", { timeout: 10_000 });
  }
  await page.selectOption("#library-filter-platform", "xiaohongshu");
  await page.waitForFunction(
    () => {
      const rows = [...document.querySelectorAll("#library-table tr[data-draft-id]")];
      return rows.length > 0 && rows.every((row) => row.getAttribute("data-platform") === "xiaohongshu");
    },
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#library-view-name", "总表小红书");
  await page.click("#btn-library-save-view");
  await waitForStatus(page, "draft-library-status-line", "已保存视图");

  const savedViewId = await page.evaluate(() => {
    const tab = [...document.querySelectorAll("#library-view-tabs [data-view-id]")].find((entry) =>
      (entry.textContent ?? "").includes("总表小红书"),
    );
    return tab ? tab.getAttribute("data-view-id") : null;
  });
  if (!savedViewId) problems.push("saved view never appeared in the view tabs");

  const persisted = await page.evaluate(async () => {
    const result = await window.creatorhub.invoke("library:view-list");
    return result?.ok ? result.data.views : null;
  });
  const saved = Array.isArray(persisted)
    ? persisted.find((view) => view.name === "总表小红书")
    : null;
  if (!saved || saved.filter?.platform !== "xiaohongshu") {
    problems.push(`saved view did not persist its platform filter: ${JSON.stringify(saved)}`);
  }

  await page.click("#tab-schedule");
  await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-library-close");
  await page.waitForSelector("#draft-library-panel", { state: "detached", timeout: 10_000 });
  await page.click("#btn-draft-library");
  await page.waitForSelector("#draft-library-panel", { timeout: 10_000 });
  if (savedViewId) {
    try {
      await page.waitForSelector(`#library-view-tabs [data-view-id="${savedViewId}"]`, {
        timeout: 10_000,
      });
    } catch {
      problems.push("saved view was not listed after closing and reopening the panel");
    }
    await page.click(`#library-view-tabs [data-view-id="${savedViewId}"]`);
  }
  try {
    await page.waitForFunction(
      (draftId) =>
        [...document.querySelectorAll("#library-table tr[data-draft-id]")].some(
          (row) =>
            row.getAttribute("data-draft-id") === draftId &&
            row.getAttribute("data-platform") === "xiaohongshu",
        ),
      ids.dueA,
      { timeout: 10_000 },
    );
  } catch {
    problems.push("reopened saved view did not re-apply its platform filter");
  }

  return { scheduled: scheduled.items.length, savedViewId };
}
