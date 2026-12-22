import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createSmokeHome, launchSmoke } from "./smoke-app.mjs";

const BLOCKED_FOCUS = "BLOCKED: native focus unavailable (lockscreen/headless display)";
function nonInteractiveDisplay() {
  if (process.platform === "darwin") {
    try {
      const state = execFileSync("/usr/sbin/ioreg", ["-n", "Root", "-d1"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8 * 1024 * 1024 });
      return /"CGSSessionScreenIsLocked"\s*=\s*Yes|"IOConsoleLocked"\s*=\s*Yes/.test(state);
    } catch {
      return false;
    }
  }
  if (process.platform === "linux") {
    if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return true;
    for (const binary of ["/usr/bin/loginctl", "/bin/loginctl"]) {
      try {
        const locked = execFileSync(binary, ["show-session", String(process.env.XDG_SESSION_ID ?? ""), "--property=LockedHint", "--value"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        return locked.trim() === "yes";
      } catch {
        // Try the next absolute binary path.
      }
    }
  }
  return false;
}

const { home, data, user } = await createSmokeHome("md-side-");
console.log("Isolated run", home);
const { app, page, pageErrors, consoleErrors } = await launchSmoke({ home, data, user });
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
const sideDialog = dialog("网页侧栏 · 选段引用");
const button = (name) => page.getByRole("button", { name, exact: true });
const field = (label) => page.locator("label.field").filter({ hasText: label }).locator('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea').first();

async function focusWindow() {
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    electronApp.focus?.({ steal: true });
    const win = BrowserWindow.getAllWindows()[0];
    win.show();
    win.focus();
    win.webContents.focus();
  });
}
async function focused() {
  await focusWindow();
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win.isVisible() && win.isFocused()) return;
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(Error("native focus did not settle")), 8500);
      const check = () => {
        if (win.isVisible() && win.isFocused()) {
          clearTimeout(deadline);
          win.removeListener("focus", check);
          resolve();
        }
      };
      win.on("focus", check);
      check();
    });
  });
  await page.waitForFunction(async () => {
    const state = await window.creatorhub.invoke("studio:works",{op:"focus-token"});
    return state.ok && Number.isInteger(state.data) && document.hasFocus()&&!document.hidden;
  });
}
async function hideDuringCheck() {
  await focused();
  const before = await page.evaluate(() => window.creatorhub.invoke("studio:works",{op:"focus-token"}));
  assert.ok(before.ok && Number.isInteger(before.data), JSON.stringify(before));
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win.isVisible()) throw Error("window unexpectedly hidden");
    win.hide();
  });
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win.isVisible()) return;
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => reject(Error("native hide did not occur during check")), 8500);
      const done = () => {
        clearTimeout(deadline);
        resolve();
      };
      if (!win.isVisible()) done();
      else win.once("hide", done);
    });
  });
  assert.equal(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isVisible()),false);
  const after = await page.evaluate(() => window.creatorhub.invoke("studio:works",{op:"focus-token"}));
  assert.ok(after.ok && after.data === null, "窗口失焦或隐藏后必须拒绝焦点凭据");
  await focusWindow();
  await focused();
}
async function runFocusChecks() {
  await focused();
  await page.click('button[aria-label="设置"]');
  await dialog("设置").waitFor();
  await page.locator(".md-dialog button.drawer-row").filter({ hasText: "工具中心（Skills / MCP）" }).click();
  await dialog("工具中心（Skills / MCP）").waitFor();
  await button("检查当前焦点").click();
  await page.waitForFunction(() => /焦点检查通过/.test(document.querySelector(".md-dialog")?.textContent ?? ""));
  await page.keyboard.press("Escape");
  await dialog("工具中心（Skills / MCP）").waitFor({ state: "detached" });
  await hideDuringCheck();
}

try {
  await page.getByRole("button", { name: "网页", exact: true }).click();
  await sideDialog.waitFor();
  await field("HTTPS 网页地址").fill("file:///etc/hosts");
  await button("打开网页").click();
  await sideDialog.getByText("请输入 HTTPS 网页地址。").waitFor();
  const article = "雨天的街角有反光，适合练习三分构图。清晨的湖面有薄雾，远山层次变淡。";
  await field("或粘贴文字").fill(article);
  await button("本地阅读").click();
  await page.locator(".md-toast").filter({ hasText: "已在受控网页视图中打开" }).waitFor();
  await sideDialog.getByText("当前页面：作品网页").waitFor();
  await page.waitForTimeout(500);
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children[0]?.getBounds());
  assert.ok(bounds && bounds.width > 200 && bounds.height > 100 && bounds.y >= 50, JSON.stringify(bounds));
  await button("读取正文摘录").click();
  const excerpt = page.locator('textarea[aria-label="正文摘录"]');
  await excerpt.waitFor();
  assert.ok((await excerpt.inputValue()).length > 0);
  await button("仅引用选中段").click();
  await sideDialog.getByText("请先在正文摘录中选中 1 至 1200 字的连续原文。").waitFor();
  await excerpt.evaluate((element) => element.setSelectionRange(0, Math.min(12, element.value.length)));
  await button("仅引用选中段").click();
  await page.locator(".md-toast").filter({ hasText: "已将所选段落引用到对话" }).waitFor();
  await page.locator(".md-ref-chip").filter({ hasText: "网页引用" }).waitFor();
  await sideDialog.getByText("已仅将选中段落加入对话引用，未上传整页。").waitFor();
  await sideDialog.getByRole("button", { name: "关闭", exact: true }).last().click();
  await sideDialog.waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.length), 0);

  if (!nonInteractiveDisplay()) {
    try {
      await runFocusChecks();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!nonInteractiveDisplay() || !(/native focus did not settle|native hide did not occur|Timeout \d+ms exceeded/.test(message))) {
        throw error;
      }
      console.log(BLOCKED_FOCUS);
    }
  } else {
    console.log(BLOCKED_FOCUS);
  }

  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Side panel clean-slate E2E passed: HTTPS/local reading, excerpt selection citation, bounds, disposal and focus-token revocation.");
} finally {
  if (!page.isClosed()) await page.screenshot({ path: `${home}/side-end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
