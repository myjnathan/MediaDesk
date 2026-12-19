// Run after npm run build. The model is deterministic; UI, IPC and disk are real.
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "playwright-core";
import { closeElectronApp, GOOD_KEY, startLlmStub } from "./smoke-llm-stub.mjs";

const main = fileURLToPath(new URL("../dist/electron-vite/main/index.mjs", import.meta.url));
const dir = await mkdtemp(path.join(tmpdir(), "md-conversation-"));
const stub = await startLlmStub();
let app;
try {
  app = await electron.launch({
    executablePath: createRequire(import.meta.url)("electron"),
    args: [`--user-data-dir=${dir}/profile`, main],
    cwd: dir,
    env: {
      ...process.env,
      MEDIADESK_E2E: "1",
      MEDIADESK_E2E_EXPORT_DIR: path.join(dir, "exports"),
      MEDIADESK_COMPANION_PORT: "0",
      MEDIADESK_DATA_DIR: path.join(dir, "data"),
      CREATORHUB_VAULT_PASSPHRASE: "local-conversation-test",
    },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.waitForSelector("#panel-workshop:not([hidden])");
  await page.click("#btn-extension-center");
  await page.waitForSelector("#ext-skill-list .ext-item");
  assert.equal(await page.locator("#ext-skill-list .ext-item").count(), 6);
  await page.click("#btn-ext-tab-mcp");
  await page.waitForSelector("#ext-panel-mcp #mcp-json-input");
  await page.click("#btn-ext-tab-search");
  await page.click("#btn-ext-search-mode-off");
  await page.waitForSelector('#btn-ext-search-mode-off[aria-checked="true"]');
  await page.click("#btn-extension-close");
  await page.fill("#chat-input", "/search 故宫");
  await page.press("#chat-input", "Enter");
  await page.locator("#chat-log").getByText(/联网搜索已关闭/).waitFor();
  await page.fill("#chat-input", "记住我喜欢简明的短句");
  await page.press("#chat-input", "Enter");
  await page.locator("#chat-log").getByText(/已记在本机/).waitFor();
  await page.click("#btn-extension-center");
  await page.click("#btn-ext-tab-memory");
  await page.locator("#ext-memory-list").getByText("我喜欢简明的短句").waitFor();
  await page.click('[aria-label="删除记忆"]');
  await page.waitForSelector("#ext-memory-list", { state: "detached" });
  await page.click("#btn-extension-close");
  await page.click("#btn-editor-empty-chat");
  await page.waitForSelector("#chat-input:focus");
  const chat = await page.locator(".companion-sidebar").boundingBox();
  assert.ok(chat);
  const pet = await page.locator('[data-muse-slot-id="companion"]').boundingBox();
  assert.ok(pet && Math.abs(pet.x + pet.width / 2 - chat.x - chat.width / 2) < 2);
  assert.ok(pet.y < 60, "Muse should sit above conversation");
  for (const id of ["workspace-tabs", "btn-chat-reset", "btn-toggle-sidebar", "btn-command-palette"]) {
    const box = await page.locator("#" + id).boundingBox();
    assert.ok(box && box.x >= chat.x + chat.width - 1, id + " must be on the right");
  }
  await page.click("#tab-accounts");
  await page.click("#btn-accounts-tab-ai");
  await page.fill("#llm-base-url", stub.baseUrl);
  await page.fill("#llm-model", "e2e-model");
  await page.fill("#llm-api-key", GOOD_KEY);
  await page.click("#llm-form button[type=submit]");
  await page.waitForFunction(() => document.querySelector("#llm-api-key").value === "");
  await page.click("#tab-today");
  async function send(text) {
    await page.fill("#chat-input", text);
    await page.press("#chat-input", "Enter");
  }
  await send("帮我写一篇小红书图文，主题是周末在公园散步");
  const image = page.locator("#pub-card-image");
  await image.waitFor();
  const cover = await image.getAttribute("src");
  assert.match(cover, /^data:image\/png;base64,/);
  assert.equal(await image.evaluate((el) => el.naturalWidth), 1080);
  await page.waitForSelector('[data-xhs-native-preview="true"] .pub-xhs-title');
  await page.selectOption("#preview-artwork", "plain");
  await page.waitForFunction(src => {
    const current = document.getElementById("pub-card-image");
    return current?.complete && current.src !== src;
  }, cover);
  await page.selectOption("#preview-artwork", "auto");
  await page.waitForFunction(src => document.getElementById("pub-card-image")?.src === src, cover);
  await page.click("#btn-preview-next-page");
  const body = await image.getAttribute("src");
  assert.notEqual(body, cover);
  await page.click("#btn-preview-export-png");
  await page.waitForSelector("#btn-preview-open-export");
  const out = path.join(dir, "exports");
  const names = (await readdir(out)).filter((name) => name.endsWith(".png")).sort();
  assert.ok(names.length >= 2);
  for (const [index, source] of [cover, body].entries()) {
    const bytes = await readFile(path.join(out, names[index]));
    assert.ok(bytes.equals(Buffer.from(source.split(",")[1], "base64")), "export must match preview page " + index);
  }
  await page.click("#btn-preview-platform-wechat-mp");
  await page.waitForSelector("#pub-wechat-article .pub-wx-body h1");
  assert.equal(await page.locator("#pub-wechat-article h1").count(), 1);
  assert.match(await page.innerText("#pub-wechat-article"), /第一段已优化/);
  await page.click("#btn-preview-platform-xiaohongshu");
  await image.waitFor();
  await page.click("#btn-mode-edit");
  await page.waitForSelector("#draft-editor");
  assert.ok(await page.isEditable("#draft-editor"));
  assert.match(await page.inputValue("#draft-editor"), /第一段已优化/);
  await page.fill("#draft-editor", "这是我的手动修改，必须保留。");
  await page.click("#btn-editor-save");
  await page.waitForFunction(async () => {
    const result = await window.creatorhub.invoke("workspace:snapshot");
    return result.data.drafts.length === 1 && result.data.drafts[0].markdown.includes("这是我的手动修改");
  }, undefined, { timeout: 8000 });
  await page.click("#btn-mode-preview");
  await image.waitFor();
  await page.click("#btn-preview-next-page");
  assert.notEqual(await image.getAttribute("src"), body, "changed text must refresh the body");
  await send("另写一篇关于雨天骑行的小红书");
  await page.waitForFunction(() => document.querySelectorAll("#draft-list .draft-select").length === 2);
  await page.waitForSelector("#pub-card-image");
  assert.equal(await page.locator("#btn-preview-open-export").count(), 0);
  assert.equal(await page.locator("#export-status").textContent({ timeout: 2000 }), "");
  const rows = await page.locator("#draft-list .draft-select").evaluateAll(items =>
    items.map(item => Math.round(item.getBoundingClientRect().top)));
  assert.equal(new Set(rows).size, 1);
  await page.reload();
  await page.waitForSelector("#draft-list .draft-select");
  const drafts = await page.evaluate(async () => (await window.creatorhub.invoke("workspace:snapshot")).data.drafts);
  assert.equal(drafts.length, 2);
  assert.ok(drafts.some((d) => d.markdown.includes("这是我的手动修改")));
  assert.ok(drafts.some((d) => d.markdown.includes("第一段已优化")));
  assert.deepEqual(errors, []);
  console.log("Conversation workspace smoke passed");
} finally {
  if (app) await closeElectronApp(app);
  await stub.close();
  await rm(dir, { recursive: true, force: true });
}
