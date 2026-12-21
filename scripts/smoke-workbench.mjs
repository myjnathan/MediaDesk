import { smokeDisplay, showWorkspace } from "./smoke-display.mjs";
import { _electron as electron } from "playwright-core";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const home = await realpath(await mkdtemp(join(tmpdir(), "md-workbench-")));
console.log("Isolated run", home);
const data = join(home, "data"), user = join(home, "profile");
await mkdir(data); await mkdir(user);
const authServer = createServer((request, response) => {
  request.resume();
  response.writeHead(401, { "content-type": "application/json" });
  response.end(JSON.stringify({ error: "unauthorized" }));
});
await new Promise((resolveListen) => authServer.listen(0, "127.0.0.1", resolveListen));
const authPort = authServer.address().port;
const binary = process.env.MEDIADESK_PACKAGED_BIN;
const app = await electron.launch({
  ...(binary ? { executablePath: binary } : {}),
  args: [...(binary ? [] : [resolve(".")]), "--user-data-dir=" + user, "--disable-background-networking"],
  env: {
    ...smokeDisplay(),
    HOME: home,
    PATH: binary ? "" : process.env.PATH,
    TMPDIR: home,
    LANG: process.platform === "linux" ? "C.UTF-8" : "zh_CN.UTF-8",
    MEDIADESK_DATA_DIR: data,
    MEDIADESK_E2E: "1",
    MEDIADESK_COMPANION_PORT: "0",
    CREATORHUB_VAULT_PASSPHRASE: "temporary-workbench-fixture",
  },
});
const p = await app.firstWindow();
p.setDefaultTimeout(12000);
await showWorkspace(app, p);
const pageErrors = [];
const consoleErrors = [];
p.on("pageerror", (error) => pageErrors.push(error.message));
p.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
await p.waitForSelector("#chat-form textarea:enabled");

async function resize(width, height) {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setMinimumSize(320, 480);
    win.setContentSize(size.width, size.height);
  }, { width, height });
  await p.waitForFunction((target) => Math.abs(innerWidth - target) <= 4, width);
}

async function noOverflow(label) {
  const dims = await p.evaluate(() => ({
    doc: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    inner: innerWidth,
  }));
  assert.ok(dims.doc <= dims.inner + 1 && dims.body <= dims.inner + 1, `${label} overflow ${JSON.stringify(dims)}`);
}

try {
  await resize(1280, 840);
  const labels = await p.locator("#workspace-tabs .liquid-glass-tab .tab-label").allTextContents();
  assert.deepEqual(labels, ["创作", "资料", "作品", "任务"]);
  assert.equal(await p.locator("#workspace-tabs .liquid-glass-tab").count(), 4);
  for (const id of ["tab-workshop", "tab-sources", "tab-today", "tab-schedule"]) {
    assert.equal(await p.locator("#" + id).count(), 1, `missing #${id}`);
  }

  await p.waitForSelector(".md-empty");
  assert.equal(await p.locator(".story-board img").count(), 0);
  assert.equal(await p.locator(".example-art").count(), 0);
  assert.equal(await p.locator(".studio-conversation").isVisible(), true);
  assert.equal(await p.locator(".story-examples button").count(), 3);
  await noOverflow("desktop startup");
  const asideBox = await p.locator(".studio-conversation").boundingBox();
  const mainBox = await p.locator("main.md-workspace").boundingBox();
  const layoutBox = await p.locator(".story-layout").boundingBox();
  assert.ok(asideBox && mainBox && layoutBox);
  assert.ok(asideBox.x < mainBox.x, "conversation must sit left of workspace on desktop");
  const ratio = asideBox.width / layoutBox.width;
  assert.ok(ratio >= 0.22 && ratio <= 0.5, `conversation width ratio ${ratio}`);

  const splitter = p.locator(".md-splitter");
  assert.equal(await splitter.getAttribute("role"), "separator");
  assert.equal(await splitter.getAttribute("aria-orientation"), "vertical");
  await splitter.focus();
  await p.keyboard.press("End");
  await p.waitForFunction(() => document.querySelector(".md-splitter")?.getAttribute("aria-valuenow") === "48");
  await p.keyboard.press("Home");
  await p.waitForFunction(() => document.querySelector(".md-splitter")?.getAttribute("aria-valuenow") === "24");
  for (let i = 0; i < 4; i += 1) await p.keyboard.press("ArrowRight");
  await p.waitForFunction(() => document.querySelector(".md-splitter")?.getAttribute("aria-valuenow") === "32");
  const sepBox = await splitter.boundingBox();
  assert.ok(sepBox);
  await p.mouse.move(sepBox.x + 3, sepBox.y + sepBox.height / 2);
  await p.mouse.down();
  await p.mouse.move(layoutBox.x + layoutBox.width * 0.4, sepBox.y + sepBox.height / 2, { steps: 6 });
  await p.mouse.up();
  await p.waitForFunction(() => Number(document.querySelector(".md-splitter")?.getAttribute("aria-valuenow")) >= 38);
  await splitter.dblclick();
  await p.waitForFunction(() => document.querySelector(".md-splitter")?.getAttribute("aria-valuenow") === "32");

  const prompt = p.locator("#chat-form textarea");
  await prompt.fill("跨标签保留的草稿");
  for (const [tab, panel] of [["#tab-sources", "#panel-sources"], ["#tab-today", "#panel-today"], ["#tab-schedule", "#panel-schedule"]]) {
    await p.click(tab);
    await p.waitForSelector(panel);
    assert.equal(await prompt.isVisible(), true);
    assert.equal(await prompt.inputValue(), "跨标签保留的草稿");
    assert.equal(await p.locator(".studio-conversation").isVisible(), true);
  }
  await p.click("#tab-workshop");
  await p.waitForSelector("#panel-workshop:not([hidden])");
  assert.equal(await prompt.inputValue(), "跨标签保留的草稿");

  await p.locator(".story-examples button").first().click();
  await p.waitForSelector(".story-board img", { timeout: 30000 });
  await p.locator(".story-log [role=status]").filter({ hasText: "逐张回读" }).waitFor({ timeout: 30000 });
  assert.equal(await p.locator(".story-strip img").count(), 4);

  await p.locator("main.md-workspace").click({ position: { x: 20, y: 20 } });
  await p.keyboard.press("2");
  await p.waitForFunction(() => document.querySelector(".md-studio")?.getAttribute("data-studio-mode") === "B");
  assert.equal(await p.getByRole("button", { name: "B 专注编辑", exact: true }).getAttribute("aria-pressed"), "true");
  assert.equal(await p.getByRole("button", { name: "页面前移", exact: true }).isDisabled(), true);
  await p.getByRole("button", { name: "下一页", exact: true }).click();
  await p.waitForSelector('[alt="图文第2页"]');
  await p.getByRole("button", { name: "页面前移", exact: true }).click();
  await p.waitForFunction(() => document.querySelector(".story-desk footer small")?.textContent?.includes("1 / 4"), null, { timeout: 30000 });
  await p.getByRole("button", { name: "页面后移", exact: true }).click();
  await p.waitForFunction(() => document.querySelector(".story-desk footer small")?.textContent?.includes("2 / 4"), null, { timeout: 30000 });
  await p.getByRole("button", { name: "上一页", exact: true }).click();
  await p.waitForSelector('[alt="图文第1页"]');
  await p.getByRole("button", { name: "编辑第 1 页", exact: true }).click();
  await p.waitForSelector('[aria-label="页标题"]');
  await p.getByRole("button", { name: "取消", exact: true }).click();
  await p.getByRole("button", { name: "锁定标题", exact: true }).click();
  await p.getByRole("button", { name: "已锁定", exact: true }).waitFor();
  const titleBefore = await p.locator("main.md-workspace header strong").innerText();
  await prompt.fill("第1页标题改为新标题");
  await prompt.press("Enter");
  await p.locator(".story-log [role=status]").filter({ hasText: "标题已锁定" }).waitFor();
  assert.equal(await p.locator("main.md-workspace header strong").innerText(), titleBefore);
  await p.getByRole("button", { name: "已锁定", exact: true }).click();
  await p.getByRole("button", { name: "锁定标题", exact: true }).waitFor();

  await p.locator("main.md-workspace").click({ position: { x: 20, y: 20 } });
  await p.keyboard.press("3");
  await p.waitForFunction(() => document.querySelector(".md-studio")?.getAttribute("data-studio-mode") === "C");
  await p.waitForSelector("[data-reader-identity]");
  assert.ok((await p.locator("[data-reader-identity]").innerText()).includes("默认账号"));
  assert.equal(await p.locator(".md-modes").count(), 0);
  assert.equal(await p.locator("main.md-workspace header").count(), 0);

  await p.locator("main.md-workspace").click({ position: { x: 20, y: 20 } });
  await p.keyboard.press("1");
  await p.waitForFunction(() => document.querySelector(".md-studio")?.getAttribute("data-studio-mode") === "A");
  await prompt.fill("草稿");
  await prompt.press("2");
  assert.equal(await prompt.inputValue(), "草稿2");
  assert.equal(await p.locator(".md-studio").getAttribute("data-studio-mode"), "A");

  await p.getByRole("button", { name: "网页", exact: true }).click();
  await p.waitForSelector(".web-pane");
  const webInput = p.locator('.web-pane input[aria-label="网页地址"]');
  await webInput.fill("https://example.invalid/page");
  await p.click("#tab-sources");
  await p.waitForSelector("#panel-sources");
  await p.click("#tab-workshop");
  await p.waitForSelector("#panel-workshop:not([hidden])");
  assert.equal(await webInput.inputValue(), "https://example.invalid/page");
  await p.getByRole("button", { name: "关闭网页", exact: true }).click();
  await p.waitForSelector(".web-pane", { state: "detached" });

  await prompt.fill("设置打开前的草稿");
  await p.click("#tab-sources");
  await p.waitForSelector("#panel-sources");
  await p.locator('input[aria-label="选择本地资料"]').setInputFiles({
    name: "采访.md",
    mimeType: "text/markdown",
    buffer: Buffer.from("# 采访\n本地素材"),
  });
  await p.getByText("采访.md · 本次发送到模型", { exact: false }).waitFor();
  assert.equal(await prompt.inputValue(), "设置打开前的草稿");
  await p.click("#tab-workshop");
  await p.waitForSelector("#panel-workshop:not([hidden])");
  await p.getByText("采访.md · 本次发送到模型", { exact: false }).waitFor();
  await p.getByText("采访.md · 本次发送到模型", { exact: false }).click();
  await p.waitForSelector(".story-attachment", { state: "detached" });

  await p.click("#studio-avatar");
  const drawer = p.locator(".md-avatar-menu");
  await drawer.waitFor();
  for (const label of ["个人信息", "它了解的我", "待我处理", "身份切换"]) {
    assert.equal(await drawer.getByRole("button", { name: label, exact: true }).count(), 1, `avatar missing ${label}`);
  }
  await drawer.getByRole("button", { name: "它了解的我", exact: true }).click();
  await p.getByText("创作记忆", { exact: true }).waitFor();
  await p.fill("#ext-memory-text", "E2E 偏好短句");
  await p.click("#btn-ext-memory-add");
  const memoryRow = p.locator("#ext-memory-list li").filter({ hasText: "E2E 偏好短句" });
  await memoryRow.waitFor();
  await memoryRow.getByRole("button", { name: "删除记忆" }).click();
  await memoryRow.waitFor({ state: "detached" });
  await drawer.getByRole("button", { name: "待我处理", exact: true }).click();
  await p.getByText("当前没有待我处理的事项。", { exact: true }).waitFor();
  await drawer.getByRole("button", { name: "身份切换", exact: true }).click();
  await p.waitForSelector("#creator-account-panel");
  assert.equal(await prompt.inputValue(), "设置打开前的草稿");
  await p.keyboard.press("Escape");
  await p.locator(".md-avatar-menu").waitFor({ state: "detached" });

  await p.click('button[aria-label="设置"]');
  await p.waitForSelector("dialog.md-settings[open]");
  await p.getByText("平台账号", { exact: true }).first().waitFor();
  await p.getByText("API 与密钥", { exact: true }).click();
  await p.waitForSelector(".accounts-ai-grid");
  await p.waitForFunction(() => document.querySelector("#llm-status")?.textContent?.trim().length > 0);
  await p.fill("#llm-provider-name", "E2E 连接测试");
  await p.fill("#llm-base-url", "http://127.0.0.1:" + authPort + "/v1");
  await p.fill("#llm-model", "e2e-model");
  await p.fill("#llm-api-key", "fixture-demo-key-123");
  await p.click("#btn-llm-test");
  await p.waitForFunction(() => {
    const text = document.querySelector("#llm-test-status")?.textContent?.trim() ?? "";
    return text.length > 0 && !text.includes("正在测试");
  });
  assert.equal(await p.inputValue("#llm-provider-name"), "E2E 连接测试");
  assert.equal(await p.inputValue("#llm-base-url"), "http://127.0.0.1:" + authPort + "/v1");
  assert.equal(await p.inputValue("#llm-model"), "e2e-model");
  assert.equal(await p.inputValue("#llm-api-key"), "fixture-demo-key-123");

  await p.getByText("外观", { exact: true }).click();
  await p.waitForSelector("#studio-appearance-panel");
  await p.getByRole("button", { name: "Paper", exact: true }).click();
  await p.waitForSelector(".md-studio.studio-theme-paper");
  await p.fill('[aria-label="伙伴名称"]', "小M");
  await p.getByRole("button", { name: "Apple", exact: true }).click();
  await p.waitForSelector(".md-studio.studio-theme-apple");
  await p.keyboard.press("Escape");
  await p.waitForSelector("dialog.md-settings", { state: "hidden" });
  assert.equal(await p.locator("#tab-workshop").getAttribute("aria-selected"), "true");
  assert.equal(await prompt.inputValue(), "设置打开前的草稿");
  assert.ok((await p.locator(".story-talk h2").innerText()).includes("小M"));
  assert.equal(await p.locator(".story-board img").count(), 1);

  await p.click('button[aria-label="设置"]');
  await p.waitForSelector("dialog.md-settings[open]");
  await p.getByText("工具与扩展", { exact: true }).click();
  await p.waitForSelector("#studio-tools-panel");
  const skillToggle = p.locator('#studio-tools-panel input[aria-label^="启用技能"]').first();
  await skillToggle.waitFor();
  assert.ok((await p.locator("#studio-tools-panel .md-tools-toggle").count()) >= 2);
  await p.waitForFunction(() => {
    const input = document.querySelector('#studio-tools-panel input[aria-label^="启用技能"]');
    return input && !input.disabled;
  });
  const skillChecked = await skillToggle.isChecked();
  await skillToggle.click();
  await p.waitForFunction((expected) => {
    const input = document.querySelector('#studio-tools-panel input[aria-label^="启用技能"]');
    return input && !input.disabled && input.checked === expected;
  }, !skillChecked);
  await skillToggle.click();
  await p.waitForFunction((expected) => {
    const input = document.querySelector('#studio-tools-panel input[aria-label^="启用技能"]');
    return input && !input.disabled && input.checked === expected;
  }, skillChecked);
  const computerUse = p.locator('#studio-tools-panel input[aria-label="启用 Computer Use 受控操作"]');
  assert.equal(await computerUse.isChecked(), true);
  await computerUse.click();
  assert.equal(await computerUse.isChecked(), false);
  await computerUse.click();
  assert.equal(await computerUse.isChecked(), true);
  await p.getByRole("button", { name: "试调受控操作", exact: true }).click();
  await p.waitForFunction(() => document.querySelector(".md-tools-status")?.textContent?.trim().length > 0);
  await p.getByRole("button", { name: "打开扩展中心", exact: true }).click();
  await p.waitForSelector("#extension-center");
  await p.waitForSelector("#extension-tabs");
  await p.click("#btn-extension-close");
  await p.waitForSelector("#extension-center", { state: "detached" });
  await p.waitForSelector("dialog.md-settings", { state: "hidden" });
  assert.equal(await prompt.inputValue(), "设置打开前的草稿");

  await resize(390, 844);
  await noOverflow("narrow 390px");
  assert.equal(await p.locator(".md-top #workspace-tabs .liquid-glass-tab").count(), 4);
  const narrowMain = await p.locator("main.md-workspace").boundingBox();
  const narrowAside = await p.locator(".studio-conversation").boundingBox();
  assert.ok(narrowMain && narrowAside);
  assert.ok(narrowMain.y + narrowMain.height <= narrowAside.y + 4, "narrow layout must stack workspace above conversation");
  assert.ok(narrowAside.x >= -1 && narrowAside.x + narrowAside.width <= 392);
  assert.equal(await p.locator(".studio-conversation").isVisible(), true);
  assert.equal(await prompt.isVisible(), true);
  const saveButton = p.locator("button.story-dark");
  assert.equal(await saveButton.isVisible(), true);
  assert.equal(await saveButton.isEnabled(), true);
  await saveButton.scrollIntoViewIfNeeded();
  const saveBox = await saveButton.boundingBox();
  assert.ok(saveBox && saveBox.y >= 0 && saveBox.y + saveBox.height <= 845, "save button must stay accessible");
  await p.click("#tab-sources");
  await p.waitForSelector("#panel-sources");
  await noOverflow("narrow sources");
  assert.equal(await prompt.inputValue(), "设置打开前的草稿");
  await p.click("#tab-workshop");
  await p.waitForSelector("#panel-workshop:not([hidden])");
  await noOverflow("narrow workshop");

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  await p.screenshot({ path: join(home, "workbench-narrow.png") });
  console.log("Studio workbench E2E passed: 4 tabs, persistent pane, modes, avatar menu, settings preservation, 390px layout.");
} finally {
  authServer.close();
  if (!p.isClosed()) {
    await p.screenshot({ path: join(home, "end.png") }).catch(() => undefined);
  }
  await app.close();
}
