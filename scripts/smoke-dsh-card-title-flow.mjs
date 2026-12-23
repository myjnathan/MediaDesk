import assert from "node:assert/strict";

/** Real Electron: one manually confirmed card title change, even on a previously locked card, preserves all else. */
export async function runCardTitleFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, pageErrors, consoleErrors, workId }) {
  const before = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(before.data.xhs.revision, 7);
  const cardId = before.data.xhs.cards[0].id;
  const oldTitle = before.data.xhs.cards[0].title;
  const newTitle = "新的卡片标题";
  assert.notEqual(oldTitle, newTitle);
  await input.fill("请只改第一张卡的标题，保留已修改的卡片文案和其他内容。CARD_TITLE_R48");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R48-CARD_TITLE-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /修改作品「更克制的故事标题」卡片标题/);
  assert.match(await confirmationCard.innerText(), new RegExp(`卡片 ${cardId} 标题改为：「${newTitle}」`));
  assert.match(await confirmationCard.innerText(), /r7 → r8/);
  assert.match(await confirmationCard.innerText(), /仅经本次人工确认修改目标卡片标题/);
  const pending = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pending.data.snapshot.confirmation.kind, "work.edit");
  const actionId = pending.data.snapshot.confirmation.actionId;
  assert.equal(requests.length, 77);
  assert.match(requests[76].latestToolText, /"kind":"work\.edit","title":"修改作品.*卡片标题"/);
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.cards[0].title, oldTitle);

  await page.locator('button[aria-label="确认修改作品"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已修改作品.*内容.*版本 r8，批准已重置为未批准/);
  await confirmationCard.waitFor({ state: "detached" });
  const after = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(after.data.xhs.cards[0].title, newTitle);
  assert.equal(after.data.xhs.cards[0].caption, before.data.xhs.cards[0].caption);
  assert.deepEqual(after.data.xhs.cards.slice(1), before.data.xhs.cards.slice(1));
  assert.equal(after.data.xhs.revision, 8);
  assert.equal(after.data.xhs.approval, "unapproved");
  assert.equal(after.data.xhs.title, before.data.xhs.title);
  assert.equal(after.data.xhs.body, before.data.xhs.body);
  assert.deepEqual(after.data.xhs.tags, before.data.xhs.tags);
  assert.equal(requests.length, 77);
  const replay = await invoke(page, "dsh:chat", { op: "confirm", actionId });
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REQUEST_CONFLICT");
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.revision, 8);

  await input.fill("卡片标题改完后再次读取真实作品。CARD_TITLE_OBSERVE_R48");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R48-CARD_TITLE=新的卡片标题:unapproved:r8" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 79);
  assert.match(requests[78].latestToolText, /"title":"新的卡片标题"/);
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
