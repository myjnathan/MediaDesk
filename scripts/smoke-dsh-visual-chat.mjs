import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";
import { startVisualModelStub } from "./smoke-dsh-visual-model.mjs";

const stub = await startVisualModelStub();
const { home, data, user } = await createSmokeHome("md-dsh-visual-");
let first;
let second;
try {
  first = await launchSmoke({ home, data, user });
  assert.ok((await invoke(first.page, "llm:set-config", { model: "fixture-chat", apiKey: "fixture-local-key", baseUrl: `http://127.0.0.1:${stub.port}/v1` })).ok);
  await first.app.close();
  first = undefined;
  second = await launchSmoke({ home, data, user });
  const pane = second.page.locator('[data-dsh-chat="ordinary"]');
  await pane.waitFor();
  const input = second.page.locator('textarea[aria-label="对话输入"]');
  await input.fill("请用代码画机械臂进化的封面图。DRAW_R135");
  await second.page.locator('button[aria-label="发送"]').click();
  await pane.locator(".dsh-artifact img").waitFor({ timeout: 30000 }).catch(async error => {
    throw new Error(`${error.message}\nDIAG=${JSON.stringify({ pane: (await pane.innerText()).slice(-2200), requests: stub.requests.slice(-6), pageErrors: second.pageErrors, consoleErrors: second.consoleErrors })}`);
  });
  const tool = pane.locator('[data-tool="illustration_render"]');
  await tool.waitFor();
  assert.equal(await tool.getAttribute("data-status"), "completed");
  const artifact = tool.locator(".dsh-artifact");
  assert.match(await artifact.innerText(), /机械臂进化60年 · 封面/);
  assert.match(await artifact.innerText(), /640×480 PNG/);
  const image = artifact.locator("img");
  await second.page.waitForFunction(el => el.complete && el.naturalWidth >= 640 && el.naturalHeight >= 480, await image.elementHandle());
  assert.ok((await image.getAttribute("src")).startsWith("data:image/png;base64,"));
  await pane.locator(".dsh-markdown h2", { hasText: "机械臂绘图已生成" }).waitFor();
  assert.equal(await pane.locator(".dsh-markdown strong").innerText(), "illustration_render");
  assert.equal(await pane.locator(".dsh-markdown table tbody tr").count(), 2);
  assert.match(await pane.locator(".dsh-code pre").innerText(), /const stage = '封面'/);
  assert.equal(await pane.locator(".dsh-code-head button").getAttribute("aria-label"), "复制代码");
  assert.match(await pane.locator(".dsh-code-head button").innerText(), /复制/);
  assert.equal(await second.page.evaluate(() => window.__visualXss), undefined, "raw HTML/event handlers from model output never execute");
  assert.equal(await pane.locator("img[src='https://tracker.invalid/pixel.png']").count(), 0, "remote markdown images are not loaded");
  assert.ok(await pane.innerText().then(text => !text.includes("<canvas") && !text.includes("getContext")), "drawing source is not dumped as a raw substitute");
  assert.equal(second.pageErrors.length, 0, second.pageErrors.join("\n"));
  assert.equal(second.consoleErrors.length, 0, second.consoleErrors.join("\n"));
  const firstTools = stub.requests.find(row => !row.ignored)?.tools ?? [];
  for (const name of ["illustration_render", "works_get", "candidates_get", "candidates_list", "story_generate", "works_list_recent"]) assert.ok(firstTools.includes(name), `official tool catalog includes ${name}`);
  assert.equal(stub.requests[0].storyGuidance, true, "official SDK prompt includes story workflow guidance");
  assert.equal(stub.requests[0].drawGuidance, true, "official SDK prompt includes image drawing guidance");
  assert.ok(stub.requests.some(row => row.roles?.at(-1) === "tool" && row.latestToolText.includes("已渲染并在左侧对话展示图片")));

  await input.fill("请用内置模板绘制一张深色科技风横版封面。PRESET_R135");
  await second.page.locator('button[aria-label="发送"]').click();
  await pane.locator(".dsh-artifact img").nth(1).waitFor({ timeout: 30000 });
  const presetRow = pane.locator('[data-tool="illustration_render"]').nth(1);
  assert.equal(await presetRow.getAttribute("data-status"), "completed");
  assert.match(await presetRow.innerText(), /机械臂进化60年 · 模板封面/);
  assert.match(await presetRow.innerText(), /960×576 PNG/);
  await second.page.waitForFunction(el => el.complete && el.naturalWidth >= 960 && el.naturalHeight >= 576, await presetRow.locator("img").elementHandle());

  await input.fill("这张图请故意用错误尺寸重画。BROKEN_DRAW_R135");
  await second.page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "绘图参数被宿主拒绝" }).waitFor({ timeout: 30000 });
  const failed = pane.locator('[data-tool="illustration_render"]').last();
  assert.equal(await failed.getAttribute("data-status"), "failed");
  assert.match(await failed.locator('[role="alert"]').innerText(), /MediaDesk host error 400/);
  assert.equal(await failed.locator("img").count(), 0);
  assert.equal(second.pageErrors.length, 0, second.pageErrors.join("\n"));
  assert.equal(second.consoleErrors.length, 0, second.consoleErrors.join("\n"));
  console.log("PASS dsh visual chat: dark-tech and light-editorial cover templates both render PNG artifacts; Markdown/GFM/code, raw-HTML blocking, readable tool failure");
} finally {
  if (first) await first.app.close().catch(() => undefined);
  if (second) await second.app.close().catch(() => undefined);
  await stub.close();
  await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 });
}
