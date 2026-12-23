import assert from "node:assert/strict";

/** Real Electron: exact tag array is confirmed before r5, without changing title/body/cards or publishing. */
export async function runTagsFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, pageErrors, consoleErrors, workId }) {
  const before = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(before.data.xhs.revision, 4);
  assert.equal(before.data.xhs.approval, "unapproved");
  const oldTags = before.data.xhs.tags;
  const newTags = ["克制表达", "真实故事"];
  assert.notDeepEqual(oldTags, newTags);
  await input.fill("请把这些话题标签改得更贴合改稿后的内容。TAGS_R43");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R43-TAGS-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /修改作品「更克制的故事标题」话题标签/);
  assert.match(await confirmationCard.innerText(), /将话题标签改为：「克制表达、真实故事」/);
  assert.match(await confirmationCard.innerText(), /r4 → r5/);
  const pending = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pending.data.snapshot.confirmation.kind, "work.edit");
  const actionId = pending.data.snapshot.confirmation.actionId;
  assert.equal(requests.length, 61);
  assert.match(requests[60].latestToolText, /"kind":"work\.edit","title":"修改作品.*话题标签"/);
  assert.deepEqual((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.tags, oldTags);

  await page.locator('button[aria-label="确认修改作品"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已修改作品.*内容.*版本 r5，批准已重置为未批准/);
  await confirmationCard.waitFor({ state: "detached" });
  const after = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.deepEqual(after.data.xhs.tags, newTags);
  assert.equal(after.data.xhs.revision, 5);
  assert.equal(after.data.xhs.approval, "unapproved");
  assert.equal(after.data.xhs.title, before.data.xhs.title);
  assert.equal(after.data.xhs.body, before.data.xhs.body);
  assert.deepEqual(after.data.xhs.cards, before.data.xhs.cards);
  assert.equal(requests.length, 61);
  const replay = await invoke(page, "dsh:chat", { op: "confirm", actionId });
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REQUEST_CONFLICT");
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.revision, 5);

  await input.fill("标签改完后再次读取真实作品。TAGS_OBSERVE_R43");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R43-TAGS=克制表达+真实故事:unapproved:r5" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 63);
  assert.match(requests[62].latestToolText, /"tags":\["克制表达","真实故事"\]/);
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
