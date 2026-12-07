async function waitForText(page, selector, needle, timeoutMs = 20_000) {
  try {
    await page.waitForFunction(
      ({ selector: target, needle: text }) =>
        (document.querySelector(target)?.textContent || "").includes(text),
      { selector, needle },
      { timeout: timeoutMs },
    );
  } catch {
    const actual = await page.textContent(selector).catch(() => "<missing>");
    throw new Error(`waitForText(${selector}, "${needle}") timed out; actual: "${actual}"`);
  }
}

async function saveLlmKey(page, key) {
  await page.click("#tab-accounts");
  await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    () => document.getElementById("llm-form")?.closest("details")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#llm-api-key", key);
  await page.click("#llm-form button[type=submit]");
  await page.waitForFunction(
    () => document.getElementById("llm-api-key")?.value === "",
    undefined,
    { timeout: 10_000 },
  );
  await waitForText(page, "#llm-status", "已配置");
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
}

async function sendChat(page, text) {
  await page.fill("#chat-input", text);
  await page.click("#btn-chat-send");
}

export async function runChatFlow({ page, stub, goodKey, badKey, problems }) {
  // Select the shared workshop fixture explicitly so the paragraph diff is computed
  // against a known base regardless of which draft earlier flows left selected.
  await page.click("#tab-workshop");
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.locator("#draft-list .draft-select", { hasText: "E2E 卡片草稿" }).first().click();
  await page.waitForFunction(
    () =>
      (document.getElementById("draft-editor")?.value ?? "").includes("第一段正文。") &&
      (document.getElementById("draft-editor")?.value ?? "").includes("第二页正文。"),
    undefined,
    { timeout: 10_000 },
  );

  // 1. A bad key must surface the provider's structured 401 diagnostics in the chat log
  //    without touching the draft.
  await page.click("#tab-accounts");
  await page.waitForSelector("#panel-accounts:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    () => document.getElementById("llm-form")?.closest("details")?.open === true,
    undefined,
    { timeout: 10_000 },
  );
  await page.fill("#llm-base-url", stub.baseUrl);
  await saveLlmKey(page, badKey);

  await sendChat(page, "把两段正文各自优化一下");
  await page.waitForSelector('#chat-log .chat-message[data-tone="error"]', { timeout: 20_000 });
  const alertText = await page.textContent('#chat-log .chat-message[data-tone="error"]');
  if (!alertText?.includes("Incorrect API key provided")) {
    problems.push(`bad-key alert lacks provider diagnostics: ${alertText}`);
  }
  if (!alertText?.includes("DeepSeek")) {
    problems.push(`bad-key alert lacks the provider name: ${alertText}`);
  }
  if ((await page.inputValue("#draft-editor")).includes("第一段已优化。")) {
    problems.push("a failed rewrite mutated the draft");
  }

  // 2. A good key returns a real reply and two paragraph hunks; accept the first and
  //    reject the second, then apply.
  await saveLlmKey(page, goodKey);
  await sendChat(page, "按刚才的要求再试一次");
  await page.waitForSelector("#chat-diff .chat-diff-hunk", { timeout: 20_000 });
  await waitForText(page, "#chat-log", "已生成 2 处段落修改建议");
  const hunkCount = await page.locator("#chat-diff .chat-diff-hunk").count();
  if (hunkCount !== 2) problems.push(`expected 2 diff hunks, found ${hunkCount}`);

  const firstHunk = page.locator('#chat-diff [data-hunk-id="hunk-1"]');
  const secondHunk = page.locator('#chat-diff [data-hunk-id="hunk-2"]');
  await firstHunk.locator("button", { hasText: "接受" }).click();
  await secondHunk.locator("button", { hasText: "拒绝" }).click();
  await page.click("#btn-apply-diff");
  await waitForText(page, "#editor-status", "已应用");
  await page.waitForFunction(() => document.getElementById("chat-diff") === null, undefined, {
    timeout: 10_000,
  });

  const applied = await page.inputValue("#draft-editor");
  if (!applied.includes("第一段已优化。")) problems.push("the accepted hunk was not applied");
  if (applied.includes("第二页已优化。")) problems.push("the rejected hunk was applied");
  if (!applied.includes("第二页正文。")) problems.push("rejected prose was not preserved");
  if (!applied.includes("---")) problems.push("unrelated separator prose was lost");

  // 3. A second good turn must forward the earlier dialogue as chat history.
  await sendChat(page, "再来一次");
  await page.waitForSelector("#chat-diff", { timeout: 20_000 });
  const rewrite = [...stub.requests]
    .reverse()
    .find((request) => {
      const messages = request.body?.messages;
      return (
        Array.isArray(messages) &&
        messages.some((message) => message.content === "再来一次")
      );
    });
  if (!rewrite) {
    problems.push("the multi-turn rewrite never reached the LLM endpoint");
  } else {
    const contents = rewrite.body.messages.map((message) =>
      typeof message.content === "string" ? message.content : "",
    );
    if (!contents.includes("把两段正文各自优化一下")) {
      problems.push("multi-turn history lost the first user instruction");
    }
    if (!contents.some((content) => content.includes("已应用 1 处段落修改。"))) {
      problems.push("multi-turn history lost the earlier assistant turn");
    }
  }

  await page.click("#btn-discard-diff");
  await page.waitForFunction(() => document.getElementById("chat-diff") === null, undefined, {
    timeout: 10_000,
  });
}
