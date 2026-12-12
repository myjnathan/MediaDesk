import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { MonidOptions, ViralDataset } from "../packages/core/src/viral-topics/index.ts";
import { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";
import { MediaLibrary } from "../packages/core/src/media/media-library.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import { createViralTopicsHandlers } from "../apps/desktop/src/main/ipc-viral-topics.ts";
import { readViralState, VIRAL_STATE_FILE } from "../apps/desktop/src/main/viral-topics-state.ts";
import { expectOk } from "./helpers/ipc-base-harness.ts";

const PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

type FetchImpl = NonNullable<MonidOptions["fetchImpl"]>;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function runBody(output: unknown): Response {
  return jsonResponse({ id: "run_1", status: "completed", output });
}

function fetchFrom(handler: () => Response | Promise<Response>): FetchImpl {
  return (async () => handler()) as unknown as FetchImpl;
}

test("IPC keeps the Monid key only in the vault and persists a key-free state", async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "viral-ipc-"));
  const mediaRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "viral-media-"));
  t.after(async () => {
    await fsp.rm(dataDir, { recursive: true, force: true });
    await fsp.rm(mediaRoot, { recursive: true, force: true });
  });
  const vault = new LocalCredentialVault("viral-ipc-passphrase");
  const library = new MediaLibrary({ storage: new MemoryStorageDriver(), rootDir: mediaRoot });
  const deps = { vault, dataDir, mediaLibrary: library, now: () => new Date("2026-12-12T00:00:00Z") } as unknown as DesktopIpcDependencies;
  const fetchImpl = fetchFrom(() => runBody({ data: [{ b64_json: PNG_DATA_URL }] }));
  const handlers = createViralTopicsHandlers(deps, { fetchImpl, sleep: async () => {} });

  const before = expectOk<{ keyConfigured: boolean }>(await handlers["viral:get-state"](undefined));
  assert.equal(before.keyConfigured, false);

  const saved = expectOk<{ keyPreview: string }>(await handlers["viral:set-key"]({ apiKey: "sk-test-123456" }));
  assert.equal(saved.keyPreview, "sk-t****");
  assert.equal(vault.getSecret("monid_api_key"), "sk-test-123456");

  const demo = expectOk<{ state: { topics: unknown[]; dataset: ViralDataset; source: string; keyPreview: string; keyConfigured: boolean } }>(
    await handlers["viral:load-demo"](undefined),
  );
  const state = demo.state;
  assert.equal(state.topics.length, 10);
  assert.equal(state.dataset.videos.length, 36);
  assert.equal(state.source, "demo");
  assert.equal(state.keyConfigured, true);
  assert.equal(state.keyPreview, "sk-t****");

  const raw = await fsp.readFile(path.join(dataDir, VIRAL_STATE_FILE), "utf8");
  assert.equal(raw.includes("sk-test-123456"), false);
  assert.equal(raw.toLowerCase().includes("apikey"), false);
  const persisted = await readViralState(dataDir);
  assert.equal(persisted.topics.length, 10);

  const cover = expectOk<{ size: string; provider: string; assetId: string }>(
    await handlers["viral:generate-cover"]({ topicIndex: 0 }),
  );
  assert.equal(cover.size, "9:16");
  assert.equal(cover.provider, "monid-openai");
  assert.ok(cover.assetId.length > 0);
});

test("IPC synthesize uses BYOK when no Monid key is stored", async (t) => {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), "viral-byok-"));
  t.after(async () => {
    await fsp.rm(dataDir, { recursive: true, force: true });
  });
  const vault = new LocalCredentialVault("viral-byok-passphrase");
  vault.setSecret("llm:apiKey", "byok-key");
  vault.setSecret("llm:config", JSON.stringify({ model: "test-model", temperature: 0.1 }));
  const llmClient = { complete: async () => JSON.stringify([{ title: "BYOK topic", why: "w", format: "f" }]) };
  const deps = { vault, dataDir, llmClient } as unknown as DesktopIpcDependencies;
  const handlers = createViralTopicsHandlers(deps);
  await handlers["viral:load-demo"](undefined);
  const result = expectOk<{ provider: string; state: { topics: { title: string }[]; form: { me: string } } }>(
    await handlers["viral:synthesize"]({ me: "测试定位" }),
  );
  assert.equal(result.provider, "byok");
  assert.equal(result.state.topics[0]?.title, "BYOK topic");
  assert.equal(result.state.form.me, "测试定位");

  vault.setSecret("monid_api_key", "sk-live");
  const fetchImpl = fetchFrom(() => runBody({ text: "not json" }));
  const failing = createViralTopicsHandlers(deps, { fetchImpl, sleep: async () => {} });
  const fallback = expectOk<{ provider: string }>(await failing["viral:synthesize"]({}));
  assert.equal(fallback.provider, "byok");
});
