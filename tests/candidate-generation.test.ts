import assert from "node:assert/strict";
import test from "node:test";
import { parseCandidateGenerationResult } from "../apps/desktop/src/main/candidate-generation.ts";

const draft = {
  title: "把故事写得轻一点", body: "少一点修饰，多一点真实。把重点留给读者看见。", tags: ["写作"],
  cards: [
    { title: "留白起笔", caption: "先把想说的重点留在画面最安静的位置。" },
    { title: "一页一事", caption: "每一页只推进一个动作，让读者跟得上节奏。" },
    { title: "具体细节", caption: "用一个真实的小细节替代空泛的大词和口号。" },
    { title: "收束呼应", caption: "最后回到开头的意象，让读完的人记住一点。" },
  ],
};

test("draft 判别值通过现有四页领域规则并只投影正文四字段", () => {
  const parsed = parseCandidateGenerationResult(JSON.stringify({ status: "draft", ...draft }));
  assert.equal(parsed.ok, true);
  if (!parsed.ok || parsed.kind !== "draft") return;
  assert.deepEqual(parsed.payload, draft);
  assert.match(parsed.sourceDigest, /^[a-f0-9]{64}$/);
});

test("abstain 是合法非候选结果，不含可保存 payload", () => {
  for (const reasonCode of ["missing_authorized_sources", "unsafe_request", "cannot_comply"]) {
    const parsed = parseCandidateGenerationResult(JSON.stringify({ status: "abstain", reasonCode, message: "没有随附已授权资料，未生成候选。" }));
    assert.deepEqual(parsed, { ok: true, kind: "abstain", reasonCode, message: "没有随附已授权资料，未生成候选。" });
  }
});

test("未知状态、额外字段、缺少状态和旧裸对象均不被猜测为 draft", () => {
  const cases = [
    JSON.stringify({ status: "ready", ...draft }),
    JSON.stringify({ status: "draft", ...draft, publish: true }),
    JSON.stringify(draft),
    JSON.stringify({ status: "abstain", reasonCode: "missing_authorized_sources", message: "未生成", publish: true }),
    JSON.stringify({ status: "abstain", reasonCode: "made_up", message: "未生成" }),
    JSON.stringify({ status: "abstain", reasonCode: "cannot_comply", message: "" }),
    "```json\n" + JSON.stringify({ status: "draft", ...draft }) + "\n```",
  ];
  for (const raw of cases) {
    const parsed = parseCandidateGenerationResult(raw);
    assert.equal(parsed.ok, false, raw.slice(0, 80));
    assert.equal("payload" in parsed, false);
  }
});

test("合法 draft 外壳内的拒写占位仍以内容错误拒绝，不生成候选", () => {
  const placeholder = { ...draft, title: "资料未到位，暂无法生成候选", body: "资料待补，暂无法生成正式内容。" };
  const parsed = parseCandidateGenerationResult(JSON.stringify({ status: "draft", ...placeholder }));
  assert.equal(parsed.ok, false);
  if (!parsed.ok) assert.ok(parsed.issues.some(issue => issue.code === "placeholder_draft"));
});

test("abstain 消息须短单行且不含控制符，过长/多行拒绝", () => {
  for (const message of ["第一行\n第二行", "字".repeat(161), "\u0007未生成"]) {
    assert.equal(parseCandidateGenerationResult(JSON.stringify({ status: "abstain", reasonCode: "cannot_comply", message })).ok, false);
  }
});
