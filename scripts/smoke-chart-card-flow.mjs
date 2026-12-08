// Data chart card E2E (EXP-034): open the 数据图表 panel, paste a CSV table,
// render a 柱状 XHS 3:4 chart with three bars plus month labels, switch to 饼图
// for three slices and a legend, then save the PNG into the local 素材库 under
// 图表卡片 and prove a second save is deduped with no Draft-First push/schedule.
const SAMPLE = "类别,数值\n一月,30\n二月,20\n三月,50";
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch"];
const SCHEDULE_WRITES = ["schedule:create", "schedule:reschedule", "schedule:queue-save"];

async function waitForText(page, selector, needle, timeoutMs = 20_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}

export async function runChartCardFlow({ page, app, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  await page.click("#btn-chart-card");
  await page.waitForSelector("#chart-card-panel", { timeout: 10_000 });
  await page.waitForSelector("#chart-output", { timeout: 20_000 });

  // Paste CSV, then choose 柱状 + 小红书 3:4.
  await page.fill("#chart-data", SAMPLE);
  await page.click("#chart-type-bar");
  await page.click("#chart-ratio-xhs");
  await page.waitForFunction(
    () =>
      document.getElementById("chart-output")?.getAttribute("data-chart-type") === "bar" &&
      document.querySelectorAll("#chart-output .chart-bar").length === 3,
    undefined,
    { timeout: 20_000 },
  );

  const barShot = await page.evaluate(() => {
    const node = document.getElementById("chart-output");
    if (!node) return null;
    return {
      width: node.getAttribute("data-width"),
      height: node.getAttribute("data-height"),
      size: document.getElementById("chart-card-preview-size")?.textContent ?? "",
      bars: node.querySelectorAll(".chart-bar").length,
      labels: [...node.querySelectorAll(".chart-label")].map((label) => label.textContent || ""),
    };
  });
  if (!barShot) {
    problems.push("chart card output is missing");
  } else {
    if (barShot.width !== "1080" || barShot.height !== "1440") {
      problems.push(`chart card canvas is ${barShot.width}×${barShot.height}, expected 1080×1440`);
    }
    if (barShot.size !== `${barShot.width}×${barShot.height}`) {
      problems.push(`chart card size label ${barShot.size} disagrees with ${barShot.width}×${barShot.height}`);
    }
    if (barShot.bars !== 3) problems.push(`bar chart has ${barShot.bars} bars, expected 3`);
    for (const month of ["一月", "二月", "三月"]) {
      if (!barShot.labels.includes(month)) problems.push(`bar chart is missing label ${month}`);
    }
  }

  // Switch to 饼图: three slices plus a three-item legend.
  await page.click("#chart-type-pie");
  await page.waitForFunction(
    () =>
      document.getElementById("chart-output")?.getAttribute("data-chart-type") === "pie" &&
      document.querySelectorAll("#chart-output .chart-slice").length === 3,
    undefined,
    { timeout: 20_000 },
  );
  const pieShot = await page.evaluate(() => {
    const node = document.getElementById("chart-output");
    return {
      slices: node?.querySelectorAll(".chart-slice").length ?? 0,
      legend: node?.querySelectorAll(".chart-legend-item").length ?? 0,
    };
  });
  if (pieShot.slices !== 3) problems.push(`pie chart has ${pieShot.slices} slices, expected 3`);
  if (pieShot.legend !== 3) problems.push(`pie chart has ${pieShot.legend} legend items, expected 3`);

  // Save the PNG into 素材库 / 图表卡片.
  const expectedName = "chart-pie-1080x1440.png";
  await page.click("#btn-chart-card-save");
  await waitForText(page, "#chart-card-status", "已保存到素材库");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#media-search", "");
  await page.fill("#media-tag-filter", "");
  await page.fill("#media-folder-filter", "图表卡片");
  await page.waitForFunction(
    (name) =>
      [...document.querySelectorAll("#media-grid .media-name")].some(
        (node) => (node.textContent || "").trim() === name,
      ),
    expectedName,
    { timeout: 20_000 },
  );

  // Close the drawer, save again, and confirm the identical PNG is deduped.
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );
  await page.click("#btn-chart-card-save");
  await waitForText(page, "#chart-card-status", "已去重");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#media-folder-filter", "图表卡片");
  const chartTiles = await page.evaluate(
    (name) =>
      [...document.querySelectorAll("#media-grid .media-name")].filter(
        (node) => (node.textContent || "").trim() === name,
      ).length,
    expectedName,
  );
  if (chartTiles !== 1) problems.push(`chart card save created ${chartTiles} records, expected 1`);

  // Draft-First invariant: both chart channels fired, no push or schedule writes.
  const usedChannels = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["studio:chart-card-render", "studio:chart-card-save"]) {
    if (!usedChannels.includes(channel)) problems.push(`E2E never invoked ${channel}`);
  }
  for (const channel of [...PUSH_CHANNELS, ...SCHEDULE_WRITES]) {
    if (usedChannels.includes(channel)) problems.push(`chart card flow invoked ${channel}`);
  }

  await page.click("#btn-chart-card-close");
  await page.waitForFunction(() => !document.getElementById("chart-card-panel"), undefined, {
    timeout: 10_000,
  });
  await page.fill("#media-folder-filter", "");
  await page.click("#media-library-drawer > summary");
  await page.waitForFunction(
    () => document.getElementById("media-library-drawer")?.open === false,
    undefined,
    { timeout: 10_000 },
  );

  return { chartCardsSaved: 1 };
}
