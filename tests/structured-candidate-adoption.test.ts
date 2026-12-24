import test from "node:test";
import assert from "node:assert/strict";
import { createCandidateEnvelope } from "../apps/desktop/src/main/structured-candidate.ts";
import { planCandidateAdoption, type CandidateAdoptionTarget } from "../apps/desktop/src/main/structured-candidate-adoption.ts";

const payload = {
  title: "把故事写得轻一点",
  body: "少一点修饰，多一点真实。把重点留给读者看见。",
  tags: ["写作", "克制表达"],
  cards: [
    { title: "留白起笔", caption: "先把想要表达的重点留在画面最安静的位置。" },
    { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};
const created = createCandidateEnvelope({
  raw: JSON.stringify(payload), delegateId: "delegate-R38", accountId: "account-A",
  createdAt: "2026-12-23T14:00:00.000Z", provenance: { runtime: "official-dsh", modelAlias: "fixture-chat" },
});
if (!created.ok) throw new Error("candidate fixture invalid");
const envelope = created.envelope;
function target(overrides: Partial<CandidateAdoptionTarget> = {}): CandidateAdoptionTarget {
  return {
    id: "work-A", revision: 6, approval: "approved", title: "旧标题", body: "旧的正文内容。", tags: ["旧标签"],
    cards: payload.cards.map((card, index) => ({ id: `card-${index + 1}`, title: `旧标题${index + 1}`, caption: `旧的卡片文案第${index + 1}张内容。`, locked: index === 0 })),
    ...overrides,
  };
}

test("只选择正文和标签时计划只包含真实变化，成功后修订加一且重置未批准", () => {
  const plan = planCandidateAdoption(envelope, target(), { body: true, tags: true });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  const p = plan.plan;
  assert.equal(p.workId, "work-A");
  assert.equal(p.expectedRevision, 6);
  assert.equal(p.nextRevision, 7);
  assert.equal(p.approvalAfter, "unapproved");
  assert.deepEqual(p.changes.map(change => [change.field, change.after]), [["body", payload.body], ["tags", payload.tags]]);
  assert.deepEqual(p.changes[0]?.before, "旧的正文内容。");
  assert.equal(Object.isFrozen(p), true);
  assert.ok(Object.isFrozen(p.changes));
  assert.match(p.planDigest, /^[a-f0-9]{64}$/);
});

test("整组卡片采纳保留真实卡片ID并原样携带候选标题与文案", () => {
  const unlocked = target({ cards: target().cards.map(card => ({ ...card, locked: false })) });
  const plan = planCandidateAdoption(envelope, unlocked, { cards: true });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.plan.changes.length, 1);
  const change = plan.plan.changes[0]!;
  assert.equal(change.field, "cards");
  assert.deepEqual(change.after, payload.cards.map((card, index) => ({ id: `card-${index + 1}`, ...card })));
});

test("锁定卡片只在文案变化时阻止批量采纳；未选卡片不动", () => {
  const lockedChange = planCandidateAdoption(envelope, target(), { title: true, cards: true });
  assert.equal(lockedChange.ok, false);
  if (!lockedChange.ok) assert.ok(lockedChange.issues.some(issue => issue.path === "cards[0]" && issue.code === "card_locked"));
  const lockedUnchanged = target({ cards: payload.cards.map((card, index) => ({ id: `card-${index + 1}`, ...card, locked: index === 0 })) });
  assert.equal(planCandidateAdoption(envelope, lockedUnchanged, { cards: true }).ok, false, "完全无变化不是成功采纳计划");
  assert.equal(planCandidateAdoption(envelope, lockedUnchanged, { title: true, cards: true }).ok, true, "未改锁定卡而只改标题允许");
});

test("空选择、无任何变化、非法目标均在生成计划前拒绝", () => {
  const empty = planCandidateAdoption(envelope, target(), {});
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.ok(empty.issues.some(issue => issue.code === "selection_required"));
  const same = target({ body: payload.body, tags: [...payload.tags] });
  const unchanged = planCandidateAdoption(envelope, same, { body: true, tags: true });
  assert.equal(unchanged.ok, false);
  if (!unchanged.ok) assert.ok(unchanged.issues.some(issue => issue.code === "no_changes"));
  for (const invalid of [target({ id: " bad id" }), target({ revision: 0 }), target({ cards: [] }), target({ approval: "other" as "approved" })]) {
    const result = planCandidateAdoption(envelope, invalid, { body: true });
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some(issue => issue.code === "invalid_target"));
  }
});

test("计划摘要精确绑定候选、作品、修订与确认值，任一变化都会改变摘要", () => {
  const base = planCandidateAdoption(envelope, target(), { body: true, tags: true });
  const keyReordered = planCandidateAdoption(envelope, target(), { tags: true, body: true });
  assert.equal(base.ok && keyReordered.ok, true);
  if (!base.ok || !keyReordered.ok) return;
  assert.equal(base.plan.planDigest, keyReordered.plan.planDigest);
  const inputs: Array<[CandidateAdoptionTarget, Parameters<typeof planCandidateAdoption>[2]]> = [
    [target({ revision: 7 }), { body: true, tags: true }],
    [target({ body: "另一份旧正文。" }), { body: true, tags: true }],
    [target(), { body: true }],
  ];
  for (const [work, selection] of inputs) {
    const other = planCandidateAdoption(envelope, work, selection);
    assert.equal(other.ok, true);
    if (other.ok) assert.notEqual(other.plan.planDigest, base.plan.planDigest);
  }
});
