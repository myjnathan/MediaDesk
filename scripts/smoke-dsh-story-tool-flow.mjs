import assert from "node:assert/strict";

/** Real Electron + loopback model: natural language selects the official story_generate tool and yields one reviewable candidate only. */
export async function runStoryGenerateFlow({ page, invoke, input, pane, requests }) {
  const openReview = page.getByRole("dialog", { name: "后台候选审阅" });
  if (await openReview.isVisible()) {
    await page.getByRole("button", { name: "关闭候选审阅" }).click();
    await openReview.waitFor({ state: "hidden" });
  }
  const beforeWorks = (await invoke(page, "studio:works", { op: "bilingual-list" })).data;
  const before = (await invoke(page, "dsh:adopt-candidate", { op: "list" })).data;
  assert.equal(before.status, "listed");
  await input.fill("请为雨夜摄影的三步练习创作完整的小红书图文和英文 X。STORY_GENERATE_R132");
  await page.locator('button[aria-label="发送"]').click();
  const reply = pane.locator(".reply p", { hasText: "ELECTRON-R132-STORY=" }).last();
  await reply.waitFor({ timeout: 30000 }).catch(async (error) => {
    const diag = {
      pane: (await pane.innerText()).slice(-1600),
      recent: requests.slice(-6).map((row) => ({ roles: row.roles.slice(-4), tool: row.latestToolText.slice(-420) })),
      latest: requests.at(-1)?.latestToolText.slice(-2000),
    };
    throw new Error(`story_generate did not produce a final reply: ${error.message}; DIAG=${JSON.stringify(diag)}`);
  });
  const text = await reply.innerText();
  const match = text.match(/ELECTRON-R132-STORY=([^:]+):([a-f0-9]{64}):true:candidate_saved/);
  assert.ok(match, `official story_generate tool must return a saved candidate reference; reply=${text}`);
  const candidateId = match[2];
  const after = (await invoke(page, "dsh:adopt-candidate", { op: "list" })).data;
  assert.equal(after.candidates.length, before.candidates.length + 1);
  const candidate = after.candidates.find((row) => row.candidateId === candidateId);
  assert.ok(candidate, "story_generate must persist its candidate in the current creator account");
  assert.equal(candidate.payload.title, "后台候选");
  assert.equal(candidate.payload.body, "STORY_GENERATE_R132");
  assert.deepEqual(candidate.payload.tags, ["后台", "样本"]);
  assert.equal(candidate.payload.cards.length, 4);
  assert.equal(candidate.provenance.runtime, "official-dsh");
  assert.equal(candidate.provenance.modelAlias, "fixture-chat");
  assert.deepEqual(candidate.provenance.usage, { inputTokens: 3, outputTokens: 4, totalTokens: 7 });
  assert.ok(requests.some((row) => row.latestToolText.includes(candidateId) && row.latestToolText.includes("candidate_saved")));
  assert.match(await pane.locator('[data-tool="story_generate"]').last().innerText(), /已保存待审阅候选「后台候选」.*审阅候选/s, "saved candidate receipt is visible even if the model's final prose is empty");
  const afterWorks = (await invoke(page, "studio:works", { op: "bilingual-list" })).data;
  assert.deepEqual(afterWorks, beforeWorks, "story_generate only proposes a candidate; no work is saved, approved or published");
  await page.getByRole("button", { name: "审阅候选" }).click();
  const dialog = page.getByRole("dialog", { name: "后台候选审阅" });
  await dialog.waitFor();
  await dialog.locator("select[aria-label='选择后台候选']").selectOption(candidateId);
  await dialog.getByText("STORY_GENERATE_R132", { exact: true }).waitFor({ timeout: 10000 });
  const reviewed = await dialog.innerText();
  assert.match(reviewed, /来源：official-dsh · 模型 fixture-chat · token 用量：输入 3（缓存命中 未报告／缓存写入 未报告）／输出 4／总量 7/);
  assert.ok(reviewed.includes("这是第一张卡片的审阅文案。"));
  await page.getByRole("button", { name: "关闭候选审阅" }).click();
}
