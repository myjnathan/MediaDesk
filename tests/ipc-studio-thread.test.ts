import assert from "node:assert/strict";
import test from "node:test";
import type { StudioThreadPlanResponse } from "../apps/desktop/src/shared/ipc-studio-types.ts";
import type { ThreadPlan } from "../packages/core/src/studio/thread-split.ts";
import { xWeightedLength } from "../packages/core/src/studio/thread-split.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const MIXED =
  "第一段：TypeScript 增加了静态类型。\n\n第二段带内联代码 `const x = 1;` 和链接 https://www.typescriptlang.org 。\n\n第三段结尾。";

test("studio:thread-plan splits a markdown selection within the weighted limit", async () => {
  const harness = await makeStudioHarness();
  const plan = expectOk<StudioThreadPlanResponse>(
    await harness.handlers["studio:thread-plan"]({ markdown: MIXED, limit: 40 }),
  );

  assert.equal(plan.limit, 40);
  assert.equal(plan.numbering, false);
  assert.ok(plan.postCount > 1);
  assert.equal(plan.posts.map((post) => post.body).join(""), MIXED);
  for (const [index, post] of plan.posts.entries()) {
    assert.equal(post.index, index);
    assert.equal(post.position, index + 1);
    assert.ok(post.xWeightedLength <= 40, `post ${index} weighted ${post.xWeightedLength} > 40`);
    assert.equal(post.xWeightedLength, xWeightedLength(post.text));
    assert.equal(post.overflow, false);
  }
});

test("studio:thread-plan resolves a saved draft's X variant", async () => {
  const harness = await makeStudioHarness();
  const plan = expectOk<StudioThreadPlanResponse>(
    await harness.handlers["studio:thread-plan"]({ draftId: harness.draftId }),
  );
  assert.equal(plan.limit, 280);
  assert.equal(plan.postCount, 1);
  assert.equal(plan.posts[0]!.body, "# 原始标题\n\n原始正文");
});

test("studio:thread-plan counts the numbering prefix and prints the post total", async () => {
  const harness = await makeStudioHarness();
  const plan = expectOk<StudioThreadPlanResponse>(
    await harness.handlers["studio:thread-plan"]({ markdown: MIXED, limit: 40, numbering: true }),
  );
  assert.equal(plan.numbering, true);
  for (const [index, post] of plan.posts.entries()) {
    assert.equal(post.numbering, `${index + 1}/${plan.postCount}\n`);
    assert.equal(post.text, `${post.numbering}${post.body}`);
    assert.ok(post.xWeightedLength <= 40);
  }
});

test("studio:thread-plan rejects malformed payloads with INVALID_PAYLOAD", async () => {
  const harness = await makeStudioHarness();
  const invalid: unknown[] = [
    null,
    [],
    {},
    { draftId: harness.draftId, markdown: "x" },
    { markdown: "x", limit: "10" },
    { markdown: "x", limit: 0 },
    { markdown: "x", limit: 25_001 },
    { markdown: "x", limit: 10.5 },
    { markdown: "x", numbering: "yes" },
    { draftId: 42 },
  ];
  for (const payload of invalid) {
    const result = await harness.handlers["studio:thread-plan"](payload);
    assert.equal(result.ok, false, `payload accepted: ${JSON.stringify(payload)}`);
    if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD");
  }

  const missing = await harness.handlers["studio:thread-plan"]({ draftId: "missing" });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "DRAFT_NOT_FOUND");
});

test("studio:thread-plan reports a single over-budget token as SINGLE_TOKEN_TOO_LONG", async () => {
  const harness = await makeStudioHarness();
  const result = await harness.handlers["studio:thread-plan"]({
    markdown: `https://example.com/${"a".repeat(40)}`,
    limit: 10,
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "SINGLE_TOKEN_TOO_LONG");
});

test("studio:thread-plan never mutates the draft, schedule, or pushes", async () => {
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
    scheduleStore: {
      markReadyForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
      markAttentionForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
    },
  });
  const before = (await harness.runtime.getDraft(harness.draftId)).markdown;

  const plan = expectOk<ThreadPlan>(
    await harness.handlers["studio:thread-plan"]({ markdown: MIXED, limit: 40 }),
  );
  assert.ok(plan.postCount > 1);

  expectOk<ThreadPlan>(
    await harness.handlers["studio:thread-plan"]({ draftId: harness.draftId }),
  );

  assert.equal(harness.pushes.length, 0, "thread plan must never push drafts");
  assert.equal(scheduleCalls, 0, "thread plan must never touch the schedule");
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, before);
});
