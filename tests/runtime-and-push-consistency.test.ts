import assert from "node:assert/strict";
import type http from "node:http";
import test, { type TestContext } from "node:test";
import { serverRuntime } from "../apps/desktop/src/main/companion-service.ts";
import { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import { createMediaDeskServer } from "../packages/server/src/index.ts";
import type { StorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { KeyedMutex } from "../packages/core/src/storage/keyed-mutex.ts";
import type {
  DraftPushInput,
  DraftPushTransport,
} from "../packages/core/src/studio/draft-first.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

function jitter(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 1 + Math.floor(Math.random() * 10));
  });
}

class JitteredMemoryStorage implements StorageDriver {
  readonly #entries = new Map<string, string>();

  async readJson<T = unknown>(key: string): Promise<T | null> {
    await jitter();
    const raw = this.#entries.get(key);
    return raw === undefined ? null : (JSON.parse(raw) as T);
  }

  async writeJson(key: string, value: unknown): Promise<void> {
    await jitter();
    this.#entries.set(key, JSON.stringify(value));
  }

  async readText(key: string): Promise<string | null> {
    await jitter();
    return this.#entries.get(key) ?? null;
  }

  async writeText(key: string, content: string): Promise<void> {
    await jitter();
    this.#entries.set(key, content);
  }

  async exists(key: string): Promise<boolean> {
    await jitter();
    return this.#entries.has(key);
  }
}

test("KeyedMutex serializes tasks that share a key and keeps distinct keys independent", async () => {
  const mutex = new KeyedMutex();
  const order: number[] = [];
  await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      mutex.run("shared", async () => {
        order.push(index);
        await jitter();
      }),
    ),
  );
  assert.deepEqual(order, [0, 1, 2, 3, 4]);

  let running = 0;
  let peak = 0;
  await Promise.all([
    mutex.run("a", async () => {
      running += 1;
      peak = Math.max(peak, running);
      await jitter();
      running -= 1;
    }),
    mutex.run("b", async () => {
      running += 1;
      peak = Math.max(peak, running);
      await jitter();
      running -= 1;
    }),
  ]);
  assert.equal(peak, 2);
});

test("MediaDeskRuntime serializes 20 concurrent createDraft writes against jittered storage", async () => {
  const runtime = new MediaDeskRuntime({ storage: new JitteredMemoryStorage() });
  const created = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      runtime.createDraft({ title: `草稿${index}`, markdown: `正文${index}` }),
    ),
  );
  assert.equal(created.length, 20);
  assert.equal(new Set(created.map((draft) => draft.id)).size, 20);
  const drafts = await runtime.listDrafts();
  assert.equal(drafts.length, 20, "every concurrent createDraft must survive");
  assert.deepEqual(
    new Set(drafts.map((draft) => draft.id)),
    new Set(created.map((draft) => draft.id)),
  );
});

test("concurrent saveDraft, createDraft, and startSubagent preserve every record", async () => {
  const runtime = new MediaDeskRuntime({ storage: new JitteredMemoryStorage() });
  runtime.subagents.register("echo", async (input) => input);
  const seed = await runtime.createDraft({ title: "种子", markdown: "初始正文" });

  const [saved, created, subagent] = await Promise.all([
    runtime.saveDraft(seed.id, { markdown: "更新后的正文" }),
    runtime.createDraft({ title: "并发草稿", markdown: "并发正文" }),
    runtime.startSubagent("echo", { ok: true }),
  ]);
  await runtime.close();

  const drafts = await runtime.listDrafts();
  assert.equal(drafts.length, 2);
  const savedDraft = drafts.find((draft) => draft.id === seed.id);
  assert.ok(savedDraft);
  assert.equal(savedDraft!.markdown, "更新后的正文");
  assert.equal(savedDraft!.updatedAt, saved.updatedAt);
  assert.ok(drafts.some((draft) => draft.id === created.id));

  const subagents = await runtime.listSubagents();
  assert.equal(subagents.length, 1);
  assert.equal(subagents[0]!.id, subagent.id);
});

test("studio:push-drafts returns copy_required for X without invoking the transport", async () => {
  const harness = await makeStudioHarness();
  const data = expectOk<{
    platform: string;
    status: string;
    mode: string;
    autoPublish: boolean;
  }>(
    await harness.handlers["studio:push-drafts"]({
      draftId: harness.draftId,
      platform: "x",
    }),
  );
  assert.equal(data.platform, "x");
  assert.equal(data.status, "copy_required");
  assert.equal(data.mode, "drafts");
  assert.equal(data.autoPublish, false);
  assert.equal(harness.pushes.length, 0);
});

test("studio:push-drafts still enforces guardrail for X", async () => {
  const harness = await makeStudioHarness({ draftMarkdown: "加微信 领取福利" });
  const result = await harness.handlers["studio:push-drafts"]({
    draftId: harness.draftId,
    platform: "x",
  });
  const error = expectError(result);
  assert.equal(error.code, "GUARDRAIL_BLOCKED");
  assert.equal(harness.pushes.length, 0);
});

interface PushHarness {
  baseUrl: string;
  runtime: MediaDeskRuntime;
  pushes: DraftPushInput[];
}

async function startCompanionPush(
  t: TestContext,
  options: { transport?: boolean } = {},
): Promise<PushHarness> {
  const pushes: DraftPushInput[] = [];
  const draftTransport: DraftPushTransport | undefined =
    options.transport === false
      ? undefined
      : {
          async pushToDraftBox(input) {
            pushes.push(input);
            return { remoteDraftId: "remote-42", url: "https://drafts.example.com/remote-42" };
          },
        };
  const runtime = new MediaDeskRuntime({
    storage: new MemoryStorageDriver(),
    draftTransport,
  });
  const server: http.Server = createMediaDeskServer({
    runtime: serverRuntime(runtime),
    host: "127.0.0.1",
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await runtime.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { baseUrl: `http://127.0.0.1:${address.port}`, runtime, pushes };
}

function postPush(baseUrl: string, draftId: string, body?: unknown): Promise<Response> {
  return fetch(`${baseUrl}/v1/drafts/${encodeURIComponent(draftId)}/push`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test("Companion /v1/drafts/:id/push invokes the real platform transport", async (t) => {
  const harness = await startCompanionPush(t);
  const draft = await harness.runtime.createDraft({ title: "标题", markdown: "正文" });

  const res = await postPush(harness.baseUrl, draft.id, { platform: "wechat-mp" });
  assert.equal(res.status, 200);
  const body = (await res.json()) as {
    item: { platform: string; remoteDraftId?: string; status: string; pushMode?: string };
  };
  assert.equal(body.item.platform, "wechat-mp");
  assert.equal(body.item.remoteDraftId, "remote-42");
  assert.equal(body.item.status, "pushed");
  assert.equal(body.item.pushMode, "drafts");
  assert.equal(harness.pushes.length, 1);
  assert.equal(harness.pushes[0]!.platform, "wechat-mp");
});

test("Companion /v1/drafts/:id/push rejects X with copy_required", async (t) => {
  const harness = await startCompanionPush(t);
  const draft = await harness.runtime.createDraft({ title: "标题", markdown: "正文" });

  const res = await postPush(harness.baseUrl, draft.id, { platform: "x" });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "copy_required" });
  assert.equal(harness.pushes.length, 0);
});

test("Companion /v1/drafts/:id/push rejects an unknown platform with unsupported_platform", async (t) => {
  const harness = await startCompanionPush(t);
  const draft = await harness.runtime.createDraft({ title: "标题", markdown: "正文" });

  const res = await postPush(harness.baseUrl, draft.id, { platform: "invalid-platform" });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: "unsupported_platform" });
  assert.equal(harness.pushes.length, 0);
});

test("Companion /v1/drafts/:id/push returns draft_not_found for a missing draft", async (t) => {
  const harness = await startCompanionPush(t);
  const res = await postPush(harness.baseUrl, "draft_missing", { platform: "wechat-mp" });
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: "draft_not_found" });
  assert.equal(harness.pushes.length, 0);
});

test("Companion /v1/drafts/:id/push keeps legacy empty-body calls working without transport", async (t) => {
  const harness = await startCompanionPush(t, { transport: false });
  const draft = await harness.runtime.createDraft({ title: "标题", markdown: "正文" });

  const res = await postPush(harness.baseUrl, draft.id);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { item: { status: string } };
  assert.equal(body.item.status, "pushed");
});
