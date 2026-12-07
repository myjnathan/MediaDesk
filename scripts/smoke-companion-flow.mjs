function must(result, label) {
  if (!result?.ok) {
    throw new Error(`${label}: ${JSON.stringify(result?.error ?? result)}`);
  }
  return result.data;
}

async function exchange(baseUrl, token, code) {
  return fetch(`${baseUrl}/v1/pairing/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, code, deviceName: "E2E iPhone" }),
  });
}

export async function runCompanionFlow({ page, problems }) {
  await page.locator("summary", { hasText: "iPhone 伴侣" }).click();
  await page.waitForFunction(
    () => document.getElementById("companion-mode")?.closest("details")?.open === true,
  );

  await page.selectOption("#companion-mode", "localhost");
  await page.fill("#companion-port", "0");
  await page.click("#btn-companion-apply");
  await page.waitForFunction(
    () => document.getElementById("companion-runtime")?.dataset.running === "true",
    undefined,
    { timeout: 15_000 },
  );

  const baseUrl = (await page.textContent("#companion-base-url"))?.trim() ?? "";
  if (!baseUrl.startsWith("http://127.0.0.1:")) {
    problems.push(`companion baseUrl is not loopback: "${baseUrl}"`);
    return { baseUrl };
  }
  if (baseUrl.includes("0.0.0.0")) problems.push("companion bound a wildcard address");

  await page.click("#btn-companion-pair");
  await page.waitForSelector("#companion-offer", { timeout: 10_000 });
  const code = (await page.textContent("#companion-code"))?.trim() ?? "";
  const uri = (await page.textContent("#companion-uri"))?.trim() ?? "";
  if (!/^\d{6}$/.test(code)) problems.push(`companion code is not six digits: "${code}"`);
  if ((await page.locator("#companion-qr path").count()) === 0) {
    problems.push("companion QR has no dark modules");
  }
  const parsed = new URL(uri);
  const token = parsed.searchParams.get("token") ?? "";
  const uriBase = parsed.searchParams.get("base") ?? "";
  if (uriBase !== baseUrl) problems.push(`QR base mismatch: "${uriBase}" vs "${baseUrl}"`);
  if (token.length < 32) problems.push("QR pairing token looks too short");

  const first = await exchange(baseUrl, token, code);
  if (first.status !== 201) {
    problems.push(`pairing exchange failed: HTTP ${first.status}`);
    return { baseUrl };
  }
  const issued = await first.json();

  const authed = await fetch(`${baseUrl}/v1/briefings`, {
    headers: { Authorization: `Bearer ${issued.token}` },
  });
  if (authed.status !== 200) problems.push(`paired device got HTTP ${authed.status} on /v1/briefings`);

  // E2E check 1: the one-time token cannot be replayed after exchange.
  const replay = await exchange(baseUrl, token, code);
  if (replay.status !== 401) problems.push(`replayed pairing token returned HTTP ${replay.status}, expected 401`);

  await page.click("#btn-companion-refresh");
  const deviceSelector = `#companion-devices .companion-device[data-device-id="${issued.device.id}"]`;
  await page.waitForSelector(deviceSelector, { timeout: 10_000 });
  await page.locator(`${deviceSelector} button`).click();
  await page.waitForFunction(
    (selector) =>
      document.querySelector(selector)?.querySelector(".key-state")?.textContent === "已撤销",
    deviceSelector,
    { timeout: 10_000 },
  );

  // E2E check 2: the revoked device is rejected on its very next API call.
  const revoked = await fetch(`${baseUrl}/v1/briefings`, {
    headers: { Authorization: `Bearer ${issued.token}` },
  });
  if (revoked.status !== 401) {
    problems.push(`revoked device got HTTP ${revoked.status}, expected 401`);
  }

  const configured = must(
    await page.evaluate(async () => {
      const status = await window.creatorhub.invoke("companion:status", undefined);
      return status;
    }),
    "companion:status",
  );
  if (configured.devices.length !== 1) {
    problems.push(`companion status lists ${configured.devices.length} devices, expected 1`);
  }
  if (configured.devices[0]?.revoked !== true) problems.push("companion status did not mark device revoked");

  return { baseUrl };
}

export async function stopCompanion(page) {
  await page.selectOption("#companion-mode", "disabled");
  await page.click("#btn-companion-apply");
  await page.waitForFunction(
    () => document.getElementById("companion-runtime")?.dataset.running === "false",
    undefined,
    { timeout: 10_000 },
  );
}
