import assert from "node:assert/strict";

/** Real Electron: discover a completed delegate, import its exact candidate only after confirmation. */
export async function runImportFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, pageErrors, consoleErrors, workId }) {
  const before = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(before.data.xhs.revision, 5);
  assert.equal(before.data.xhs.approval, "unapproved");
  const candidate = "DSH-AGENT-CREATED-R38";
  assert.notEqual(before.data.xhs.body, candidate);
  await input.fill("请找到甲账号已完成的后台候选，把候选原文写入当前作品正文供我审阅。IMPORT_R44");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R44-IMPORT-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /写入后台候选到作品「更克制的故事标题」正文/);
  assert.match(await confirmationCard.innerText(), /将后台委托「隔离委托甲-R38」已完成候选全文写入正文：「DSH-AGENT-CREATED-R38」；不截断/);
  assert.match(await confirmationCard.innerText(), /r5 → r6/);
  const pending = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pending.data.snapshot.confirmation.kind, "work.edit");
  const actionId = pending.data.snapshot.confirmation.actionId;
  assert.equal(requests.length, 67);
  assert.match(requests[66].latestToolText, /"kind":"work\.edit"/);
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.body, before.data.xhs.body, "candidate import must not write before confirmation");

  await page.locator('button[aria-label="确认修改作品"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已修改作品.*内容.*版本 r6，批准已重置为未批准/);
  await confirmationCard.waitFor({ state: "detached" });
  const after = await invoke(page, "studio:works", { op: "bilingual-load", id: workId });
  assert.equal(after.data.xhs.body, candidate);
  assert.equal(after.data.xhs.revision, 6);
  assert.equal(after.data.xhs.approval, "unapproved");
  assert.equal(after.data.xhs.title, before.data.xhs.title);
  assert.deepEqual(after.data.xhs.tags, before.data.xhs.tags);
  assert.deepEqual(after.data.xhs.cards, before.data.xhs.cards);
  assert.equal(requests.length, 67);
  const replay = await invoke(page, "dsh:chat", { op: "confirm", actionId });
  assert.equal(replay.ok, false);
  assert.equal(replay.error.code, "REQUEST_CONFLICT");
  assert.equal((await invoke(page, "studio:works", { op: "bilingual-load", id: workId })).data.xhs.revision, 6);

  await input.fill("候选原文写入后再次读取真实作品。IMPORT_OBSERVE_R44");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R44-IMPORT=DSH-AGENT-CREATED-R38:unapproved:r6" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 69);
  assert.match(requests[68].latestToolText, /"body":"DSH-AGENT-CREATED-R38"/);
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
