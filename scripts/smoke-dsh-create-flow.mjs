import assert from "node:assert/strict";

/** Real Electron acceptance: agent proposal -> explicit create grant -> official background completion. */
export async function runAgentCreateFlow({ page, invoke, input, pane, receipt, confirmationCard, requests, backgroundDshRequests, delay, pageErrors, consoleErrors }) {
  assert.ok(!(await invoke(page, "schedule:local", { op: "delegate-list" })).data.some((row) => row.draftId === "隔离委托甲-R38"), "no delegate exists before the user asks the agent");
  await input.fill("请为甲创建一个新的小红书故事候选后台委托。CREATE_DELEGATE_R38");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R38-CREATE-PENDING" }).waitFor({ timeout: 20000 });
  await confirmationCard.waitFor();
  assert.match(await confirmationCard.innerText(), /创建后台委托「隔离委托甲-R38」/);
  assert.match(await confirmationCard.innerText(), /可能调用模型产生用量，不发布、不自动批准/);
  const pendingCreate = await invoke(page, "dsh:chat", { op: "status" });
  assert.equal(pendingCreate.data.snapshot.confirmation.kind, "delegate.create");
  const createActionId = pendingCreate.data.snapshot.confirmation.actionId;
  assert.ok(!(await invoke(page, "schedule:local", { op: "delegate-list" })).data.some((row) => row.draftId === "隔离委托甲-R38"), "a create proposal must not start work before confirmation");
  assert.equal(requests.length, 37);
  assert.match(requests[36].latestToolText, /"kind":"delegate\.create"/);

  await page.locator('button[aria-label="确认创建后台委托"]').click();
  await receipt.waitFor();
  assert.match(await receipt.innerText(), /已创建并启动后台委托/);
  await confirmationCard.waitFor({ state: "detached" });
  const createdDeadline = Date.now() + 30_000;
  let agentCreated;
  do {
    agentCreated = (await invoke(page, "schedule:local", { op: "delegate-list" })).data.find((row) => row.draftId === "隔离委托甲-R38");
    if (agentCreated?.status === "completed") break;
    await delay(100);
  } while (Date.now() < createdDeadline);
  assert.equal(agentCreated?.status, "completed", JSON.stringify(agentCreated));
  assert.match(agentCreated.candidateSummary ?? "", /DSH-AGENT-CREATED-R38/);
  assert.equal(backgroundDshRequests(), 5, "agent-created delegate actually ran its official background draft");
  assert.equal(requests.length, 37, "creation confirmation and background execution add no interactive model turn");
  const replayCreate = await invoke(page, "dsh:chat", { op: "confirm", actionId: createActionId });
  assert.equal(replayCreate.ok, false);
  assert.equal(replayCreate.error.code, "REQUEST_CONFLICT");
  assert.equal((await invoke(page, "schedule:local", { op: "delegate-list" })).data.filter((row) => row.draftId === "隔离委托甲-R38").length, 1, "replay cannot create a second delegate");

  await input.fill("创建和后台生成完成后读取真实结果。CREATE_OBSERVE_R38");
  await page.locator('button[aria-label="发送"]').click();
  await pane.locator(".reply p", { hasText: "ELECTRON-R38-CREATE-STATE=completed" }).waitFor({ timeout: 20000 });
  assert.equal(requests.length, 39);
  assert.match(requests[38].latestToolText, /DSH-AGENT-CREATED-R38/);
  assert.equal(pageErrors.length, 0, pageErrors.join("\n"));
  assert.equal(consoleErrors.length, 0, consoleErrors.join("\n"));
}
