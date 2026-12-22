import assert from "node:assert/strict";
import { createServer } from "node:http";
import {
  assertNoOverflow,
  createSmokeHome,
  invoke,
  launchSmoke,
  resizeWindow,
} from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-workbench-");
console.log("Isolated run", home);
const authServer = createServer((request, response) => {
  request.resume();
  response.writeHead(401, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: "unauthorized" }));
});
await new Promise((done) => authServer.listen(0, "127.0.0.1", done));
const authPort = authServer.address().port;

const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const nav = (name) => page.locator(".md-nav button").filter({ hasText: name }).click();
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const drawerRow = (name) => page.locator(".md-dialog button.drawer-row").filter({ hasText: name }).click();
const field = (label) => page.locator("label.field").filter({ hasText: label }).locator('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea').first();

try {
  await resizeWindow(app, page, 1280, 840);
  assert.deepEqual(await page.locator(".md-nav button").allTextContents(), ["创作", "资料", "作品", "任务"]);
  assert.equal(await page.locator(".md-shell").count(), 1);
  assert.equal(await page.locator(".md-aside .composer-form textarea").isVisible(), true);
  assert.equal(await page.locator(".emptyWork").count(), 1);
  assert.equal(await page.locator(".stage-xhs img").count(), 0, "blank launch must not preload artwork");
  await assertNoOverflow(page, "desktop startup");

  const asideBox = await page.locator(".md-aside").boundingBox();
  const sectionBox = await page.locator(".md-section").boundingBox();
  assert.ok(asideBox && sectionBox);
  assert.ok(asideBox.x < sectionBox.x, "conversation must sit left of workspace");
  const ratio = asideBox.width / (asideBox.width + sectionBox.width);
  assert.ok(ratio >= 0.22 && ratio <= 0.45, `conversation width ratio ${ratio}`);

  const splitter = page.locator(".md-splitter");
  assert.equal(await splitter.getAttribute("role"), "separator");
  assert.equal(await splitter.getAttribute("aria-orientation"), "vertical");
  const mainBox = await page.locator(".md-main").boundingBox();
  const sepBox = await splitter.boundingBox();
  assert.ok(mainBox && sepBox);
  await page.mouse.move(sepBox.x + 3, sepBox.y + sepBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(mainBox.x + mainBox.width * 0.4, sepBox.y + sepBox.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForFunction(() => {
    const aside = document.querySelector(".md-aside")?.getBoundingClientRect();
    const main = document.querySelector(".md-main")?.getBoundingClientRect();
    return aside && main && Math.abs(aside.width / main.width - 0.4) < 0.04;
  });
  await splitter.dblclick();
  await page.waitForFunction(() => {
    const aside = document.querySelector(".md-aside")?.getBoundingClientRect();
    const main = document.querySelector(".md-main")?.getBoundingClientRect();
    return aside && main && Math.abs(aside.width / main.width - 0.32) < 0.02;
  });

  const prompt = page.locator('.composer-form textarea[aria-label="对话输入"]');
  await prompt.fill("跨区域保留的草稿");
  for (const area of ["资料", "作品", "任务", "创作"]) {
    await nav(area);
    await page.waitForFunction((name) => {
      const button = [...document.querySelectorAll(".md-nav button")].find((item) => item.textContent?.trim() === name);
      return button?.getAttribute("aria-current") === "page";
    }, area);
    assert.equal(await prompt.isVisible(), true);
    assert.equal(await prompt.inputValue(), "跨区域保留的草稿");
  }
  assert.equal(await page.locator(".emptyWork").count(), 1);

  await page.click('button[aria-label="设置"]');
  await dialog("设置").waitFor();
  for (const label of ["模型 API 接入", "自媒体平台账号与登录", "工具中心（Skills / MCP）", "后台运行与主动性", "外观", "资料迁移"]) {
    assert.ok(await page.locator(".md-dialog button.drawer-row").filter({ hasText: label }).count() === 1, label);
  }
  await drawerRow("模型 API 接入");
  await dialog("API 与密钥").waitFor();
  await page.getByRole("button", { name: "新增供应商", exact: true }).click();
  await field("名称").fill("E2E 连接测试");
  await field("模型 ID").fill("e2e-model");
  await field("Base URL").fill("http://127.0.0.1:" + authPort + "/v1");
  await field("API Key").fill("fixture-demo-key-123");
  await page.getByRole("button", { name: "测试连接", exact: true }).first().click();
  await page.getByText(/连接失败/).waitFor();
  await page.getByRole("button", { name: "保存配置", exact: true }).click();
  await page.getByText("已保存 API 配置。").waitFor();
  const providerCard = page.locator(".detail-block").filter({ hasText: "E2E 连接测试" });
  await providerCard.waitFor();
  assert.ok((await providerCard.innerText()).includes("已保存 ·"));
  assert.equal((await page.locator(".md-shell").innerText()).includes("fixture-demo-key-123"), false, "API key must stay masked");
  const saved = await invoke(page, "llm:get-config");
  assert.ok(saved.ok && saved.data.model === "e2e-model", JSON.stringify(saved));
  assert.equal(saved.data.apiKeyPreview, "fixt****");
  await page.getByRole("button", { name: "返回设置", exact: true }).click();
  await dialog("设置").waitFor();

  await drawerRow("外观");
  await dialog("外观").waitFor();
  const nameInput = dialog("外观").getByRole("textbox", { name: "伙伴名称" });
  await nameInput.fill("小M");
  await page.getByRole("button", { name: /布偶猫/ }).click();
  await page.waitForFunction(() => document.querySelector(".mate strong")?.textContent === "小M");
  assert.match(await page.locator(".mate-avatar").getAttribute("src"), /ragdoll-kitten/);
  await page.keyboard.press("Escape");
  await dialog("外观").waitFor({ state: "detached" });
  assert.equal(await prompt.inputValue(), "跨区域保留的草稿");

  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  await dialog("个人信息 · 它了解的我 · 待我处理").waitFor();
  await page.fill('input[aria-label="新增记忆"]', "E2E 偏好短句");
  await page.getByRole("button", { name: "记住", exact: true }).click();
  const memoryRow = page.locator(".md-dialog .list-row").filter({ hasText: "E2E 偏好短句" });
  await memoryRow.waitFor();
  await memoryRow.getByRole("button", { name: "遗忘", exact: true }).click();
  await memoryRow.waitFor({ state: "detached" });
  assert.ok((await page.locator(".md-dialog").innerText()).includes("默认账号"));
  await page.keyboard.press("Escape");
  await dialog("个人信息 · 它了解的我 · 待我处理").waitFor({ state: "detached" });

  await page.click('button[aria-label="设置"]');
  await dialog("设置").waitFor();
  await drawerRow("工具中心（Skills / MCP）");
  await dialog("工具中心（Skills / MCP）").waitFor();
  await page.getByText("Skills 技能", { exact: true }).waitFor();
  await page.getByText("MCP 服务器", { exact: true }).waitFor();
  assert.ok((await page.locator(".md-dialog").innerText()).includes("内容源保持只读"));
  const skillToggle = page.locator('.md-dialog .list-row input[type="checkbox"]').first();
  await skillToggle.waitFor();
  const before = await skillToggle.isChecked();
  await skillToggle.click();
  await page.waitForFunction((expected) => {
    const input = document.querySelector('.md-dialog .list-row input[type="checkbox"]');
    return input && !input.disabled && input.checked === expected;
  }, !before);
  await skillToggle.click();
  await page.waitForFunction((expected) => {
    const input = document.querySelector('.md-dialog .list-row input[type="checkbox"]');
    return input && !input.disabled && input.checked === expected;
  }, before);
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.show();
    win.focus();
  });
  await page.getByRole("button", { name: "检查当前焦点", exact: true }).click();
  await page.waitForFunction(() => /焦点检查通过|当前窗口未满足/.test(document.querySelector(".md-dialog")?.textContent ?? ""));
  assert.equal(await prompt.inputValue(), "跨区域保留的草稿");
  await page.keyboard.press("Escape");
  await dialog("工具中心（Skills / MCP）").waitFor({ state: "detached" });

  await resizeWindow(app, page, 390, 844);
  await assertNoOverflow(page, "narrow 390px");
  assert.equal(await page.locator(".md-nav button").count(), 4);
  assert.equal(await prompt.isVisible(), true);
  await nav("资料");
  await page.waitForSelector(".archive-shell");
  await assertNoOverflow(page, "narrow sources");
  assert.equal(await prompt.inputValue(), "跨区域保留的草稿");
  await nav("创作");
  await page.waitForSelector(".emptyWork");
  await assertNoOverflow(page, "narrow workshop");

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  await page.screenshot({ path: `${home}/workbench.png` });
  console.log("Clean-slate workbench E2E passed: 4 areas, persistent conversation, splitter, modes, drawers, settings, tools and 390px layout.");
} finally {
  authServer.close();
  if (!page.isClosed()) await page.screenshot({ path: `${home}/end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
