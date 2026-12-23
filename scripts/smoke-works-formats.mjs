import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createSmokeHome, invoke, launchSmoke, resizeWindow } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-works-formats-");
console.log("Isolated run", home);
const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const pages = JSON.parse(await readFile(resolve("tests/fixtures/factory/holdout/response.txt"), "utf8"));

function edition(title, posts) {
  const postText = "A clear English note about framing and light.";
  return {
    xhs: {
      title,
      body: "这是一份用于验证作品列表形态图标的本地中文正文，内容有效且可保存。",
      tags: ["摄影", "留白"],
      pages,
    },
    x: {
      text: postText,
      posts: Array.from({ length: posts }, (_, index) => `${postText} ${index + 1}`),
    },
  };
}

const cases = [
  {
    goal: "混合形态：留白与侧光",
    title: "混合形态示例",
    posts: 3, kind: "mixed", short: "图卡+串帖", icon: "layers",
    label: "小红书 4 张图卡 · X 3 条串帖",
  },
  {
    goal: "多图卡形态：四页构图",
    title: "多图卡形态示例",
    posts: 1, kind: "gallery", short: "多图卡", icon: "images",
    label: "小红书 4 张图卡 · X 单帖",
  },
];

try {
  for (const item of cases) {
    const saved = await invoke(page, "studio:works", {
      op: "bilingual-save",
      goal: item.goal,
      edition: edition(item.title, item.posts),
    });
    assert.ok(saved.ok, JSON.stringify(saved));
  }
  await page.locator(".md-nav button").filter({ hasText: "作品" }).click();
  await page.waitForSelector(".work-row", { timeout: 10000 });
  assert.equal(await page.locator(".work-row").count(), 2);
  assert.equal(await page.locator(".work-row svg.lucide-book-open").count(), 0);

  for (const item of cases) {
    const row = page.locator(".work-row").filter({ hasText: item.title });
    await row.waitFor();
    const thumb = row.locator(".work-thumb");
    assert.equal(await thumb.getAttribute("data-work-format"), item.kind, item.title);
    assert.equal(await thumb.getAttribute("role"), "img", item.title);
    assert.equal(await thumb.getAttribute("aria-label"), `作品形态：${item.label}`, item.title);
    assert.equal(await thumb.getAttribute("title"), `作品形态：${item.label}`, item.title);
    assert.equal(await row.locator(".work-thumb-kind").textContent(), item.short, item.title);
    assert.equal(await row.locator(`svg.lucide-${item.icon}`).count(), 1, item.title);
    assert.equal(await row.getByRole("img", { name: `作品形态：${item.label}` }).count(), 1, item.title);
    assert.equal(await row.locator(".badge").textContent(), "待审核", item.title);
    assert.equal(await row.locator(".star-btn").getAttribute("aria-pressed"), "false", item.title);
  }
  await page.screenshot({ path: `${home}/works-formats.png` });
  await resizeWindow(app, page, 960, 640);
  await page.waitForTimeout(180);
  const labelsFit = await page.locator(".work-thumb-kind").evaluateAll((nodes) => nodes.map((node) => {
    const label = node.getBoundingClientRect();
    const thumb = node.parentElement.getBoundingClientRect();
    return label.left >= thumb.left && label.right <= thumb.right && label.top >= thumb.top && label.bottom <= thumb.bottom;
  }));
  assert.ok(labelsFit.length === 2 && labelsFit.every(Boolean), "format labels must fit inside narrow thumbnails");
  await page.screenshot({ path: `${home}/works-formats-narrow.png` });
  await resizeWindow(app, page, 1280, 840);
  await page.waitForTimeout(180);

  const mixedRow = page.locator(".work-row").filter({ hasText: "混合形态示例" });
  await mixedRow.locator(".star-btn").click();
  assert.equal(await mixedRow.locator(".star-btn").getAttribute("aria-pressed"), "true");
  assert.equal(await mixedRow.locator(".star-btn").getAttribute("aria-label"), "取消收藏：混合形态示例");
  await mixedRow.locator(".work-row-main").click();
  const detail = page.locator('.md-dialog[aria-label="作品详情"]');
  await detail.waitFor();
  await detail.getByText("混合形态示例", { exact: true }).first().waitFor();
  assert.match(await detail.innerText(), /混合形态示例/);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Works format E2E passed: mixed and gallery compositions expose distinct icons, labels and detail navigation.");
} finally {
  if (!page.isClosed()) await page.screenshot({ path: `${home}/works-formats-end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
