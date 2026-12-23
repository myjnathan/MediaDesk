import assert from "node:assert/strict";

/** Real Electron: title edit is bound to observed revision and preserves body/tags/cards, publishing nothing. */
export async function runTitleFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, pageErrors, consoleErrors, workId }) {
  const before = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(before.data.xhs.revision, 3);
  assert.equal(before.data.xhs.approval, "unapproved");
  const oldTitle = before.data.xhs.title;
  const newTitle = "更克制的故事标题";
  assert.notEqual(oldTitle, newTitle);
  await input.fill("请把标题改得更克制，不要动正文和卡片。TITLE_R42");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R42-TITLE-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /修改作品「隔离作品甲-R28」标题/);
  assert.match(await confirmationCard.innerText(), new RegExp(`将标题改为：「${newTitle}」`));
  assert.match(await confirmationCard.innerText(), /r3 → r4/);
  const pending = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pending.data.snapshot.confirmation.kind, "work.edit");
  const actionId = pending.data.snapshot.confirmation.actionId;
  assert.equal(requests.length, 56);
  assert.match(requests[55].latestToolText, /"kind":"work\.edit","title":"修改作品.*标题"/);
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.title, oldTitle);

  await page.locator('button[aria-label="确认修改作品"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已修改作品.*内容.*版本 r4，批准已重置为未批准/);
  await confirmationCard.waitFor({ state: "detached" });
  const after = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(after.data.xhs.title, newTitle);
  assert.equal(after.data.xhs.revision, 4);
  assert.equal(after.data.xhs.approval, "unapproved");
  assert.equal(after.data.xhs.body, before.data.xhs.body);
  assert.deepEqual(after.data.xhs.tags, before.data.xhs.tags);
  assert.deepEqual(after.data.xhs.cards, before.data.xhs.cards);
  assert.equal(requests.length, 56);
  const replay = await invoke(page, "dsh:chat", { op: "confirm", actionId });
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REQUEST_CONFLICT");
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.revision, 4);

  await input.fill("标题改完后读取真实作品状态。TITLE_OBSERVE_R42");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R42-TITLE=更克制的故事标题:unapproved:r4" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 58);
  assert.match(requests[57].latestToolText, /"title":"更克制的故事标题"/);
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
