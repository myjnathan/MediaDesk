import assert from "node:assert/strict";

/** Real Electron: discovery provides exact revision; explicit confirmation approves once, without publishing. */
export async function runApproveFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, pageErrors, consoleErrors, workId }) {
  const before = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(before.data.xhs.approval, "unapproved");
  assert.equal(before.data.xhs.revision, 2);
  const original = { title: before.data.xhs.title, body: before.data.xhs.body, cards: before.data.xhs.cards.map((card) => [card.id, card.caption]) };
  await input.fill("请批准小红书版本当前修订供后续作者流程使用。APPROVE_R40");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R40-APPROVE-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /批准作品「隔离作品甲-R28」小红书图文 版本 r2/);
  assert.match(await confirmationCard.innerText(), /不修改标题\/正文\/卡片，不发布到任何平台/);
  const pending = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pending.data.snapshot.confirmation.kind, "work.approve");
  const actionId = pending.data.snapshot.confirmation.actionId;
  assert.equal(requests.length, 46);
  assert.match(requests[45].latestToolText, /"kind":"work\.approve"/);
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.approval, "unapproved", "proposal must not approve before confirmation");

  await page.locator('button[aria-label="确认批准作品版本"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已批准作品/);
  await confirmationCard.waitFor({ state: "detached" });
  const approved = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(approved.data.xhs.approval, "approved");
  assert.equal(approved.data.xhs.revision, 2, "approval does not create or alter content revision");
  assert.equal(approved.data.xhs.title, original.title);
  assert.equal(approved.data.xhs.body, original.body);
  assert.deepEqual(approved.data.xhs.cards.map((card) => [card.id, card.caption]), original.cards);
  assert.equal(requests.length, 46, "approval happens on host without extra interactive model calls");
  const replay = await invoke(page, "dsh:chat", { op: "confirm", actionId });
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REQUEST_CONFLICT");

  await input.fill("批准后再次读取真实版本状态。APPROVE_OBSERVE_R40");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R40-APPROVAL=approved:r2" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 48);
  assert.match(requests[47].latestToolText, /"revision":2/);
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
