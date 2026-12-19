// Phase-2 draft dispatch smoke: selecting a Phase-2 creator in the Studio panel
// must route through the real IPC -> runtime -> page-driver pipeline and never
// surface the old "missing verified draft endpoint" dead path.
const PHASE2 = [
  { id: "sspai", label: "少数派" },
  { id: "woshipm", label: "人人都是产品经理" },
  { id: "uisdc", label: "优设" },
  { id: "wechat-channels", label: "视频号" },
];

const DEAD_PATH = "missing verified draft endpoint";

async function waitForPushStatus(page, label, timeoutMs = 10_000) {
  await page.waitForFunction(
    ({ needle }) => {
      const node = document.getElementById("push-status");
      if (!node) return false;
      return node.textContent.includes(needle) && node.getAttribute("data-tone") === "ok";
    },
    { needle: label },
    { timeout: timeoutMs },
  );
}

export async function runPhase2Flow({ page, problems }) {
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#draft-list .draft-select", { timeout: 10_000 });
  if ((await page.locator("#push-platform").count()) === 0) {
    await page.click("#btn-rail-export");
  }
  await page.waitForSelector("#push-platform", { timeout: 10_000 });

  await page.selectOption("#push-platform", "x");
  await page.waitForSelector("#btn-copy-tweet");
  if (await page.locator("#btn-push-drafts").count()) problems.push("X must be copy-only");
  if (await page.locator("#platform-capabilities [data-capability]").count() !== 8) {
    problems.push("Missing target capability rows");
  }

  for (const platform of PHASE2) {
    await page.selectOption("#push-platform", platform.id);
    await page.click("#btn-push-drafts");
    try {
      await waitForPushStatus(page, `${platform.label}。`);
    } catch {
      const text = await page.textContent("#push-status").catch(() => "<missing>");
      const tone = await page.getAttribute("#push-status", "data-tone").catch(() => "");
      problems.push(`phase-2 push ${platform.id} failed: "${text}" (tone=${tone})`);
      continue;
    }
    const text = (await page.textContent("#push-status")) ?? "";
    if (text.includes(DEAD_PATH)) {
      problems.push(`phase-2 push ${platform.id} hit the dead path: ${text}`);
    }
  }

  // Batch dispatch must route Phase-2 targets through the same driver pipeline.
  const batchOpen = await page.evaluate(
    () => document.querySelector(".studio-batch-disclosure")?.hasAttribute("open") === true,
  );
  if (!batchOpen) await page.click(".studio-batch-disclosure > summary");
  await page.waitForSelector(".studio-batch-disclosure .platform-pill", { timeout: 10_000 });
  for (const platform of PHASE2) {
    const pill = page.locator(".studio-batch-disclosure .platform-pill", { hasText: platform.label });
    if ((await pill.getAttribute("aria-pressed")) !== "true") await pill.click();
  }
  const wechatPill = page.locator(".studio-batch-disclosure .platform-pill", { hasText: "公众号" });
  if ((await wechatPill.getAttribute("aria-pressed")) === "true") await wechatPill.click();
  await page.click("#btn-push-drafts-batch");
  try {
    await page.waitForFunction(
      (expected) => {
        const results = [...document.querySelectorAll("#push-batch-status .batch-result")];
        return (
          results.length === expected &&
          results.every((result) => result.getAttribute("data-status") === "pushed")
        );
      },
      PHASE2.length,
      { timeout: 15_000 },
    );
  } catch {
    const state = await page.evaluate(() =>
      [...document.querySelectorAll("#push-batch-status .batch-result")].map((result) => ({
        platform: result.querySelector(".batch-platform")?.textContent ?? "",
        status: result.getAttribute("data-status"),
        code: result.querySelector(".batch-code")?.textContent ?? "",
      })),
    );
    problems.push(`phase-2 batch push failed: ${JSON.stringify(state)}`);
  }
}
