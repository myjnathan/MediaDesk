import test from "node:test";
import assert from "node:assert/strict";
import { createCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";
import { createDraftDocumentFromCandidate } from "../apps/desktop/src/main/structured-candidate-draft.ts";

const payload = {
  title: "把故事写得轻一点", body: "少一点修饰，多一点真实。把重点留给读者看见。", tags: ["写作", "克制表达"],
  cards: [
    { title: "留白起笔", caption: "先把想说的重点留在画面最安静的位置。" },
    { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};
const made = createCandidateEnvelope({ raw: JSON.stringify(payload), delegateId: "delegate-R38", accountId: "account-A", createdAt: "2026-12-23T18:00:00.000Z", provenance: { runtime: "official-dsh", modelAlias: "fixture-chat", usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15, cacheReadTokens: 6, cacheWriteTokens: 1 } } });
if (!made.ok) throw new Error("fixture invalid");

test("候选新建为真实未批准 r1 草稿，精确保留四字段并明确标注占位版式与来源", () => {
  const doc = createDraftDocumentFromCandidate(made.envelope, new Date("2026-12-23T18:01:00.000Z"));
  assert.equal(doc.xhs.title, payload.title);
  assert.equal(doc.xhs.body, payload.body);
  assert.deepEqual(doc.xhs.tags, payload.tags);
  assert.deepEqual(doc.xhs.cards.map(card => ({ id: card.id, title: card.title, caption: card.caption })), payload.cards.map((card, index) => ({ id: `c${index + 1}`, ...card })));
  assert.equal(doc.xhs.revision, 1);
  assert.equal(doc.xhs.approval, "unapproved");
  assert.equal(doc.x.revision, 1);
  assert.equal(doc.x.approval, "unapproved");
  assert.equal(doc.xhs.history.length, 0);
  assert.match(doc.notice, new RegExp(made.envelope.candidateId));
  assert.match(doc.notice, /fixture-chat/);
  assert.match(doc.notice, /草稿版式/);
  assert.match(doc.notice, /精确用量 输入 10（缓存命中 6／缓存写入 1）／输出 5／总量 15/);
  assert.match(doc.notice, /账号 account-A/);
  assert.doesNotMatch(doc.x.text, /[\u3400-\u9fff]/, "X placeholder is English only");
  const signatures = doc.xhs.cards.map(card => JSON.stringify(card.layers));
  assert.equal(new Set(signatures).size, 4, "template cards are visually distinct");
  assert.ok(doc.xhs.cards.every(card => card.layers.length >= 6 && card.locked !== true));
  assert.notEqual(doc.id, "delegate-R38");
});

test("同一候选同一时间派生同版式但文档来源说明不含密钥，且不批准发布", () => {
  const first = createDraftDocumentFromCandidate(made.envelope, new Date("2026-12-23T18:01:00.000Z"));
  const second = createDraftDocumentFromCandidate(made.envelope, new Date("2026-12-23T18:02:00.000Z"));
  assert.deepEqual(first.xhs.cards.map(card => card.layers), second.xhs.cards.map(card => card.layers));
  assert.doesNotMatch(first.notice, /fixture-local|secret|Bearer/i);
  assert.equal(first.xhs.approval, "unapproved");
});
