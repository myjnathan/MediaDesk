import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { createSmokeHome, invoke, launchSmoke } from "./smoke-app.mjs";

const output = process.argv[2];
if (!output) throw Error("missing report output path");
const { home, data, user } = await createSmokeHome("md-workbench-ui-");
const officialProcesses = () => execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })
  .split("\n").filter(line => /dsh[/\\]lib[/\\]bin\.js.*--profile web/.test(line)).length;
async function waitForState(page, predicate, label) { const deadline = Date.now() + 8000; let last; while (Date.now() < deadline) { const result = await invoke(page, "dsh:workbench", { op: "state" }); last = result; if (result.ok === true && predicate(result.data)) return; await new Promise(resolve => setTimeout(resolve, 50)); } throw Error(`state timeout: ${label}: ${JSON.stringify(last)}`); }
async function waitUntil(predicate, label, timeout = 8_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw Error(`timeout: ${label}`);
}
let app;
try {
  const launched = await launchSmoke({ home, data, user });
  app = launched.app;
  const { page, pageErrors, consoleErrors } = launched;
  if (process.env.MEDIADESK_PACKAGED_BIN) {
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.showInactive(); });
    await page.waitForFunction(() => document.visibilityState === "visible");
  }
  assert.equal(await page.locator(".workspace").count(), 1, "default path keeps existing creation workspace");
  assert.equal(await page.locator('textarea[aria-label="对话输入"]').count(), 1, "default path keeps existing conversation");
  await page.locator('button[aria-label="设置"]').click();
  await page.waitForSelector('[role="dialog"]');
  const enableButton = page.locator("button", { hasText: "启用官方工作台" });
  assert.equal(await enableButton.getAttribute("aria-pressed"), "false");
  await enableButton.click();
  await page.waitForSelector('.md-workbench-live-stage[data-host-phase="ready"]', { timeout: 30_000 });
  await page.waitForSelector('.md-workbench-surface[data-phase="ready"]');
  assert.equal(await page.locator(".workspace").count(), 0, "enabled home replaces old creation surface");
  assert.equal(await page.locator('textarea[aria-label="对话输入"]').count(), 0, "legacy writable conversation is removed with the old creation surface");
  assert.equal(await page.locator(".md-aside").count(), 0, "no parallel old chat sidebar while official workbench is active");
  assert.equal(await page.locator(".md-splitter").count(), 0);
  assert.equal(await page.locator(".md-nav").count(), 1, "MediaDesk navigation remains");
  const ready = await invoke(page, "dsh:workbench", { op: "state" });
  assert.equal(ready.ok, true);
  assert.equal(ready.data.phase, "ready");
  assert.equal(ready.data.visible, true);
  const rect = await page.locator(".md-workbench-live-stage").evaluate(element => {
    const box = element.getBoundingClientRect();
    return { x: Math.floor(box.left), y: Math.floor(box.top), width: Math.floor(box.width), height: Math.floor(box.height) };
  });
  assert.equal(rect.x >= 0 && rect.width > rect.x && rect.height > 0, true);
  assert.equal(officialProcesses(), 1);
  const extensionMarker = await app.evaluate(async ({ webContents }) => {
    const pages = webContents.getAllWebContents().filter(contents => /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(contents.getURL()));
    return pages.length === 1 ? await pages[0].executeJavaScript("document.documentElement.dataset.mediadeskExtension || ''") : `unexpected-pages-${pages.length}`;
  });
  assert.equal(extensionMarker, "illustration_render:read-only;candidate:read-only");
  await page.locator('button[aria-label="设置"]').click();
  await page.waitForSelector('[role="dialog"]');
  await waitForState(page, value => value.visible === false, "drawer hides view");
  assert.equal(officialProcesses(), 1, "covered view hides rather than destroying its official process");
  await page.keyboard.press("Escape");
  await waitForState(page, value => value.visible === true, "drawer close restores view");
  await page.locator("button", { hasText: "审阅候选" }).click();
  await page.waitForSelector(".candidate-review-backdrop");
  await waitForState(page, value => value.visible === false, "dialog hides view");
  await page.locator('button[aria-label="关闭候选审阅"]').click();
  await page.waitForSelector(".candidate-review-backdrop", { state: "detached" });
  await waitForState(page, value => value.visible === true, "dialog close restores view");
  await page.locator(".md-nav button", { hasText: "作品" }).click();
  await page.locator("h1", { hasText: /^作品$/ }).waitFor();
  await waitForState(page, value => value.phase === "idle", "workbench idle");
  await waitUntil(() => officialProcesses() === 0, "works route stops official process");
  await page.locator(".md-nav button", { hasText: "任务" }).click();
  await page.locator("h1", { hasText: /^任务$/ }).waitFor();
  await page.locator(".md-nav button", { hasText: "资料" }).click();
  await page.waitForSelector(".archive-shell");
  await waitForState(page, value => value.phase === "idle", "route leaves workbench");
  assert.equal(await page.locator(".md-workbench-live-stage").count(), 0);
  await waitUntil(() => officialProcesses() === 0, "official process exit after leaving home");
  await page.locator(".md-nav button", { hasText: "创作" }).click();
  await page.waitForSelector('.md-workbench-live-stage[data-host-phase="ready"]', { timeout: 30_000 });
  assert.equal(officialProcesses(), 1);
  await page.locator('button[aria-label="设置"]').click();
  await page.waitForSelector('[role="dialog"]');
  const disableButton = page.locator("button", { hasText: "关闭官方工作台并返回旧创作区" });
  assert.equal(await disableButton.getAttribute("aria-pressed"), "true");
  await disableButton.click();
  await page.waitForSelector(".workspace");
  await page.waitForSelector('textarea[aria-label="对话输入"]');
  await waitUntil(() => officialProcesses() === 0, "reload cleanup before rollback");
  assert.equal(await page.locator(".md-workbench-live-stage").count(), 0);
  await waitForState(page, value => value.phase === "idle", "reload cleanup");
  const rolledBack = await invoke(page, "dsh:workbench", { op: "state" });
  assert.equal(rolledBack.ok, true);
  assert.equal(rolledBack.data.phase, "idle");
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  const report = {
    schema: "mediadesk-dsh-workbench-ui-smoke/v1", ok: true, defaultWorkspacePreserved: true, settingsToggleEnabled: true, settingsToggleDisabled: true,
    enabledReplacedCreation: true, readyVisible: true, nativeBounds: rect, extensionMarker,
    legacySessionRetired: true, legacySessionRestoredOnRollback: true,
    drawerHidView: true, closeRestoredView: true, dialogHidView: true, dialogCloseRestoredView: true,
    worksRouteMounted: true, tasksRouteMounted: true, sourcesRouteMounted: true,
    leavingHomeDisposed: true, returningHomeRestarted: true,
    rollbackRestoredDefault: true, rollbackOfficialProcesses: officialProcesses(),
    officialProcessesAtEnd: officialProcesses(), pageErrors: pageErrors.length, consoleErrors: consoleErrors.length,
  };
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await app?.close().catch(() => undefined);
  await rm(home, { recursive: true, force: true });
}
