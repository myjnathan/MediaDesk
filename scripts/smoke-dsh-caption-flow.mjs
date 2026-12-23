import assert from "node:assert/strict";

/** Real Electron: observed card id/caption, one confirmed caption edit, unrelated fields remain unchanged. */
export async function runCaptionFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, pageErrors, consoleErrors, workId }) {
  const before = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(before.data.xhs.revision, 6);
  assert.equal(before.data.xhs.approval, "unapproved");
  const cardId = before.data.xhs.cards[0].id;
  const oldCaption = before.data.xhs.cards[0].caption;
  const newCaption = "新的卡片正文文案";
  assert.notEqual(oldCaption, newCaption);
  await input.fill("请只修改第一张卡的文案，其他卡片与正文不要动。CAPTION_R45");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R45-CAPTION-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /修改作品「更克制的故事标题」卡片文案/);
  assert.match(await confirmationCard.innerText(), new RegExp(`卡片 ${cardId} 文案改为：「${newCaption}」`));
  assert.match(await confirmationCard.innerText(), /r6 → r7/);
  assert.match(await confirmationCard.innerText(), /其他卡片及标题\/正文\/标签不变/);
  const pending = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pending.data.snapshot.confirmation.kind, "work.edit");
  const actionId = pending.data.snapshot.confirmation.actionId;
  assert.equal(requests.length, 72);
  assert.match(requests[71].latestToolText, /"kind":"work\.edit","title":"修改作品.*卡片文案"/);
  const unchanged = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(unchanged.data.xhs.cards[0].caption, oldCaption, "proposal must not change caption before confirmation");

  await page.locator('button[aria-label="确认修改作品"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已修改作品.*内容.*版本 r7，批准已重置为未批准/);
  await confirmationCard.waitFor({ state: "detached" });
  const after = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(after.data.xhs.cards[0].caption, newCaption);
  assert.deepEqual(after.data.xhs.cards.slice(1), before.data.xhs.cards.slice(1));
  assert.equal(after.data.xhs.revision, 7);
  assert.equal(after.data.xhs.approval, "unapproved");
  assert.equal(after.data.xhs.title, before.data.xhs.title);
  assert.equal(after.data.xhs.body, before.data.xhs.body);
  assert.deepEqual(after.data.xhs.tags, before.data.xhs.tags);
  assert.equal(requests.length, 72);
  const replay = await invoke(page, "dsh:chat", { op: "confirm", actionId });
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REQUEST_CONFLICT");
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.revision, 7);

  await input.fill("卡片改稿完成后再次读取真实文案与状态。CAPTION_OBSERVE_R45");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R45-CAPTION=新的卡片正文文案:unapproved:r7" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 74);
  assert.match(requests[73].latestToolText, /"caption":"新的卡片正文文案"/);
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
