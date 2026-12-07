import {
  E2E_BRIEFING_SUMMARY,
  LEGACY_TOKEN,
} from "./smoke-sqlite-runtime.mjs";

const PHONE = { width: 390, height: 844 };

async function waitForText(page, selector, needle, timeoutMs = 20_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}

async function revealPhonePage(app, baseUrl) {
  await app.evaluate(
    async ({ BrowserWindow }, url) => {
      const win = new BrowserWindow({
        width: 390,
        height: 844,
        useContentSize: true,
        show: false,
        autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
      });
      await win.loadURL(url);
      win.showInactive();
    },
    baseUrl,
  );

  const started = Date.now();
  while (Date.now() - started < 20_000) {
    const found = app.windows().find((candidate) => candidate.url().startsWith(baseUrl));
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("the PWA BrowserWindow was not exposed to Playwright");
}

async function pairOfferFromDesktop(page) {
  await page.click("#tab-accounts");
  await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
  const open = await page.evaluate(
    () => document.getElementById("companion-mode")?.closest("details")?.open === true,
  );
  if (!open) await page.locator("summary", { hasText: "iPhone 伴侣" }).click();
  await page.waitForFunction(
    () => document.getElementById("companion-mode")?.closest("details")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  const previousUri = (await page.textContent("#companion-uri"))?.trim() ?? "";
  await page.click("#btn-companion-pair");
  await page.waitForFunction(
    (prev) => (document.getElementById("companion-uri")?.textContent ?? "").trim() !== prev,
    previousUri,
    { timeout: 10_000 },
  );
  const uri = (await page.textContent("#companion-uri"))?.trim() ?? "";
  const code = (await page.textContent("#companion-code"))?.trim() ?? "";
  const token = new URL(uri).searchParams.get("token") ?? "";
  return { uri, code, token };
}

async function readStoredToken(pwa) {
  return pwa.evaluate(
    () =>
      new Promise((resolve) => {
        const open = indexedDB.open("mediadesk-pwa");
        open.onerror = () => resolve(false);
        open.onsuccess = () => {
          try {
            const get = open.result.transaction("auth", "readonly").objectStore("auth").get("session");
            get.onsuccess = () => resolve(Boolean(get.result?.token?.startsWith("md_")));
            get.onerror = () => resolve(false);
          } catch {
            resolve(false);
          }
        };
      }),
  );
}

async function assertMobileShell(pwa, problems) {
  const shell = await pwa.evaluate(() => {
    const meta = document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "";
    const shellEl = document.querySelector(".pwa-shell");
    const tabbar = document.querySelector(".pwa-tabbar");
    const root = getComputedStyle(document.documentElement);
    const css = [...document.styleSheets]
      .flatMap((sheet) => {
        try {
          return [...sheet.cssRules].map((rule) => rule.cssText);
        } catch {
          return [];
        }
      })
      .join("\n");
    return {
      width: window.innerWidth,
      height: window.innerHeight,
      meta,
      shellPaddingTop: shellEl ? getComputedStyle(shellEl).paddingTop : "",
      tabbarBottom: tabbar ? getComputedStyle(tabbar).bottom : "",
      safeTop: root.getPropertyValue("--pwa-safe-top").trim(),
      css,
    };
  });

  if (shell.width !== PHONE.width || shell.height !== PHONE.height) {
    problems.push(`PWA viewport is ${shell.width}x${shell.height}, expected ${PHONE.width}x${PHONE.height}`);
  }
  if (!shell.meta.includes("viewport-fit=cover")) problems.push("viewport meta lacks viewport-fit=cover");
  if (!shell.css.includes("env(safe-area-inset-top")) problems.push("styles do not resolve env(safe-area-inset-top)");
  if (!shell.css.includes("env(safe-area-inset-bottom")) problems.push("styles do not resolve env(safe-area-inset-bottom)");
  if (shell.safeTop.length === 0) problems.push("--pwa-safe-top custom property is missing");
  if (parseFloat(shell.shellPaddingTop) < 16) {
    problems.push(`shell safe-area padding collapsed: ${shell.shellPaddingTop}`);
  }
  if (shell.tabbarBottom === "" || shell.tabbarBottom === "auto") {
    problems.push("bottom tab bar does not anchor to the safe area");
  }
}

export async function runPwaFlow({ app, page, baseUrl, problems }) {
  const shellRes = await fetch(`${baseUrl}/`);
  const shellHtml = await shellRes.text();
  if (shellRes.status !== 200 || !shellHtml.includes('id="root"')) {
    problems.push(`PWA shell is not served unauthenticated: HTTP ${shellRes.status}`);
  }
  const apiRes = await fetch(`${baseUrl}/v1/briefings`);
  if (apiRes.status !== 401) problems.push(`PWA API is reachable without pairing: HTTP ${apiRes.status}`);

  const offer = await pairOfferFromDesktop(page);
  if (!/^\d{6}$/.test(offer.code) || offer.token.length < 32) {
    problems.push("desktop did not expose a usable QR offer for the PWA");
    return;
  }

  const pwa = await revealPhonePage(app, baseUrl);
  try {
    const pageErrors = [];
    pwa.on("pageerror", (error) => pageErrors.push(error.message));
    await pwa.waitForSelector("#pwa-pair-view", { timeout: 20_000 });

    await pwa.fill("#pwa-pair-token", offer.token);
    await pwa.fill("#pwa-pair-code", offer.code);
    await pwa.click("#pwa-pair-submit");
    await pwa.waitForSelector("#pwa-today-pane", { timeout: 20_000 });
    await assertMobileShell(pwa, problems);

    if (!(await readStoredToken(pwa))) {
      problems.push("the pairing token was not persisted in IndexedDB");
    }

    await waitForText(pwa, "#pwa-briefing-summary", E2E_BRIEFING_SUMMARY);
    const connection = (await pwa.textContent("#pwa-connection"))?.trim();
    if (connection !== "已连接") problems.push(`PWA shows "${connection}" after pairing, expected 已连接`);
    if ((await pwa.getAttribute("#pwa-offline-banner", "hidden")) === null) {
      problems.push("offline banner is visible while connected");
    }

    await pwa.click("#pwa-tab-studio");
    await pwa.waitForSelector("#pwa-studio-pane", { timeout: 10_000 });
    const legacyRow = pwa.locator("#pwa-draft-list .pwa-draft", { hasText: "迁移草稿 E2E" });
    await legacyRow.click();
    await pwa.waitForFunction(
      () => document.getElementById("pwa-draft-title")?.textContent === "迁移草稿 E2E",
      undefined,
      { timeout: 10_000 },
    );
    await waitForText(pwa, "#pwa-draft-markdown", LEGACY_TOKEN);

    const pageCount = await pwa.locator("#pwa-card-preview .pwa-card-page").count();
    if (pageCount === 0) problems.push("3:4 card preview rendered no pages");
    const firstPage = await pwa.locator("#pwa-card-preview .pwa-card-page").first().boundingBox();
    if (!firstPage) {
      problems.push("3:4 card preview has no measurable layout");
    } else if (Math.abs(firstPage.width / firstPage.height - 3 / 4) > 0.02) {
      problems.push(
        `card preview is ${firstPage.width.toFixed(1)}x${firstPage.height.toFixed(1)}, expected a 3:4 ratio`,
      );
    }

    await pwa.fill("#pwa-rewrite-input", "更口语化");
    await pwa.click("#pwa-rewrite-submit");
    await waitForText(pwa, "#pwa-rewrite-status", "已远程改写", 30_000);
    await waitForText(pwa, "#pwa-draft-markdown", "第一段已优化");
    await waitForText(pwa, "#pwa-card-preview", "第一段已优化");

    await pwa.click("#pwa-push-draft");
    await waitForText(pwa, "#pwa-push-status", "已推送", 20_000);
    await pwa.waitForFunction(
      () =>
        [...document.querySelectorAll("#pwa-draft-list .pwa-draft")].some(
          (row) => row.textContent?.includes("迁移草稿 E2E") && row.textContent?.includes("已推送"),
        ),
      undefined,
      { timeout: 10_000 },
    );

    await pwa.click("#pwa-tab-today");
    await pwa.waitForSelector("#pwa-today-pane", { timeout: 10_000 });
    await pwa.evaluate(() => {
      window.__pwaRealFetch = window.fetch;
      window.fetch = () => Promise.reject(new TypeError("simulated offline"));
    });
    await pwa.click("#pwa-refresh");
    await pwa.waitForFunction(
      () => document.getElementById("pwa-offline-banner")?.hidden === false,
      undefined,
      { timeout: 10_000 },
    );
    await waitForText(pwa, "#pwa-briefing-summary", E2E_BRIEFING_SUMMARY);
    if ((await pwa.textContent("#pwa-connection"))?.trim() !== "离线") {
      problems.push("PWA did not report the offline connection state");
    }

    await pwa.evaluate(() => {
      window.fetch = window.__pwaRealFetch;
      window.dispatchEvent(new Event("online"));
    });
    await pwa.waitForFunction(
      () => document.getElementById("pwa-offline-banner")?.hidden === true,
      undefined,
      { timeout: 10_000 },
    );

    await pwa.reload({ waitUntil: "domcontentloaded" });
    await pwa.waitForSelector("#pwa-today-pane", { timeout: 20_000 });
    await waitForText(pwa, "#pwa-briefing-summary", E2E_BRIEFING_SUMMARY);
    await waitForText(pwa, "#pwa-session-name", "iPhone 伴侣");

    if (pageErrors.length > 0) {
      problems.push(`PWA raised ${pageErrors.length} unhandled page error(s): ${pageErrors.join(" | ")}`);
    }
  } finally {
    await pwa.close().catch(() => undefined);
  }
}
