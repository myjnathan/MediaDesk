import assert from "node:assert/strict";
import test from "node:test";
import {
  AutomationEngine,
  AutomationStore,
  conditionMatches,
  createLocalActionExecutors,
  validateRuleInput,
  type AutomationDraftContext,
  type AutomationExecutorRegistry,
  type AutomationRule,
  type AutomationRuleInput,
} from "../packages/core/src/automation/index.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { SCHEDULE_STORAGE_KEY } from "../packages/core/src/schedule/index.ts";
import { makeStudioHarness, PNG_DATA_URL } from "./helpers/ipc-studio-harness.ts";
import type { IpcResult } from "../apps/desktop/src/shared/ipc-contract.ts";

const NOW = () => new Date("2026-12-08T00:00:00.000Z");

function ruleInput(overrides: Partial<AutomationRuleInput> = {}): AutomationRuleInput {
  return {
    name: "保存后检查",
    enabled: true,
    trigger: "draft-save",
    conditions: { platforms: [], categories: [], keywords: [] },
    actions: ["style-check"],
    ...overrides,
  };
}

function ruleRecord(overrides: Partial<AutomationRule> = {}): AutomationRule {
  return {
    id: "rule_1",
    name: "保存后检查",
    enabled: true,
    trigger: "draft-save",
    conditions: { platforms: [], categories: [], keywords: [] },
    actions: ["style-check"],
    createdAt: NOW().toISOString(),
    updatedAt: NOW().toISOString(),
    ...overrides,
  };
}

function context(overrides: Partial<AutomationDraftContext> = {}): AutomationDraftContext {
  return {
    draftId: "draft_1",
    title: "标题",
    markdown: "# 标题\n\n正文。",
    ...overrides,
  };
}

function dataOf<T>(result: IpcResult<unknown>): T {
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.error));
  return (result as { ok: true; data: T }).data;
}

test("validation accepts whitelisted actions in order and rejects push/publish", () => {
  const accepted = validateRuleInput(
    ruleInput({ actions: ["style-check", "quote-card", "queue-schedule"] }),
  );
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.deepEqual(accepted.value.actions, ["style-check", "quote-card", "queue-schedule"]);

  for (const action of ["studio:push-drafts", "publish", "studio:push-drafts-batch"]) {
    const rejected = validateRuleInput(ruleInput({ actions: [action] as never }));
    assert.equal(rejected.ok, false);
    if (rejected.ok) continue;
    assert.equal(rejected.code, "INVALID_AUTOMATION_ACTION");
    assert.match(rejected.message, /not an allowed local action/);
  }
});

test("validation normalizes conditions and rejects duplicates", () => {
  const result = validateRuleInput(
    ruleInput({ conditions: { platforms: [], categories: [" 职场 ", "职场"], keywords: ["复盘"] } }),
  );
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.value.conditions.categories, ["职场"]);

  const duplicate = validateRuleInput(ruleInput({ actions: ["style-check", "style-check"] }));
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.code, "INVALID_PAYLOAD");
});

test("store rejects a push action at save time", async () => {
  const store = new AutomationStore({ storage: new MemoryStorageDriver(), now: NOW });
  await assert.rejects(
    store.saveRule(ruleInput({ actions: ["studio:push-drafts"] as never })),
    (error: unknown) =>
      error instanceof Error &&
      "code" in error &&
      (error as { code: string }).code === "INVALID_AUTOMATION_ACTION",
  );
  assert.deepEqual(await store.listRules(), []);
});

test("store persists rules, toggles and deletes them", async () => {
  const store = new AutomationStore({ storage: new MemoryStorageDriver(), now: NOW });
  const saved = await store.saveRule(ruleInput());
  assert.equal(saved.id.startsWith("rule_"), true);
  assert.deepEqual(await store.listRules(), [saved]);

  const toggled = await store.toggleRule(saved.id, false);
  assert.equal(toggled.enabled, false);
  assert.equal(await store.deleteRule(saved.id), true);
  assert.deepEqual(await store.listRules(), []);
});

test("conditions match platform, category and keywords deterministically", () => {
  const conditions = {
    platforms: ["xiaohongshu" as const],
    categories: ["职场"],
    keywords: ["复盘"],
  };
  const markdown = "---\ncategory: 职场成长\n---\n\n今天复盘了一件事。";
  assert.equal(
    conditionMatches(conditions, context({ platform: "xiaohongshu", markdown })),
    true,
  );
  assert.equal(conditionMatches(conditions, context({ platform: "douyin", markdown })), false);
  assert.equal(conditionMatches(conditions, context({ platform: "xiaohongshu" })), false);
  assert.equal(conditionMatches(conditions, context({ markdown })), false);
});

async function engineFixture(executors: AutomationExecutorRegistry) {
  const store = new AutomationStore({ storage: new MemoryStorageDriver(), now: NOW });
  const rule = await store.saveRule(
    ruleInput({ actions: ["style-check", "quote-card"] }),
  );
  const engine = new AutomationEngine({ store, executors, now: NOW });
  return { store, rule, engine };
}

test("engine runs actions in the declared order", async () => {
  const seen: string[] = [];
  const { engine } = await engineFixture({
    "style-check": async () => {
      seen.push("style-check");
      return { ok: true };
    },
    "quote-card": async () => {
      seen.push("quote-card");
      return { ok: true };
    },
  });
  const [execution] = await engine.run(context());
  assert.deepEqual(seen, ["style-check", "quote-card"]);
  assert.equal(execution?.status, "success");
  assert.deepEqual(
    execution?.actions.map((action) => action.action),
    ["style-check", "quote-card"],
  );
});

test("engine dedupes an unchanged save and reruns on changed content", async () => {
  let checks = 0;
  let writes = 0;
  const { engine, store } = await engineFixture({
    "style-check": async () => {
      checks += 1;
      return { ok: true };
    },
    "quote-card": async () => {
      writes += 1;
      return { ok: true };
    },
  });

  const first = await engine.run(context());
  assert.equal(first[0]?.status, "success");
  const second = await engine.run(context());
  assert.equal(second[0]?.status, "deduped");
  assert.equal(second[0]?.deduped, true);
  assert.equal(checks, 1);
  assert.equal(writes, 1);

  const third = await engine.run(context({ markdown: "# 标题\n\n改过的正文。" }));
  assert.equal(third[0]?.status, "success");
  assert.equal(checks, 2);
  assert.equal(writes, 2);

  const log = await store.listExecutions();
  assert.equal(log.filter((entry) => entry.deduped).length, 1);
});

test("preview runs checks but never writes or records an execution", async () => {
  let checks = 0;
  let writes = 0;
  const { engine, store } = await engineFixture({
    "style-check": async () => {
      checks += 1;
      return { ok: true };
    },
    "quote-card": async () => {
      writes += 1;
      return { ok: true };
    },
  });

  const executions = await engine.preview(context());
  assert.equal(executions[0]?.dryRun, true);
  assert.equal(executions[0]?.actions[0]?.status, "ok");
  assert.equal(executions[0]?.actions[1]?.status, "skipped");
  assert.equal(checks, 1);
  assert.equal(writes, 0);
  assert.deepEqual(await store.listExecutions(), []);
});

test("queue-schedule executor only accepts a scheduled queue item", async () => {
  const queued: Array<{ draftId: string; platform: string }> = [];
  let nextStatus = "scheduled";
  const executors = createLocalActionExecutors({
    loadTokens: () => ({}),
    scheduleQueue: {
      async queueNextSlot(input) {
        queued.push(input);
        return { item: { id: "sched_1", plannedAt: "2026-12-09T01:00:00.000Z", status: nextStatus } };
      },
    },
  });
  const schedule = executors["queue-schedule"]!;
  const rule = ruleRecord({ actions: ["queue-schedule"] });

  const ok = await schedule(context({ platform: "xiaohongshu" }), rule);
  assert.equal(ok.ok, true);
  assert.deepEqual(queued, [{ draftId: "draft_1", platform: "xiaohongshu" }]);

  nextStatus = "draft";
  const wrong = await schedule(context({ platform: "xiaohongshu" }), rule);
  assert.equal(wrong.ok, false);

  const missing = await schedule(context(), rule);
  assert.equal(missing.ok, false);
});

test("save funnel runs the rule, stores the PNG and leaves schedule untouched", async () => {
  let captures = 0;
  const harness = await makeStudioHarness({
    withTransport: false,
    withMediaLibrary: true,
    captureCardHtml: async () => {
      captures += 1;
      return PNG_DATA_URL;
    },
  });
  try {
    const saveRule = await harness.handlers["automation:save-rule"]({
      rule: ruleInput({ actions: ["style-check", "quote-card"] }),
    });
    const savedRule = dataOf<{ rule: AutomationRule }>(saveRule).rule;
    assert.equal(savedRule.enabled, true);

    const before = (await harness.mediaLibrary.listAssets()).length;
    const markdown = "# 保存测试\n\n> 先把事情做完，再谈完美。\n\n正文段落。";
    const edit = await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "save",
      title: "保存测试",
      markdown,
    });
    dataOf(edit);

    const log = dataOf<{ executions: Array<{ status: string; actions: Array<{ action: string; status: string }> }> }>(
      await harness.handlers["automation:run-log"]({ limit: 10 }),
    );
    const newest = log.executions[0]!;
    assert.equal(newest.status, "success");
    const statuses = newest.actions.map((action) => `${action.action}:${action.status}`);
    assert.deepEqual(statuses, ["style-check:ok", "quote-card:ok"]);
    assert.equal(captures, 1);
    assert.equal((await harness.mediaLibrary.listAssets()).length, before + 1);

    assert.equal(harness.pushes.length, 0);
    assert.equal(await harness.storage.exists(SCHEDULE_STORAGE_KEY), false);

    const again = await harness.handlers["studio:edit"]({
      draftId: harness.draftId,
      action: "save",
      title: "保存测试",
      markdown,
    });
    dataOf(again);
    const afterLog = dataOf<{ executions: Array<{ status: string; deduped: boolean }> }>(
      await harness.handlers["automation:run-log"]({ limit: 10 }),
    );
    assert.equal(afterLog.executions[0]?.status, "deduped");
    assert.equal(afterLog.executions[0]?.deduped, true);
    assert.equal(captures, 1);
    assert.equal((await harness.mediaLibrary.listAssets()).length, before + 1);
    assert.equal(harness.pushes.length, 0);
  }
});

test("preview handler skips writes and records no execution", async () => {
  let captures = 0;
  const harness = await makeStudioHarness({
    withTransport: false,
    withMediaLibrary: true,
    captureCardHtml: async () => {
      captures += 1;
      return PNG_DATA_URL;
    },
  });
  try {
    await harness.handlers["automation:save-rule"]({
      rule: ruleInput({ actions: ["style-check", "quote-card"] }),
    });
    const preview = dataOf<{ executions: Array<{ dryRun: boolean; actions: Array<{ status: string }> }> }>(
      await harness.handlers["automation:preview"]({ draftId: harness.draftId }),
    );
    assert.equal(preview.executions[0]?.dryRun, true);
    assert.equal(preview.executions[0]?.actions[1]?.status, "skipped");
    assert.equal(captures, 0);
    const log = dataOf<{ executions: unknown[] }>(
      await harness.handlers["automation:run-log"]({ limit: 10 }),
    );
    assert.deepEqual(log.executions, []);
  }
});
