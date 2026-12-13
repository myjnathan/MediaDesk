// Visual feed planner E2E: seed three scheduled Xiaohongshu tiles (two with
// asset-library covers, one title card), prove the profile 3-column layout,
// drag tile 1 onto tile 3 to swap only plannedAt, and persist a cover override
// across pane switches without any Draft-First push IPC.
const PNG_A =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG_B =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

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

async function feedState(page) {
  return page.evaluate(() => {
    const grid = document.getElementById("feed-grid");
    const tiles = [...document.querySelectorAll("#feed-grid .feed-tile")];
    return {
      columns: grid?.getAttribute("data-feed-columns") ?? null,
      mode: grid?.getAttribute("data-feed-mode") ?? null,
      ids: tiles.map((tile) => tile.getAttribute("data-schedule-id")),
      statuses: tiles.map((tile) => tile.getAttribute("data-status")),
      covers: tiles.map(
        (tile) => tile.querySelector(".feed-tile-cover")?.getAttribute("data-asset-id") ?? null,
      ),
      titleCards: tiles.map((tile) => Boolean(tile.querySelector(".feed-tile-title-card"))),
    };
  });
}

async function reloadFeed(page) {
  await page.selectOption("#feed-platform", "x");
  await delay(250);
  await page.selectOption("#feed-platform", "xiaohongshu");
  await page.waitForFunction(() => document.getElementById("feed-platform")?.value === "xiaohongshu");
}

export async function runFeedPlanFlow({ page, app, problems }) {
  await page.click("#tab-schedule");
  await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-schedule-view-feed");
  await page.waitForSelector("#schedule-feed-preview", { timeout: 10_000 });

  const callsBefore = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  const seeded = await page.evaluate(
    async ({ pngA, pngB }) => {
      const invoke = (channel, payload) => window.creatorhub.invoke(channel, payload);
      const existing = await invoke("schedule:list");
      if (!existing?.ok) return { error: existing?.error ?? null };
      for (const item of existing.data.items) {
        if (
          item.platform === "xiaohongshu" &&
          (item.status === "scheduled" || item.status === "ready_in_draftbox")
        ) {
          await invoke("schedule:complete", { id: item.id });
        }
      }
      const imported = [];
      for (const [fileName, base64] of [
        ["feed-a.png", pngA],
        ["feed-b.png", pngB],
      ]) {
        const result = await invoke("media:import", { fileName, base64 });
        if (!result?.ok) return { error: result?.error ?? null };
        imported.push(result.data.asset);
      }
      const metas = [
        { title: "预览种子 甲", body: `# 预览种子 甲\n\n![cover](asset://${imported[0].id})` },
        { title: "预览种子 乙", body: `# 预览种子 乙\n\n![cover](asset://${imported[1].id})` },
        { title: "预览种子 丙", body: "# 预览种子 丙\n\n纯文字，无封面。" },
      ];
      const drafts = [];
      for (const meta of metas) {
        const result = await invoke("drafts:create", { title: meta.title, markdown: meta.body });
        if (!result?.ok) return { error: result?.error ?? null };
        drafts.push({ id: result.data.draft.id, title: meta.title });
      }
      const base = Date.now() + 3 * 60 * 60 * 1000;
      const items = [];
      for (let index = 0; index < drafts.length; index += 1) {
        const result = await invoke("schedule:create", {
          draftId: drafts[index].id,
          platform: "xiaohongshu",
          plannedAt: new Date(base + index * 60 * 60 * 1000).toISOString(),
        });
        if (!result?.ok) return { error: result?.error ?? null };
        items.push({ id: result.data.item.id, plannedAt: result.data.item.plannedAt });
      }
      return { assets: imported.map((asset) => asset.id), drafts, items };
    },
    { pngA: PNG_A, pngB: PNG_B },
  );
  if (seeded.error || !Array.isArray(seeded.items)) {
    problems.push(`feed planner seeding failed: ${JSON.stringify(seeded)}`);
    return {};
  }
  const [firstItem, secondItem, thirdItem] = seeded.items;
  const [assetA, assetB] = seeded.assets;

  await reloadFeed(page);
  try {
    await page.waitForFunction(
      (count) => document.querySelectorAll("#feed-grid .feed-tile").length === count,
      3,
      { timeout: 10_000 },
    );
  } catch {
    problems.push("feed grid never showed the three seeded tiles");
    return {};
  }

  const initial = await feedState(page);
  if (initial.columns !== "3" || initial.mode !== "grid") {
    problems.push(`XHS feed layout is ${initial.mode}/${initial.columns}, expected grid/3`);
  }
  if (initial.ids.join(",") !== seeded.items.map((item) => item.id).join(",")) {
    problems.push(`feed tiles are not in plannedAt order: ${JSON.stringify(initial.ids)}`);
  }
  if (initial.statuses.some((status) => status !== "scheduled")) {
    problems.push(`feed tiles have non-scheduled statuses: ${JSON.stringify(initial.statuses)}`);
  }
  if (initial.covers[0] !== assetA || initial.covers[1] !== assetB || !initial.titleCards[2]) {
    problems.push(
      `feed covers are wrong: covers=${JSON.stringify(initial.covers)} cards=${JSON.stringify(initial.titleCards)}`,
    );
  }

  await page.evaluate(
    ({ sourceId, targetId }) => {
      const source = document.querySelector(
        `#feed-grid .feed-tile[data-schedule-id="${CSS.escape(sourceId)}"]`,
      );
      const target = document.querySelector(
        `#feed-grid .feed-tile[data-schedule-id="${CSS.escape(targetId)}"]`,
      );
      if (!(source instanceof HTMLElement) || !(target instanceof HTMLElement)) return;
      const dataTransfer = new DataTransfer();
      source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
      target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
      target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    },
    { sourceId: firstItem.id, targetId: thirdItem.id },
  );
  await waitForStatus(page, "feed-status-line", "已交换排期顺序");

  const expectedOrder = [secondItem.id, thirdItem.id, firstItem.id];
  try {
    await page.waitForFunction(
      (order) => {
        const ids = [...document.querySelectorAll("#feed-grid .feed-tile")].map((tile) =>
          tile.getAttribute("data-schedule-id"),
        );
        return ids.length === order.length && order.every((id, index) => ids[index] === id);
      },
      expectedOrder,
      { timeout: 10_000 },
    );
  } catch {
    problems.push("feed tiles did not reorder after the drag drop");
  }

  const afterDrag = await page.evaluate(
    async (ids) => {
      const result = await window.creatorhub.invoke("schedule:list");
      if (!result?.ok) return { error: result?.error ?? null };
      const byId = new Map(result.data.items.map((item) => [item.id, item]));
      return ids.map((id) => {
        const item = byId.get(id);
        return item ? { id, plannedAt: item.plannedAt, status: item.status } : { id, missing: true };
      });
    },
    [firstItem.id, secondItem.id, thirdItem.id],
  );
  if (afterDrag.error || !Array.isArray(afterDrag)) {
    problems.push(`schedule:list failed after reorder: ${JSON.stringify(afterDrag)}`);
  } else {
    const planned = new Map(afterDrag.map((item) => [item.id, item]));
    const expected = new Map([
      [firstItem.id, thirdItem.plannedAt],
      [secondItem.id, firstItem.plannedAt],
      [thirdItem.id, secondItem.plannedAt],
    ]);
    for (const [id, plannedAt] of expected) {
      if (planned.get(id)?.plannedAt !== plannedAt) {
        problems.push(
          `reorder did not swap plannedAt for ${id}: ${planned.get(id)?.plannedAt} !== ${plannedAt}`,
        );
      }
      if (planned.get(id)?.status !== "scheduled") {
        problems.push(`reorder changed the status of ${id}`);
      }
    }
  }

  await page.click(
    `#feed-grid .feed-tile[data-schedule-id="${secondItem.id}"] [data-action="feed-cover"]`,
  );
  await page.waitForSelector("#feed-cover-picker .feed-cover-option", { timeout: 10_000 });
  await page.click(`#feed-cover-picker .feed-cover-option[data-asset-id="${assetA}"]`);
  await waitForStatus(page, "feed-status-line", "已更新封面。");
  await page.waitForFunction(
    ({ id, asset }) =>
      document
        .querySelector(`#feed-grid .feed-tile[data-schedule-id="${CSS.escape(id)}"] .feed-tile-cover`)
        ?.getAttribute("data-asset-id") === asset,
    { id: secondItem.id, asset: assetA },
    { timeout: 10_000 },
  );

  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.click("#tab-schedule");
  await page.waitForSelector("#panel-schedule:not([hidden])", { timeout: 10_000 });
  await page.click("#btn-schedule-view-feed");
  await page.waitForSelector("#schedule-feed-preview", { timeout: 10_000 });
  await reloadFeed(page);
  await page.waitForFunction(
    ({ id, asset }) =>
      document
        .querySelector(`#feed-grid .feed-tile[data-schedule-id="${CSS.escape(id)}"] .feed-tile-cover`)
        ?.getAttribute("data-asset-id") === asset,
    { id: secondItem.id, asset: assetA },
    { timeout: 10_000 },
  );
  const persisted = await page.evaluate(async (id) => {
    const result = await window.creatorhub.invoke("schedule:feed-plan", { platform: "xiaohongshu" });
    if (!result?.ok) return { error: result?.error ?? null };
    const tile = result.data.plan.tiles.find((entry) => entry.scheduleId === id);
    return tile ? { cover: tile.cover } : { missing: true };
  }, secondItem.id);
  if (persisted.error || persisted.cover?.source !== "override" || persisted.cover?.assetId !== assetA) {
    problems.push(`cover override did not persist: ${JSON.stringify(persisted)}`);
  }

  const callsAfter = await app.evaluate(() => globalThis.__mediadeskIpcCalls ?? []);
  const pushCalls = callsAfter
    .slice(callsBefore)
    .filter(
      (channel) => channel === "studio:push-drafts" || channel === "studio:push-drafts-batch",
    );
  if (pushCalls.length > 0) {
    problems.push(`feed planner fired ${pushCalls.length} push IPC calls (Draft-First violated)`);
  }

  return { tiles: initial.ids.length, reordered: expectedOrder.length };
}
