import assert from "node:assert/strict";

/** Real Electron: user stop aborts an in-flight official run, then a fresh runtime serves the next turn. */
export async function runCancelTurnFlow({ page, pane, input, invoke, requests, heldSocketClosed, delay, pageErrors, consoleErrors, workA }) {
  await input.fill("请生成一条需要等待的回复。HOLD_R39");
  await page.locator('button[aria-label="发送"]').click();
  const stopButton = page.locator('button[aria-label="停止当前回复"]');
  await stopButton.waitFor({ timeout: 20000 });
  const holdDeadline = Date.now() + 10_000;
  while (requests.length < 40 && Date.now() < holdDeadline) await delay(50);
  assert.equal(requests.length, 40, "the held model request must be in flight before clicking stop");
  const running = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(running.data.snapshot.phase, "running");
  assert.equal(requests.length, 40);
  await stopButton.click();
  await pane.locator(".dsh-receipt", { hasText: "已停止当前回复" }).waitFor({ timeout: 20000 });
  await page.locator('button[aria-label="发送"]').waitFor({ timeout: 20000 });
  const afterStop = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(afterStop.data.snapshot.phase, "ready");
  assert.equal(afterStop.data.snapshot.error, null);
  const lastMessage = afterStop.data.snapshot.messages.at(-1);
  assert.equal(lastMessage.role, "user");
  assert.match(lastMessage.text, /HOLD_R39/);
  const closeDeadline = Date.now() + 10_000;
  while (heldSocketClosed() < 1 && Date.now() < closeDeadline) await delay(50);
  assert.ok(heldSocketClosed() >= 1, "host stop must close the in-flight model connection");
  assert.equal(requests.length, 40, "stopping does not fabricate an assistant reply or model request");

  await input.fill("停止后继续正常聊天。AFTER_CANCEL_R39");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R39-AFTER-CANCEL" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 42);
  assert.match(requests[41].latestToolText, new RegExp(workA));
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
