import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import {
  AdapterDriftMonitor,
  DEFAULT_DRIFT_NULL_RATE_THRESHOLD,
  DEFAULT_DRIFT_PARSE_ERROR_THRESHOLD,
  getDefaultDriftMonitor,
} from "../apps/desktop/src/adapters/drift-monitor.ts";
import {
  DEFAULT_SESSION_MAX_AGE_MS,
  runBatchSessionPreflight,
  runSessionPreflight,
} from "../apps/desktop/src/adapters/session-preflight.ts";
import {
  IpcHandlerRegistry,
  requireObjectPayload,
  requireStringField,
  withPayloadSchema,
} from "../apps/desktop/src/main/ipc-registry.ts";
import { ok } from "../apps/desktop/src/main/ipc-result.ts";
import type { DoctorReport } from "../packages/core/src/cli/commands-doctor.ts";
import { runMediaDeskCli, type CliHost } from "../packages/core/src/cli/index.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { LLM_PROVIDER_PRESETS, type LlmProviderView } from "../packages/core/src/llm/index.ts";
import { buildFts5Query } from "../packages/core/src/storage/sqlite-search.ts";
import { SqliteStorageDriver } from "../packages/core/src/storage/sqlite-storage-driver.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { expectError, expectOk, handlerFor } from "./helpers/ipc-base-harness.ts";
import { makeFakeSessions, sessionContext } from "./helpers/ipc-session-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

async function tempRoot(t: TestContext): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-preflight-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test("session preflight classifies copy-only, missing, empty cookies, stale, and ready sessions", () => {
  const now = () => new Date("2026-12-19T00:00:00.000Z");
  const fresh = "2026-12-18T00:00:00.000Z";

  const ready = runSessionPreflight(
    "xiaohongshu",
    sessionContext("xiaohongshu", { capturedAt: fresh }),
    { now },
  );
  assert.equal(ready.status, "ready");
  assert.equal(ready.ok, true);
  assert.equal(ready.cookieCount, 1);
  assert.ok((ready.ageMs ?? 0) > 0);

  const copyOnly = runSessionPreflight("x", null, { now });
  assert.equal(copyOnly.status, "copy_only");
  assert.equal(copyOnly.ok, true);

  const missing = runSessionPreflight("douyin", null, { now });
  assert.equal(missing.status, "missing");
  assert.equal(missing.ok, false);

  const emptyCookie = runSessionPreflight(
    "douyin",
    sessionContext("douyin", { cookieHeader: "broken" }),
    { now },
  );
  assert.equal(emptyCookie.status, "empty_cookie");
  assert.equal(emptyCookie.cookieCount, 0);

  const stale = runSessionPreflight(
    "douyin",
    sessionContext("douyin", { capturedAt: "2026-01-01T00:00:00.000Z" }),
    { now },
  );
  assert.equal(stale.status, "stale");
  assert.ok((stale.ageMs ?? 0) > DEFAULT_SESSION_MAX_AGE_MS);

  const shortLived = runSessionPreflight(
    "douyin",
    sessionContext("douyin", { capturedAt: "2026-12-18T23:00:00.000Z" }),
    { now, maxAgeMs: 60_000 },
  );
  assert.equal(shortLived.status, "stale");

  const batch = runBatchSessionPreflight(
    ["douyin", "x"],
    (platform) =>
      platform === "x" ? null : sessionContext(platform, { capturedAt: fresh }),
    { now },
  );
  assert.deepEqual(
    batch.map((report) => report.status),
    ["ready", "copy_only"],
  );
});

test("studio:push-drafts blocks stale sessions with SESSION_EXPIRED before the transport runs", async () => {
  const sessions = makeFakeSessions();
  sessions.setContext(
    sessionContext("xiaohongshu", { capturedAt: "2000-01-01T00:00:00.000Z" }),
  );
  const harness = await makeStudioHarness({ sessions: sessions.manager });

  const blocked = expectError(
    await harness.handlers["studio:push-drafts"]({
      draftId: harness.draftId,
      platform: "xiaohongshu",
    }),
  );
  assert.equal(blocked.code, "SESSION_EXPIRED");
  assert.equal(harness.pushes.length, 0);

  sessions.setContext(
    sessionContext("xiaohongshu", { capturedAt: new Date().toISOString() }),
  );
  const pushed = expectOk<{ status: string; platform: string; mode: string }>(
    await harness.handlers["studio:push-drafts"]({
      draftId: harness.draftId,
      platform: "xiaohongshu",
    }),
  );
  assert.equal(pushed.status, "pushed");
  assert.equal(pushed.platform, "xiaohongshu");
  assert.equal(pushed.mode, "drafts");
  assert.equal(harness.pushes.length, 1);
});

test("drift monitor flags parse-error bursts and degraded snapshots, then resets", () => {
  assert.equal(DEFAULT_DRIFT_NULL_RATE_THRESHOLD, 0.5);
  assert.equal(DEFAULT_DRIFT_PARSE_ERROR_THRESHOLD, 2);

  const monitor = new AdapterDriftMonitor({
    nullRateThreshold: DEFAULT_DRIFT_NULL_RATE_THRESHOLD,
    parseErrorThreshold: DEFAULT_DRIFT_PARSE_ERROR_THRESHOLD,
    maxSamplesPerPlatform: 3,
  });

  monitor.recordSnapshot({
    platform: "douyin",
    accountName: "创作者",
    followers: 1200,
    viewsLast7d: 34000,
    syncedAt: "2026-12-19T00:00:01.000Z",
  });
  assert.equal(monitor.hasDrift(), false);

  monitor.recordParseError("douyin", "account-name selector missing");
  assert.equal(monitor.summarize("douyin").drifted, false);
  monitor.recordParseError("douyin", "metrics selector missing");
  const errored = monitor.summarize("douyin");
  assert.equal(errored.drifted, true);
  assert.equal(errored.parseErrors, 2);
  assert.match(errored.reasons[0] ?? "", /解析错误/);
  assert.equal(monitor.summarizeAll().length, 1);

  monitor.reset("douyin");
  const cleared = monitor.summarize("douyin");
  assert.equal(cleared.drifted, false);
  assert.equal(cleared.samples, 0);
  assert.equal(cleared.parseErrors, 0);

  for (let index = 0; index < 2; index += 1) {
    monitor.recordSnapshot({
      platform: "wechat-mp",
      accountName: "",
      followers: 0,
      viewsLast7d: 0,
      syncedAt: `2026-12-19T00:00:0${index}.000Z`,
    });
  }
  const nullNames = monitor.summarize("wechat-mp");
  assert.equal(nullNames.nullAccountNameRate, 1);
  assert.equal(nullNames.zeroMetricRate, 1);
  assert.equal(nullNames.drifted, true);
  assert.equal(nullNames.reasons.length, 2);

  monitor.reset();
  for (let index = 0; index < 3; index += 1) {
    monitor.recordSnapshot({
      platform: "xiaohongshu",
      accountName: "账号",
      followers: 0,
      viewsLast7d: 0,
      syncedAt: `2026-12-19T00:00:0${index}.000Z`,
    });
  }
  const zeroMetrics = monitor.summarize("xiaohongshu");
  assert.equal(zeroMetrics.nullAccountNameRate, 0);
  assert.equal(zeroMetrics.zeroMetricRate, 1);
  assert.equal(zeroMetrics.drifted, true);
  assert.equal(zeroMetrics.reasons.length, 1);

  for (let index = 0; index < 5; index += 1) {
    monitor.recordSnapshot({
      platform: "sspai",
      accountName: "作者",
      followers: 12,
      viewsLast7d: 34,
      syncedAt: `2026-12-19T00:00:0${index}.000Z`,
    });
  }
  assert.equal(monitor.summarize("sspai").samples, 3);
  assert.equal(monitor.summarizeAll().length, 2);

  const singleton = getDefaultDriftMonitor();
  assert.equal(singleton, getDefaultDriftMonitor());
  assert.equal(singleton.hasDrift(), false);
});

test("IpcHandlerRegistry validates payloads and falls back to UNKNOWN_CHANNEL", async () => {
  assert.equal(requireObjectPayload({ draftId: "d1" }), true);
  assert.equal(requireObjectPayload([]), false);
  assert.equal(requireObjectPayload(null), false);
  assert.equal(requireStringField("draftId")({ draftId: "d1" }), true);
  assert.equal(requireStringField("draftId")({}), false);

  const guarded = withPayloadSchema(
    async (payload) => ok({ echoed: payload }),
    requireObjectPayload,
  );
  assert.deepEqual(expectOk(await guarded({ draftId: "d1" })), {
    echoed: { draftId: "d1" },
  });
  assert.equal(expectError(await guarded("nope")).code, "INVALID_PAYLOAD");

  const seen: unknown[] = [];
  const registry = new IpcHandlerRegistry()
    .registerDomain({
      domain: "demo",
      handlers: {
        "studio:push-drafts": async (payload) => {
          seen.push(payload);
          return ok({ received: payload });
        },
      },
      validators: { "studio:push-drafts": requireStringField("draftId") },
    })
    .registerChannel("studio:push-drafts-batch", async () => ok(null));

  const handlers = registry.build();
  const accepted = expectOk<{ received: { draftId: string } }>(
    await handlerFor(handlers, "studio:push-drafts")({ draftId: "d1" }),
  );
  assert.equal(accepted.received.draftId, "d1");
  assert.equal(seen.length, 1);

  assert.equal(
    expectError(await handlerFor(handlers, "studio:push-drafts")({})).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(seen.length, 1);
  assert.equal(
    expectError(await handlerFor(handlers, "studio:not-registered")(null)).code,
    "UNKNOWN_CHANNEL",
  );
  assert.equal(await handlerFor(handlers, "studio:push-drafts-batch")(null) instanceof Object, true);

  assert.deepEqual(registry.listRegisteredDomains(), ["demo"]);
  assert.deepEqual(
    registry.listRegisteredChannels().sort(),
    ["studio:push-drafts", "studio:push-drafts-batch"],
  );
});

test("buildFts5Query splits CJK phrases and the driver finds non-contiguous multi-word CJK", async (t) => {
  const parsed = buildFts5Query("一人公司 商业闭环");
  assert.equal(parsed.exactPhrase, '"一人公司 商业闭环"');
  assert.equal(parsed.orTokens, '"一人公司" OR "商业闭环"');

  assert.deepEqual(buildFts5Query("AI"), { exactPhrase: null, orTokens: null });
  assert.deepEqual(buildFts5Query("   "), { exactPhrase: null, orTokens: null });
  const stripped = buildFts5Query("增长 AND 复盘");
  assert.equal(stripped.exactPhrase, '"增长 复盘"');
  assert.equal(stripped.orTokens, null);

  const root = await tempRoot(t);
  const driver = new SqliteStorageDriver({ rootDir: root });
  await driver.writeJson("runtime/drafts.json", [
    { id: "d1", title: "一人公司", markdown: "关于一人公司的商业闭环方法论" },
    { id: "d2", title: "普通草稿", markdown: "完全无关的内容" },
  ]);

  const multiWord = await driver.search("一人公司 商业闭环");
  assert.equal(multiWord[0]?.docId, "d1");

  const short = await driver.search("闭环");
  assert.ok(short.some((hit) => hit.docId === "d1"));
  driver.close();
});

function providerView(): LlmProviderView {
  return {
    id: "prov_1",
    presetId: "openai",
    name: "OpenAI",
    category: "official",
    apiFormat: "openai-completions",
    baseUrl: "https://api.openai.com/v1",
    endpoints: ["https://api.openai.com/v1"],
    model: "gpt-5.2",
    models: ["gpt-5.2"],
    temperature: 0.3,
    customHeaders: {},
    notes: "",
    hasApiKey: true,
    apiKeyPreview: "test-***",
    sortOrder: 0,
    isActive: true,
    createdAt: "2026-12-19T00:00:00.000Z",
    updatedAt: "2026-12-19T00:00:00.000Z",
  };
}

function makeDoctorHost(): { host: CliHost; activateOpenAi(): void } {
  const storage = new MemoryStorageDriver();
  const now = () => new Date("2026-12-19T09:00:00.000Z");
  const runtime = new MediaDeskRuntime({ storage, now });
  const providers: LlmProviderView[] = [];
  let activeId: string | null = null;

  const host: CliHost = {
    runtime,
    storage,
    now,
    llm: {
      listProviders: () => ({
        activeId,
        providers: providers.map((provider) => ({
          ...provider,
          isActive: provider.id === activeId,
        })),
      }),
      listPresets: () => LLM_PROVIDER_PRESETS,
      saveProvider: async () => {
        throw new Error("doctor tests configure providers through activateOpenAi");
      },
      activateProvider: async () => null,
      deleteProvider: async () => null,
    },
  };

  return {
    host,
    activateOpenAi() {
      const view = providerView();
      providers.push(view);
      activeId = view.id;
    },
  };
}

test("mediadesk doctor reports warn checks then upgrades to ok after configuration", async () => {
  const { host, activateOpenAi } = makeDoctorHost();

  const before = await runMediaDeskCli("doctor", host);
  assert.ok(before.ok);
  const empty = before.data as DoctorReport;
  assert.equal(empty.totalCount, 6);
  assert.equal(empty.overall, "warn");
  assert.equal(empty.readyCount, 2);
  const aiCheck = empty.checks.find((check) => check.id === "ai-provider");
  assert.equal(aiCheck?.status, "warn");
  assert.ok(aiCheck?.fixHint);

  activateOpenAi();
  assert.ok(
    (await runMediaDeskCli(["profile", "set", "--name", "测试创作者"], host)).ok,
  );
  assert.ok(
    (await runMediaDeskCli(["style", "set", "--content", "短句、结论先行、克制用词。"], host)).ok,
  );

  const after = await runMediaDeskCli("doctor", host);
  assert.ok(after.ok);
  const ready = after.data as DoctorReport;
  assert.equal(ready.overall, "ok");
  assert.equal(ready.readyCount, 6);
  assert.deepEqual(
    ready.checks.map((check) => check.status),
    ["ok", "ok", "ok", "ok", "ok", "ok"],
  );
});
