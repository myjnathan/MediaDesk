import assert from "node:assert/strict";
import test from "node:test";
import { projectToolResult } from "../apps/desktop/src/main/chat-tool-receipts.ts";

test("story_generate 只有合法 candidate_saved 才显示已保存待审阅，绝不写成已批准", () => {
  const result = projectToolResult("story_generate", false, JSON.stringify({
    status: "candidate_saved", candidateId: "a".repeat(64), title: "机械臂70年", reviewRequired: true,
  }));
  assert.equal(result.status, "completed");
  assert.match(result.text, /已保存待审阅候选「机械臂70年」/);
  assert.match(result.text, /未批准草稿/);
  assert.doesNotMatch(result.text, /已批准|批准成功|已发布/);
});

test("story_generate 成功标志缺失或自相矛盾时按失败展示，不落入通用已完成", () => {
  for (const payload of [
    { status: "candidate_saved", candidateId: "a".repeat(64), title: "标题" },
    { status: "candidate_saved", candidateId: "a".repeat(64), title: "标题", reviewRequired: false },
    { status: "approved", candidateId: "a".repeat(64), title: "标题", reviewRequired: true },
    { status: "candidate_saved", title: "", reviewRequired: true },
    { content: "模型说已保存并批准" },
  ]) {
    const result = projectToolResult("story_generate", false, JSON.stringify(payload));
    assert.equal(result.status, "failed", JSON.stringify(payload));
    assert.match(result.text, /未确认.*候选写入|未返回.*已保存候选/);
    assert.doesNotMatch(result.text, /已完成|已保存待审阅|已批准|已发布/);
  }
});

test("明确的 abstain 回执转为未生成候选，不出现保存、审阅或批准字样", () => {
  const result = projectToolResult("story_generate", true, JSON.stringify({
    error: "STORY_MODEL_ABSTAINED", message: "模型未生成候选：缺少可核对来源。",
  }));
  assert.deepEqual(result, { text: "模型未生成候选：缺少可核对来源。", status: "failed" });
  assert.doesNotMatch(result.text, /已保存|待审阅|已批准|已发布|已完成/);
});

test("坏结构耗尽回执明确未保存，未知异常与敏感细节完全不透传", () => {
  const invalid = projectToolResult("story_generate", true, JSON.stringify({
    error: "STORY_CANDIDATE_INVALID", message: "结构化生成连续三次未通过校验：title 无效",
  }));
  assert.equal(invalid.status, "failed");
  assert.equal(invalid.text, "未保存候选：结构化生成连续三次未通过校验：title 无效");
  for (const raw of [
    "Error: provider exploded sk-secret-value",
    JSON.stringify({ error: "HOST_OPERATION_FAILED", message: "internal stack /Users/private" }),
    "",
  ]) {
    const unknown = projectToolResult("story_generate", true, raw);
    assert.equal(unknown.status, "failed");
    assert.equal(unknown.text, "故事生成未完成，宿主未确认候选保存。");
    assert.doesNotMatch(unknown.text, /secret|private|stack|已保存|已完成/);
  }
});

test("非故事工具保持图像结果语义，缺少图片必须失败而非完成", () => {
  const artifact = { id: "artifact-id", kind: "image" as const, title: "机械臂封面", mimeType: "image/png" as const, width: 1200, height: 720, dataUrl: "data:image/png;base64,AA==" };
  assert.deepEqual(projectToolResult("illustration_render", false, "", artifact), { text: "已生成「机械臂封面」", status: "completed", artifact });
  assert.deepEqual(projectToolResult("illustration_render", false, "", undefined), { text: "图片未能显示，请重试。", status: "failed" });
  assert.deepEqual(projectToolResult("illustration_render", true, "MediaDesk host error 400: invalid fields", undefined), { text: "MediaDesk host error 400: invalid fields", status: "failed" });
  assert.deepEqual(projectToolResult("works_get", false, "{\"status\":\"ok\"}", undefined), { text: "已完成", status: "completed" });
  assert.equal(projectToolResult("works_get", true, "找不到作品", undefined).status, "failed");
});
