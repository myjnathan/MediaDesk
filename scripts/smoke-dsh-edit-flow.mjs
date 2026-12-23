import assert from "node:assert/strict";

/** Real Electron: exact proposed body is shown before approval; confirming creates r3 and resets approval. */
export async function runEditFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, pageErrors, consoleErrors, workId }) {
  const before = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(before.data.xhs.approval, "approved");
  assert.equal(before.data.xhs.revision, 2);
  const oldBody = before.data.xhs.body;
  const newBody = "修改后的故事正文：少一点噪音，多一点真实的呼吸。";
  assert.notEqual(oldBody, newBody);
  await input.fill("请把正文改得更简洁，保持其他内容不变。EDIT_R41");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R41-EDIT-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /修改作品「隔离作品甲-R28」正文/);
  assert.match(await confirmationCard.innerText(), new RegExp(newBody));
  assert.match(await confirmationCard.innerText(), /r2 → r3/);
  assert.match(await confirmationCard.innerText(), /批准重置为未批准，不发布/);
  const pending = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pending.data.snapshot.confirmation.kind, "work.edit");
  const actionId = pending.data.snapshot.confirmation.actionId;
  assert.equal(requests.length, 51);
  assert.match(requests[50].latestToolText, /"kind":"work\.edit"/);

  await page.locator('button[aria-label="确认修改作品"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已修改作品.*内容.*版本 r3，批准已重置为未批准/);
  await confirmationCard.waitFor({ state: "detached" });
  const after = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(after.data.xhs.body, newBody);
  assert.equal(after.data.xhs.revision, 3);
  assert.equal(after.data.xhs.approval, "unapproved");
  assert.equal(after.data.xhs.title, before.data.xhs.title);
  assert.deepEqual(after.data.xhs.tags, before.data.xhs.tags);
  assert.deepEqual(after.data.xhs.cards, before.data.xhs.cards);
  assert.equal(requests.length, 51, "editing happens on host without extra interactive model turns");
  const replay = await invoke(page, "dsh:chat", { op: "confirm", actionId });
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REQUEST_CONFLICT");
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.revision, 3);

  await input.fill("改稿完成后再次读取真实正文和修订。EDIT_OBSERVE_R41");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R41-EDIT=unapproved:r3" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 53);
  assert.match(requests[52].latestToolText, new RegExp(newBody));
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
