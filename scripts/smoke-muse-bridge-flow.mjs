// Muse workspace bridge E2E: real reducer-driven moods from a real Pi Agent
// turn, editor typing, a Studio ZIP export, an error alert with expiry, tactile
// poke/pet gestures and inactivity sleep. MEDIADESK_MUSE_INACTIVITY_MS shortens
// the documented 60 s threshold so the suite fits its time budget.

const STAGE = "[data-muse-stage]";
const COMPANION = "[data-muse-companion]";

/** Wait until the persistent overlay has finished springing onto the Today
 * hero slot. The figurine morphs over ~520 ms; clicking its canvas mid-spring
 * would hit a rect that is still travelling (and can be scrolled off-window),
 * so interaction waits for the documented transition to settle. */
async function waitHeroSettled(page, timeoutMs = 8_000) {
  await page.waitForFunction(
    ({ frameSelector, stageSelector }) => {
      const frame = document.querySelector(frameSelector)?.getBoundingClientRect();
      const stage = document.querySelector(stageSelector)?.getBoundingClientRect();
      const slot = document.querySelector('[data-muse-slot-id="today"]')?.getBoundingClientRect();
      if (!frame || !stage || !slot) return false;
      return (
        Math.abs(frame.x - slot.x) <= 3 &&
        Math.abs(frame.y - slot.y) <= 3 &&
        Math.abs(frame.width - slot.width) <= 3 &&
        Math.abs(frame.height - slot.height) <= 3 &&
        stage.y >= 0 &&
        stage.y + stage.height <= window.innerHeight
      );
    },
    { frameSelector: COMPANION, stageSelector: STAGE },
    { timeout: timeoutMs },
  );
}

async function mood(page) {
  return page.getAttribute(STAGE, "data-muse-mood");
}

async function waitForMood(page, expected, timeoutMs = 12_000) {
  try {
    await page.waitForFunction(
      ({ selector, moodName }) => {
        const element = document.querySelector(selector);
        return element?.getAttribute("data-muse-mood") === moodName;
      },
      { selector: STAGE, moodName: expected },
      { timeout: timeoutMs },
    );
    return true;
  } catch {
    return false;
  }
}

async function assertMood(page, expected, problems, label) {
  if (!(await waitForMood(page, expected))) {
    problems.push(`Muse mood after ${label}: expected ${expected}, got ${await mood(page)}`);
  }
}

async function openToday(page) {
  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  // The Workshop editor autoscrolls the shared document; bring the Today hero
  // back into view before targeting the figurine canvas.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector(`${STAGE}[data-muse-mood]`, { timeout: 10_000 });
  await waitHeroSettled(page);
}

async function openWorkshop(page) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
}

export async function runMuseBridgeFlow({ page, problems }) {
  // 1. Tactile gestures on the real canvas.
  await openToday(page);
  const canvas = page.locator("[data-muse-stage] canvas[data-muse-canvas]");
  const box = await canvas.boundingBox();
  if (!box) {
    problems.push("Muse bridge flow could not measure the hero canvas");
    await openWorkshop(page);
    return { museBridge: { gestures: false } };
  }
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.click(cx, cy);
  await assertMood(page, "curious", problems, "poke");
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.waitForTimeout(620);
  await page.mouse.up();
  await assertMood(page, "celebrating", problems, "pet");
  await assertMood(page, "idle", problems, "pet settles");

  // 2. Editor typing drives writing; a ZIP export drives celebrating.
  await openWorkshop(page);
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();
  await page.waitForSelector("#draft-editor", { timeout: 10_000 });
  await page.fill("#draft-editor", "Muse 桥接打字测试正文。");
  await assertMood(page, "writing", problems, "editor typing");
  await page.click("#btn-export-zip");
  await assertMood(page, "celebrating", problems, "ZIP export");

  // 3. Let the celebration settle, re-enter writing, then an export error
  //    alerts and the expired transient restores the interrupted writing mood.
  await assertMood(page, "idle", problems, "celebration settles");
  await page.fill("#draft-editor", "再次输入，进入写作状态。");
  await assertMood(page, "writing", problems, "retype");
  await page.click("#btn-editor-close");
  await page.waitForFunction(
    () => document.getElementById("btn-editor-close")?.disabled === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.click("#btn-export-zip");
  await assertMood(page, "alert", problems, "export error");
  await page.waitForTimeout(6_400);
  await assertMood(page, "writing", problems, "alert expiry");

  // 4. A real Pi Agent turn thinks, then abort returns to idle.
  await page.fill("#chat-input", "PI_SLOW Muse 桥接测试，请慢慢生成。");
  await page.click("#btn-chat-send");
  await assertMood(page, "thinking", problems, "agent prompt");
  await page.waitForFunction(
    () => document.getElementById("btn-chat-stop")?.disabled === false,
    undefined,
    { timeout: 10_000 },
  );
  await page.click("#btn-chat-stop");
  await assertMood(page, "idle", problems, "agent abort");

  // 5. Inactivity sleeps the idle figurine; a poke wakes it again.
  await assertMood(page, "sleeping", problems, "inactivity");
  await openToday(page);
  const awakeBox = await canvas.boundingBox();
  if (awakeBox) {
    await page.mouse.click(awakeBox.x + awakeBox.width / 2, awakeBox.y + awakeBox.height / 2);
    await assertMood(page, "curious", problems, "poke after sleep");
  }

  // Restore the shared draft selection for the following Phase-2 flow.
  await openWorkshop(page);
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();
  await page.waitForFunction(
    () => (document.getElementById("draft-editor")?.value ?? "").includes("第一段正文。"),
    undefined,
    { timeout: 10_000 },
  );

  console.log("Muse workspace bridge: poke, pet, typing, ZIP export, alert expiry, agent think/abort, inactivity sleep");
  return { museBridge: { gestures: true } };
}
