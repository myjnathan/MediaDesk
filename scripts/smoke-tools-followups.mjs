import assert from "node:assert/strict";
import { createSmokeHome, launchSmoke, resizeWindow } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-tools-followups-");
console.log("Isolated run", home);
const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);

try {
  await resizeWindow(app, page, 900, 560);
  await page.click('button[aria-label="设置"]');
  await dialog("设置").waitFor();
  await page.locator(".md-dialog button.drawer-row").filter({ hasText: "工具中心" }).click();
  const tools = dialog("工具中心（Skills / MCP）");
  await tools.waitFor();
  await tools.locator('button[aria-label="添加 MCP"]').click();
  const collapse = tools.getByRole("button", { name: "收起 MCP 配置", exact: true });
  await collapse.waitFor();
  await page.waitForFunction(() => {
    const button = document.querySelector('.md-dialog[aria-label="工具中心（Skills / MCP）"] button[aria-label="收起 MCP 配置"]');
    const body = document.querySelector('.md-dialog[aria-label="工具中心（Skills / MCP）"] .md-dialog-body');
    if (!button || !body) return false;
    const buttonBox = button.getBoundingClientRect();
    const bodyBox = body.getBoundingClientRect();
    return buttonBox.top >= bodyBox.top - 1 && buttonBox.bottom <= bodyBox.bottom + 1;
  }, null, { timeout: 4000 });
  assert.equal(await collapse.isVisible(), true);
  assert.equal(await tools.locator('input[placeholder="例如 filesystem"]').isVisible(), true);
  await collapse.click();
  await tools.locator('button[aria-label="添加 MCP"]').waitFor();
  assert.equal(await tools.locator('input[placeholder="例如 filesystem"]').count(), 0);
  await tools.locator('button[aria-label="关闭"]').click();
  const avatar = dialog("个人信息 · 它了解的我 · 待我处理");
  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  await avatar.waitFor();
  assert.match(await avatar.locator("small").first().textContent(), /仅本机演示空间/);
  await page.keyboard.press("Escape");
  const configured = await page.evaluate(() => window.creatorhub.invoke("llm:set-config", {
    model: "ux-fixture", apiKey: "fixture-local-key", baseUrl: "http://127.0.0.1:9/v1",
  }));
  assert.ok(configured.ok, JSON.stringify(configured));
  await page.reload();
  await page.waitForSelector('textarea[aria-label="对话输入"]:enabled');
  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  await avatar.waitFor();
  await avatar.locator("small").first().filter({ hasText: "已配置模型" }).waitFor();
  const liveSubtitle = await avatar.locator("small").first().textContent();
  assert.match(liveSubtitle, /已配置模型/);
  assert.doesNotMatch(liveSubtitle, /演示空间/);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Tools/avatar follow-up E2E passed: MCP collapse stays visible and identity subtitle reflects configured model.");
} finally {
  if (!page.isClosed()) await page.screenshot({ path: `${home}/tools-followups-end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
