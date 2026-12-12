// Viral-topic-distill smoke: offline demo -> platform evidence tabs -> 10 topics
// -> one topic to the Idea Inbox -> one topic to a prefilled Workshop draft.
// Strictly local: no Monid key, no network collection, no push/publish IPC.
const PUSH_CHANNELS = ["studio:push-drafts", "studio:push-drafts-batch", "schedule:queue-next-slot"];

async function waitForText(page, selector, needle, timeoutMs = 10_000) {
  await page.waitForFunction(
    ({ selector: target, needle: text }) =>
      (document.querySelector(target)?.textContent || "").includes(text),
    { selector, needle },
    { timeout: timeoutMs },
  );
}

async function firstTopic(page) {
  return page.$eval("#viral-topic-list .viral-topic-card", (card) => ({
    title: card.getAttribute("data-topic-title") ?? "",
    why: card.getAttribute("data-topic-why") ?? "",
  }));
}

export async function runViralTopicsFlow({ page, app, problems }) {
  const since = await app.evaluate(() => (globalThis.__mediadeskIpcCalls ?? []).length);

  await page.click("#tab-today");
  await page.waitForSelector("#panel-today:not([hidden])", { timeout: 10_000 });
  await page.waitForSelector("#viral-topics", { timeout: 10_000 });
  await page.click("#btn-viral-demo");
  await page.waitForSelector('#viral-results[data-source="demo"]', { timeout: 10_000 });
  await waitForText(page, "#viral-status", "已载入离线演示数据");

  const summary = await page.$eval("#viral-summary", (node) => ({
    items: node.getAttribute("data-items"),
    topics: node.getAttribute("data-topics"),
    cost: node.getAttribute("data-cost"),
  }));
  if (summary.items !== "50") problems.push(`viral demo items ${summary.items}, expected 50`);
  if (summary.topics !== "10") problems.push(`viral demo topics ${summary.topics}, expected 10`);
  if (Number(summary.cost) <= 0) problems.push(`viral demo cost ${summary.cost}, expected > 0`);

  const split = await page.$eval("#viral-channel-split", (node) => ({
    short: node.getAttribute("data-short-count"),
    long: node.getAttribute("data-long-count"),
    text: node.textContent || "",
  }));
  if (split.short !== "4" || split.long !== "29") {
    problems.push(`viral channel split ${split.short}/${split.long}, expected 4/29`);
  }
  if (!split.text.includes("短视频 4 条") || !split.text.includes("长视频 29 条")) {
    problems.push("viral channel split labels are missing the short/long counts");
  }

  const tabs = await page.$$eval(".viral-platform-tab", (nodes) => nodes.length);
  if (tabs !== 8) problems.push(`viral platform tabs ${tabs}, expected 8`);
  const channelCount = await page.$eval(
    '.viral-platform-tab[data-platform="ch"] .viral-platform-count',
    (node) => (node.textContent || "").trim(),
  );
  if (channelCount !== "33") problems.push(`viral channel tab count ${channelCount}, expected 33`);

  await page.click('.viral-platform-tab[data-platform="rd"]');
  await page.waitForSelector('#viral-platform-cards[data-platform="rd"] .viral-platform-card', {
    timeout: 10_000,
  });
  const redditCards = await page.$$eval('#viral-platform-cards[data-platform="rd"] .viral-platform-card', (nodes) => nodes.length);
  if (redditCards !== 3) problems.push(`viral reddit cards ${redditCards}, expected 3`);

  const topicCount = await page.$$eval("#viral-topic-list .viral-topic-card", (nodes) => nodes.length);
  if (topicCount !== 10) problems.push(`viral topic cards ${topicCount}, expected 10`);
  const topic = await firstTopic(page);
  if (!topic.title) problems.push("viral topic card has no data-topic-title");
  if (!topic.why) problems.push("viral topic card has no data-topic-why");

  await page.click('#viral-topic-list .viral-topic-card:first-child [data-action="to-idea"]');
  await waitForText(page, "#viral-status", "已收入灵感");
  const idea = await page.evaluate(async (title) => {
    const result = await window.creatorhub.invoke("ideas:list", { search: title });
    return result?.ok ? (result.data.ideas ?? []).find((entry) => entry.title === title) ?? null : null;
  }, topic.title);
  if (!idea) problems.push(`viral topic "${topic.title}" missing from the Idea Inbox`);

  await page.click('#viral-topic-list .viral-topic-card:first-child [data-action="to-draft"]');
  await page.waitForSelector("#panel-workshop:not([hidden])", { timeout: 10_000 });
  await page.waitForFunction(
    (title) => (document.getElementById("draft-title")?.value ?? "") === title,
    topic.title,
    { timeout: 10_000 },
  );
  await page.waitForFunction(
    (why) => (document.getElementById("draft-editor")?.value ?? "").includes(why),
    topic.why,
    { timeout: 10_000 },
  );
  const editor = await page.$eval("#draft-editor", (node) => node.value || "");
  if (!editor.includes("## 选题证据")) problems.push("viral draft is missing the evidence section");

  const calls = await app.evaluate(
    (_electron, offset) => (globalThis.__mediadeskIpcCalls ?? []).slice(offset),
    since,
  );
  for (const channel of ["viral:load-demo", "ideas:create", "drafts:create"]) {
    if (!calls.includes(channel)) problems.push(`viral flow never invoked ${channel}`);
  }
  for (const channel of ["viral:collect", "viral:set-key", "viral:synthesize", ...PUSH_CHANNELS]) {
    if (calls.includes(channel)) problems.push(`viral flow unexpectedly invoked ${channel}`);
  }
}
