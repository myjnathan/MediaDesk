import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { assertNoOverflow, createSmokeHome, launchSmoke, resizeWindow } from "./smoke-app.mjs";

const { home, data, user } = await createSmokeHome("md-model-hydration-");
const gate = `${home}/llm-config.gate`;
await writeFile(gate, "hold");
console.log("Isolated run", home);
const { app, page, pageErrors, consoleErrors } = await launchSmoke({
  home,
  data,
  user,
  extraEnv: { MEDIADESK_E2E_LLM_GET_CONFIG_GATE: gate },
});
const modelButton = page.locator("button.model");
const dialog = (title) => page.locator(`.md-dialog[aria-label="${title}"]`);
async function closeDialog(title) {
  const target = dialog(title);
  await target.locator('button[aria-label="关闭"]').click();
  await target.waitFor({ state: "detached" });
}

async function assertAvatarGeometry(avatar, label) {
  await assertNoOverflow(page, label);
  const layout = await avatar.evaluate((node) => {
    const rect = (element) => {
      const box = element.getBoundingClientRect();
      return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: box.width, height: box.height };
    };
    const body = node.querySelector(".md-dialog-body");
    const grow = node.querySelector(".list-row .grow");
    const accountName = node.querySelector(".list-row .grow b");
    const small = node.querySelector(".list-row small");
    const head = node.querySelector(".md-dialog-head");
    const title = node.querySelector(".md-dialog-head h2");
    const close = node.querySelector('button[aria-label="关闭"]');
    const alphaToken = (token) => {
      const trimmed = token.trim();
      if (trimmed === "none") return 0;
      const value = trimmed.endsWith("%") ? Number(trimmed.slice(0, -1)) / 100 : Number(trimmed);
      return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
    };
    const colorAlpha = (value) => {
      const text = String(value).trim().toLowerCase();
      if (text === "transparent") return 0;
      const hex = text.match(/^#([0-9a-f]{4}|[0-9a-f]{8})$/);
      if (hex) {
        const alpha = hex[1].length === 4 ? hex[1][3] + hex[1][3] : hex[1].slice(6);
        return parseInt(alpha, 16) / 255;
      }
      const open = text.indexOf("(");
      const end = text.lastIndexOf(")");
      if (open < 0 || end <= open) return 1;
      const body = text.slice(open + 1, end);
      if (body.includes("/")) return alphaToken(body.slice(body.lastIndexOf("/") + 1));
      const parts = body.split(",");
      return parts.length === 4 ? alphaToken(parts[3]) : 1;
    };
    const effectiveOpacity = (element) => {
      let result = 1;
      for (let current = element; current; current = current.parentElement) {
        result *= Number(getComputedStyle(current).opacity);
      }
      return result;
    };
    const paints = (element, style) => {
      const box = element.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0 || style.display === "none" ||
        style.visibility === "hidden" || effectiveOpacity(element) <= 0.01) return false;
      if (colorAlpha(style.backgroundColor) > 0 || style.backgroundImage !== "none") return true;
      if (style.boxShadow !== "none" || style.filter !== "none") return true;
      const fill = style.getPropertyValue("-webkit-text-fill-color") || style.color;
      if (colorAlpha(style.color) > 0.01 && colorAlpha(fill) > 0.01 &&
        [...element.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim())) return true;
      for (const side of ["Top", "Right", "Bottom", "Left"]) {
        if (Number.parseFloat(style[`border${side}Width`]) > 0 &&
          style[`border${side}Style`] !== "none" &&
          colorAlpha(style[`border${side}Color`]) > 0.01) return true;
      }
      return ["IMG", "SVG", "VIDEO", "CANVAS", "INPUT", "BUTTON", "SELECT", "TEXTAREA"].includes(element.tagName);
    };
    const hitTest = (element) => {
      const box = element.getBoundingClientRect();
      const forced = [];
      try {
        for (const candidate of document.querySelectorAll("*")) {
          if (candidate === element || element.contains(candidate) || candidate.contains(element)) continue;
          const candidateStyle = getComputedStyle(candidate);
          if (candidateStyle.pointerEvents !== "none" || !paints(candidate, candidateStyle)) continue;
          const inline = candidate.style;
          forced.push({
            element: candidate, value: inline.getPropertyValue("pointer-events"),
            priority: inline.getPropertyPriority("pointer-events"),
          });
          inline.setProperty("pointer-events", "auto", "important");
        }
        return [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.2], [0.5, 0.8]].every(([fx, fy]) => {
          const hit = document.elementFromPoint(box.left + box.width * fx, box.top + box.height * fy);
          return Boolean(hit && (hit === element || element.contains(hit)));
        });
      } finally {
        for (const item of forced) {
          if (item.value) item.element.style.setProperty("pointer-events", item.value, item.priority);
          else item.element.style.removeProperty("pointer-events");
        }
      }
    };
    const measurements = (element) => {
      const style = getComputedStyle(element);
      return {
        ...rect(element), scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
        scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
        visible: style.display !== "none" && style.visibility !== "hidden" &&
          Number(style.opacity) > 0.01 && element.getClientRects().length > 0,
        effectiveOpacity: effectiveOpacity(element),
        textAlpha: Math.min(colorAlpha(style.color),
          colorAlpha(style.getPropertyValue("-webkit-text-fill-color") || style.color)),
        hitOk: hitTest(element),
      };
    };
    return {
      innerWidth, innerHeight, drawer: rect(node), body: measurements(body), grow: measurements(grow),
      name: measurements(accountName), small: measurements(small), head: measurements(head), title: measurements(title),
      close: measurements(close), text: small.textContent,
    };
  });
  const { drawer, body, grow, name: accountName, small, head, title, close } = layout;
  const textBearing = new Set(["title", "account name", "subtitle", "close"]);
  assert.ok(drawer.left >= 0 && drawer.top >= 0 && drawer.right <= layout.innerWidth + 1 &&
    drawer.bottom <= layout.innerHeight + 1, `${label}: drawer outside viewport ${JSON.stringify(layout)}`);
  for (const [labelName, box, limit] of [
    ["subtitle", small, grow], ["title", title, head], ["body", body, drawer], ["head", head, drawer],
    ["account name", accountName, grow], ["close", close, head],
  ]) {
    assert.ok(box.visible && box.width > 0 && box.height > 0, `${label}: ${labelName} is hidden or has no box`);
    assert.ok(box.effectiveOpacity > 0.01, `${label}: ${labelName} is transparent through an ancestor or itself`);
    if (textBearing.has(labelName)) {
      assert.ok(box.textAlpha > 0.01, `${label}: ${labelName} text is transparent`);
    }
    assert.equal(box.hitOk, true, `${label}: ${labelName} is occluded or not hit-testable`);
    assert.ok(box.left >= limit.left - 1 && box.right <= limit.right + 1 && box.top >= limit.top - 1 &&
      box.bottom <= limit.bottom + 1, `${label}: ${labelName} escapes its container ${JSON.stringify(layout)}`);
    assert.ok(box.scrollWidth <= box.clientWidth + 1, `${label}: ${labelName} horizontal overflow ${JSON.stringify(layout)}`);
    if (labelName !== "body") {
      assert.ok(box.scrollHeight <= box.clientHeight + 1, `${label}: ${labelName} vertical clipping ${JSON.stringify(layout)}`);
    }
  }
  for (const [labelName, box] of [["body", body], ["grow", grow], ["head", head]]) {
    assert.ok(box.left >= drawer.left - 1 && box.right <= drawer.right + 1, `${label}: ${labelName} outside drawer`);
  }
  for (const [labelName, box] of [["account name", accountName], ["subtitle", small], ["identity block", grow]]) {
    assert.ok(box.left >= body.left - 1 && box.right <= body.right + 1 && box.top >= body.top - 1 &&
      box.bottom <= body.bottom + 1, `${label}: ${labelName} is clipped outside the visible body`);
  }
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
    Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  assert.ok(overlap(title, close) <= 1, `${label}: title overlaps close button`);
  assert.ok(overlap(accountName, small) <= 1, `${label}: account name overlaps subtitle`);
  assert.ok(overlap(small, close) <= 1, `${label}: subtitle overlaps close button`);
  return layout;
}

async function assertMutationRejected(avatar, label, apply, undo) {
  await apply();
  try {
    await assert.rejects(() => assertAvatarGeometry(avatar, label));
  } finally {
    await undo();
  }
  await assertAvatarGeometry(avatar, `${label} restored`);
}

try {
  await modelButton.waitFor();
  const loadingLabel = await modelButton.innerText();
  assert.equal(loadingLabel.trim(), "正在读取模型…");
  assert.doesNotMatch(loadingLabel, /演示模式/);

  await resizeWindow(app, page, 360, 640);
  await page.waitForTimeout(180);
  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  const avatar = dialog("个人信息 · 它了解的我 · 待我处理");
  await avatar.waitFor();
  const avatarLoading = (await avatar.locator("small").first().textContent())?.trim();
  assert.equal(avatarLoading, "当前创作身份 · 正在读取模型配置");
  assert.doesNotMatch(avatarLoading, /仅本机演示空间/);
  await assertAvatarGeometry(avatar, "narrow loading avatar");
  assert.equal((await modelButton.innerText()).trim(), "正在读取模型…");
  await page.screenshot({ path: `${home}/model-hydration-loading-narrow.png` });
  await closeDialog("个人信息 · 它了解的我 · 待我处理");

  await page.click('button[aria-label="设置"]');
  const settings = dialog("设置");
  await settings.waitFor();
  assert.match(await settings.innerText(), /当前模型：正在读取模型…/);
  assert.doesNotMatch(await settings.innerText(), /演示模式/);
  await closeDialog("设置");

  await modelButton.click();
  const api = dialog("API 与密钥");
  await api.waitFor();
  await api.locator(".muted-note").filter({ hasText: "当前模型：正在读取模型…" }).waitFor();
  await closeDialog("API 与密钥");

  await rm(gate, { force: true });
  await page.waitForFunction(
    () => document.querySelector("button.model")?.textContent?.includes("演示模式"),
    null,
    { timeout: 8000 },
  );
  const configured = await page.evaluate(() => window.creatorhub.invoke("llm:set-config", {
    model: "ux-fixture",
    apiKey: "fixture-local-key",
    baseUrl: "http://127.0.0.1:9/v1",
  }));
  assert.ok(configured.ok, JSON.stringify(configured));
  await writeFile(gate, "hold");
  await page.reload();
  await page.waitForSelector('textarea[aria-label="对话输入"]:enabled');
  assert.equal((await modelButton.innerText()).trim(), "正在读取模型…");
  assert.doesNotMatch(await modelButton.innerText(), /演示模式/);
  await rm(gate, { force: true });
  await page.waitForFunction(
    () => document.querySelector("button.model")?.textContent?.includes("ux-fixture"),
    null,
    { timeout: 8000 },
  );
  await page.click('button[aria-label="个人信息、它了解的我与待我处理"]');
  await avatar.waitFor();
  await avatar.locator("small").first().filter({ hasText: "已配置模型" }).waitFor();
  assert.equal((await avatar.locator("small").first().textContent())?.trim(), "当前创作身份 · 本机工作区，已配置模型");
  assert.equal((await modelButton.innerText()).trim(), "ux-fixture");
  await assertAvatarGeometry(avatar, "narrow ready avatar");
  await page.screenshot({ path: `${home}/model-hydration-ready-narrow.png` });
  await assertMutationRejected(avatar, "ancestor opacity",
    () => avatar.evaluate((node) => { node.style.opacity = "0"; }),
    () => avatar.evaluate((node) => { node.style.removeProperty("opacity"); }));
  await assertMutationRejected(avatar, "transparent subtitle",
    () => avatar.evaluate((node) => {
      const subtitle = node.querySelector(".list-row small");
      const invisible = "color-mix(in srgb, red 0%, transparent)";
      subtitle.style.setProperty("color", invisible);
      subtitle.style.setProperty("-webkit-text-fill-color", invisible);
    }),
    () => avatar.evaluate((node) => {
      const subtitle = node.querySelector(".list-row small");
      subtitle.style.removeProperty("color");
      subtitle.style.removeProperty("-webkit-text-fill-color");
    }));
  const overlay = () => avatar.evaluate((node) => {
    const guard = node.ownerDocument.createElement("div");
    guard.id = "geometry-occluder";
    for (const [key, value] of Object.entries({
      position: "fixed", inset: "0", zIndex: "2147483647", background: "rgba(0,0,0,0.2)",
      pointerEvents: "none",
    })) guard.style[key] = value;
    node.ownerDocument.body.append(guard);
  });
  const removeOverlay = () => page.evaluate(() => {
    document.getElementById("geometry-occluder")?.remove();
  });
  await assertMutationRejected(avatar, "external occluder", overlay, removeOverlay);
  const invisibleOverlay = () => avatar.evaluate((node) => {
    const guard = node.ownerDocument.createElement("div");
    guard.id = "invisible-helper-occluder";
    for (const [key, value] of Object.entries({
      position: "fixed", inset: "0", zIndex: "2147483647", background: "rgba(0,0,0,0.2)",
      pointerEvents: "none", opacity: "0",
    })) guard.style[key] = value;
    node.ownerDocument.body.append(guard);
  });
  const removeInvisibleOverlay = () => page.evaluate(() => {
    document.getElementById("invisible-helper-occluder")?.remove();
  });
  await invisibleOverlay();
  try {
    await assertAvatarGeometry(avatar, "invisible pointer-events-none helper accepted");
  } finally {
    await removeInvisibleOverlay();
  }
  await assertMutationRejected(avatar, "unclickable close",
    () => avatar.evaluate((node) => {
      node.querySelector('button[aria-label="关闭"]').style.setProperty("pointer-events", "none");
    }),
    () => avatar.evaluate((node) => {
      node.querySelector('button[aria-label="关闭"]').style.removeProperty("pointer-events");
    }));
  await assertMutationRejected(avatar, "clipped drawer",
    () => avatar.evaluate((node) => { node.style.clipPath = "circle(0px)"; }),
    () => avatar.evaluate((node) => { node.style.removeProperty("clip-path"); }));
  await avatar.evaluate((node) => {
    const grow = node.querySelector(".list-row .grow");
    const name = grow.querySelector("b");
    grow.style.color = "transparent";
    name.style.color = "rgb(30, 30, 30)";
    name.style.setProperty("-webkit-text-fill-color", "currentcolor");
  });
  try {
    await assertAvatarGeometry(avatar, "opaque text leaves under transparent container");
  } finally {
    await avatar.evaluate((node) => {
      const grow = node.querySelector(".list-row .grow");
      const name = grow.querySelector("b");
      grow.style.removeProperty("color");
      name.style.removeProperty("color");
      name.style.removeProperty("-webkit-text-fill-color");
    });
  }
  await resizeWindow(app, page, 1280, 840);
  await page.waitForTimeout(180);
  await assertAvatarGeometry(avatar, "wide ready avatar");
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  console.log("Model hydration E2E passed: loading never claims demo, ready reflects config, avatar follows configured model.");
} finally {
  await rm(gate, { force: true }).catch(() => undefined);
  if (!page.isClosed()) await page.screenshot({ path: `${home}/model-hydration-end.png` }).catch(() => undefined);
  await app.close().catch(() => undefined);
}
