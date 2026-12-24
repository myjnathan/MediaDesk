import test from "node:test";
import assert from "node:assert/strict";
import { createCandidateEnvelope, parseStructuredCandidate } from "../apps/desktop/src/main/structured-candidate.ts";

const cards = [
  { title: "留白起笔", caption: "先把想要表达的重点留在画面最安静的位置。" },
  { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
  { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
  { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
];
const payload = { title: "把故事写得轻一点", body: "少一点修饰，多一点真实。把重点留给读者看见。", tags: ["写作", "克制表达"], cards };
const raw = (value: unknown) => JSON.stringify(value);

test("合法结构化候选保留全部内容并生成稳定的规范摘要", () => {
  const first = parseStructuredCandidate(raw(payload));
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.deepEqual(first.payload, payload);
  assert.match(first.sourceDigest, /^[a-f0-9]{64}$/);
  const reordered = { cards: cards.map(card => ({ caption: card.caption, title: card.title })), tags: payload.tags, body: payload.body, title: payload.title };
  const second = parseStructuredCandidate(` \n${raw(reordered)}\n `);
  assert.equal(second.ok, true);
  if (second.ok) assert.equal(second.sourceDigest, first.sourceDigest);
});

test("叙述文字或代码栅栏包围的 JSON 不被猜测提取", () => {
  for (const wrapped of [`下面是候选：${raw(payload)}`, "```json\n" + raw(payload) + "\n```"]) {
    const result = parseStructuredCandidate(wrapped);
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some(issue => issue.code === "invalid_json" && issue.path === "$"));
  }
});

test("超过现有正文约束时明确拒绝，不截断也不返回可采纳 payload", () => {
  const tooLong = { ...payload, body: "长".repeat(181) };
  const result = parseStructuredCandidate(raw(tooLong));
  assert.equal(result.ok, false);
  assert.equal("payload" in result, false);
  if (!result.ok) assert.ok(result.issues.some(issue => issue.path === "body" && issue.code === "body_too_long"));
});

test("缺字段、错误类型、额外字段与错误schema版本全部可定位", () => {
  const missing = parseStructuredCandidate(raw({ schemaVersion: 1, title: payload.title, body: payload.body, tags: "写作", cards: [cards[0], null] }));
  assert.equal(missing.ok, false);
  if (!missing.ok) {
    assert.ok(missing.issues.some(issue => issue.path === "schemaVersion" && issue.code === "unexpected_schema"));
    assert.ok(missing.issues.some(issue => issue.path === "tags" && issue.code === "invalid_type"));
    assert.ok(missing.issues.some(issue => issue.path === "cards[1]" && issue.code === "invalid_type"));
    assert.ok(missing.issues.some(issue => issue.path === "cards" && issue.code === "invalid_card_count"));
  }
  const extra = parseStructuredCandidate(raw({ ...payload, publish: true }));
  assert.equal(extra.ok, false);
  if (!extra.ok) assert.ok(extra.issues.some(issue => issue.path === "publish" && issue.code === "unexpected_field"));
});

test("标签必须是已规范化的1至8个短语，不静默去掉#或空白", () => {
  for (const tags of [[], ["#写作"], ["写作 "], Array.from({ length: 9 }, (_, index) => `标签${index}`), ["长".repeat(25)]]) {
    const result = parseStructuredCandidate(raw({ ...payload, tags }));
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some(issue => issue.path.startsWith("tags")), JSON.stringify(tags));
  }
});

test("四卡各自检查标题与文案、中文、单行和总文案长度", () => {
  const badCards = [
    { title: "短", caption: "这一条卡片文案长度符合要求。" },
    { title: "这张卡片标题确实过于冗长了", caption: "这一条卡片文案长度符合要求。" },
    { title: "English", caption: "short" },
    { title: "收束呼应", caption: "第一行\n第二行也不应该通过单行校验。" },
  ];
  const result = parseStructuredCandidate(raw({ ...payload, cards: badCards }));
  assert.equal(result.ok, false);
  if (!result.ok) {
    for (const prefix of ["cards[0].title", "cards[1].title", "cards[2].title", "cards[2].caption", "cards[3].caption"]) {
      assert.ok(result.issues.some(issue => issue.path === prefix), prefix);
    }
  }
  const longCaptions = cards.map((card, index) => ({ ...card, caption: `${"图".repeat(50)}${index}` }));
  const tooMuch = parseStructuredCandidate(raw({ ...payload, cards: longCaptions }));
  assert.equal(tooMuch.ok, false);
  if (!tooMuch.ok) assert.ok(tooMuch.issues.some(issue => issue.code === "cards_text_too_long"));
});

test("标题与正文保留原文边界，拒绝控制字符和未规范化首尾空白", () => {
  for (const candidate of [{ ...payload, title: " 标题" }, { ...payload, title: "标\u0000题" }, { ...payload, body: " 正文" }, { ...payload, body: "正\u0000文" }]) {
    const result = parseStructuredCandidate(raw(candidate));
    assert.equal(result.ok, false);
  }
});

test("超过原始文本上限立即拒绝，不解析也不截断", () => {
  const padding = " ".repeat(40_000);
  const result = parseStructuredCandidate(raw(payload) + padding);
  assert.equal(result.ok, false);
  if (!result.ok) assert.deepEqual(result.issues.map(issue => [issue.path, issue.code]), [["$", "too_large"]]);
});

const envelopeInput = {
  raw: raw(payload), delegateId: "delegate-R38", accountId: "account-A",
  createdAt: "2026-12-23T12:30:00.000Z",
  provenance: { runtime: "official-dsh" as const, modelAlias: "fixture-chat", usage: { inputTokens: 21, outputTokens: 34, totalTokens: 55, cacheReadTokens: 13, cacheWriteTokens: 2 } },
};

test("就绪信封绑定来源与账号并派生稳定候选ID，不随创建时间或展示别名漂移", () => {
  const first = createCandidateEnvelope(envelopeInput);
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.envelope.schemaVersion, 1);
  assert.equal(first.envelope.status, "ready");
  assert.equal(first.envelope.delegateId, "delegate-R38");
  assert.equal(first.envelope.accountId, "account-A");
  assert.equal(first.envelope.provenance.modelAlias, "fixture-chat");
  assert.deepEqual(first.envelope.provenance.usage, { inputTokens: 21, outputTokens: 34, totalTokens: 55, cacheReadTokens: 13, cacheWriteTokens: 2 });
  assert.match(first.envelope.candidateId, /^[a-f0-9]{64}$/);
  const renamed = createCandidateEnvelope({ ...envelopeInput, createdAt: "2026-12-24T00:00:00.000Z", provenance: { ...envelopeInput.provenance, modelAlias: "alias-renamed" } });
  assert.equal(renamed.ok, true);
  if (renamed.ok) assert.equal(renamed.envelope.candidateId, first.envelope.candidateId);
  const otherDelegate = createCandidateEnvelope({ ...envelopeInput, delegateId: "delegate-R39" });
  assert.equal(otherDelegate.ok, true);
  if (otherDelegate.ok) assert.notEqual(otherDelegate.envelope.candidateId, first.envelope.candidateId);
});

test("就绪信封深冻结规范化内容，调用者不能偷偷改写正文或卡片", () => {
  const created = createCandidateEnvelope(envelopeInput);
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.ok(Object.isFrozen(created.envelope));
  assert.ok(Object.isFrozen(created.envelope.payload));
  assert.ok(Object.isFrozen(created.envelope.payload.tags));
  assert.ok(Object.isFrozen(created.envelope.payload.cards));
  assert.ok(Object.isFrozen(created.envelope.payload.cards[0]));
  assert.ok(Object.isFrozen(created.envelope.provenance));
  assert.ok(Object.isFrozen(created.envelope.provenance.usage));
  assert.throws(() => { (created.envelope.payload.cards[0] as { caption: string }).caption = "被改写"; }, TypeError);
});

test("非法原文不产生信封，非法来源或用量给出定位问题", () => {
  const invalidPayload = createCandidateEnvelope({ ...envelopeInput, raw: "not-json" });
  assert.equal(invalidPayload.ok, false);
  assert.equal("envelope" in invalidPayload, false);
  if (!invalidPayload.ok) assert.equal(invalidPayload.issues[0]?.code, "invalid_json");
  for (const candidate of [
    { ...envelopeInput, accountId: "../other" },
    { ...envelopeInput, delegateId: " delegate" },
    { ...envelopeInput, createdAt: "2026-12-23" },
    { ...envelopeInput, provenance: { ...envelopeInput.provenance, runtime: "custom-loop" } },
    { ...envelopeInput, provenance: { ...envelopeInput.provenance, modelAlias: "fixture\nchat" } },
    { ...envelopeInput, provenance: { ...envelopeInput.provenance, usage: { inputTokens: -1 } } },
    { ...envelopeInput, provenance: { ...envelopeInput.provenance, usage: { inputTokens: 1.5 } } },
    { ...envelopeInput, provenance: { ...envelopeInput.provenance, usage: { inputTokens: 21, cacheReadTokens: 20, cacheWriteTokens: 2 } } },
    { ...envelopeInput, provenance: { ...envelopeInput.provenance, usage: { cacheReadTokens: -1 } } },
    { ...envelopeInput, provenance: { ...envelopeInput.provenance, usage: { secretKey: "not-allowed" } } },
  ]) {
    const invalid = createCandidateEnvelope(candidate as typeof envelopeInput);
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.ok(invalid.issues.length > 0);
  }
});
