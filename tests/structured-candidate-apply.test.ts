import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseBilingualEdition } from "../apps/desktop/src/main/story-bilingual.ts";
import { approveEdition, createBilingualDocument } from "../apps/desktop/src/main/bilingual-editions.ts";
import { planCandidateAdoption, type CandidateAdoptionTarget } from "../apps/desktop/src/main/structured-candidate-adoption.ts";
import { createCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";
import { applyCandidateAdoptionPlan } from "../apps/desktop/src/main/bilingual-editions.ts";

const pages = JSON.parse(await readFile(new URL("./fixtures/factory/holdout/response.txt", import.meta.url), "utf8"));
const edition = parseBilingualEdition(JSON.stringify({
  xhs: { title: "雨天手机摄影避坑", body: "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。", tags: ["摄影", "雨天"], pages },
  x: { text: "Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot.", posts: ["Three framing habits for rain photos: find side light, lower the camera, and wipe the lens before you shoot."] },
}));
const payload = {
  title: "把故事写得轻一点", body: "少一点修饰，多一点真实。把重点留给读者看见。", tags: ["写作", "克制表达"],
  cards: [
    { title: "留白起笔", caption: "先把想说的重点留在画面最安静的位置。" },
    { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};
const made = createCandidateEnvelope({ raw: JSON.stringify(payload), delegateId: "delegate-R38", accountId: "account-A", createdAt: "2026-12-23T15:00:00.000Z", provenance: { runtime: "official-dsh", modelAlias: "fixture-chat" } });
if (!made.ok) throw new Error("invalid candidate fixture");
const envelope = made.envelope;
function targetOf(doc: ReturnType<typeof createBilingualDocument>): CandidateAdoptionTarget {
  return { id: doc.id, revision: doc.xhs.revision, approval: doc.xhs.approval, title: doc.xhs.title, body: doc.xhs.body, tags: doc.xhs.tags, cards: doc.xhs.cards.map(card => ({ id: card.id, title: card.title, caption: card.caption, locked: card.locked === true })) };
}

test("一次确认原子采纳标题正文标签和四卡，只升一个修订并重置批准保留X版本", () => {
  const base = createBilingualDocument(edition, { goal: "候选采纳隔离" }, new Date("2026-12-23T15:01:00.000Z"));
  const approved = approveEdition(base, "xhs", 1, new Date("2026-12-23T15:02:00.000Z"));
  assert.equal(approved.xhs.approval, "approved");
  assert.equal(approved.xhs.revision, 1);
  const planned = planCandidateAdoption(envelope, targetOf(approved), { title: true, body: true, tags: true, cards: true });
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  const before = structuredClone(approved);
  const applied = applyCandidateAdoptionPlan(approved, planned.plan, new Date("2026-12-23T15:03:00.000Z"));
  assert.equal(applied.xhs.revision, 2, "four fields and four cards must advance exactly one revision");
  assert.equal(applied.xhs.approval, "unapproved");
  assert.equal(applied.xhs.title, payload.title);
  assert.equal(applied.xhs.body, payload.body);
  assert.deepEqual(applied.xhs.tags, payload.tags);
  assert.deepEqual(applied.xhs.cards.map(card => ({ id: card.id, title: card.title, caption: card.caption })), payload.cards.map((card, index) => ({ id: `c${index + 1}`, ...card })));
  assert.deepEqual(applied.xhs.cards.map(card => card.layers), approved.xhs.cards.map(card => card.layers), "visual layers are preserved");
  assert.deepEqual(applied.x, approved.x);
  assert.match(applied.notice, new RegExp(`候选采纳 ${envelope.candidateId}`));
  assert.match(applied.notice, /模型 fixture-chat/);
  assert.ok(applied.notice.includes(planned.plan.planDigest));
  assert.match(applied.notice, /原 r1 → 新 r2/);
  assert.equal(applied.xhs.history.length, approved.xhs.history.length + 1);
  assert.equal(applied.xhs.history.at(-1)?.revision, 1);
  assert.deepEqual(approved, before, "input document must not be mutated");
});

test("过期修订、被篡改的旧值/新值或锁定卡计划都拒绝，返回前不改变真实文档", () => {
  const base = createBilingualDocument(edition, { goal: "候选采纳拒绝" }, new Date("2026-12-23T15:04:00.000Z"));
  const planned = planCandidateAdoption(envelope, targetOf(base), { body: true });
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  const snapshot = structuredClone(base);
  assert.throws(() => applyCandidateAdoptionPlan({ ...base, xhs: { ...base.xhs, revision: base.xhs.revision + 1 } }, planned.plan), /修订|过期|当前/);
  assert.throws(() => applyCandidateAdoptionPlan(base, { ...planned.plan, workId: "other-work" }), /作品|目标/);
  const forged = { ...planned.plan, changes: [{ field: "body" as const, before: "伪造旧正文", after: payload.body }] };
  assert.throws(() => applyCandidateAdoptionPlan(base, forged), /不一致/);
  assert.throws(() => applyCandidateAdoptionPlan(base, { ...planned.plan, nextRevision: 99 }), /计划/);
  assert.throws(() => applyCandidateAdoptionPlan(base, { ...planned.plan, provenance: { ...planned.plan.provenance, modelAlias: "伪造模型" } }), /摘要|来源|计划/);
  const locked = { ...base, xhs: { ...base.xhs, cards: base.xhs.cards.map((card, index) => index === 0 ? { ...card, locked: true } : card) } };
  const cardPlan = planCandidateAdoption(envelope, targetOf(structuredClone(base)), { cards: true });
  assert.equal(cardPlan.ok, true);
  if (cardPlan.ok) assert.throws(() => applyCandidateAdoptionPlan(locked, cardPlan.plan), /锁定/);
  assert.deepEqual(base, snapshot);
});
