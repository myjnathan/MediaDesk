import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type http from "node:http";
import test, { type TestContext } from "node:test";
import {
  createMediaDeskServer,
  hashPairToken,
  type MediaDeskServerRuntime,
  type RemoteDraftRewrite,
} from "../packages/server/src/index.ts";
import type {
  RemoteBriefing,
  RemoteDraft,
} from "../packages/core/src/contracts/remote-api.ts";

const NOW = "2026-12-07T08:00:00.000Z";
const PAIR_TOKEN = "pwa-pair-token-sentinel-42d91c";
const DRAFT: RemoteDraft = {
  id: "draft_1",
  title: "草稿",
  markdown: "# 草稿",
  status: "draft",
  source: "notion",
  createdAt: NOW,
  updatedAt: NOW,
};

type RewriteMode = "ok" | "not_configured" | "failed" | "missing";

function fakeRuntime(
  mode: RewriteMode = "ok",
): MediaDeskServerRuntime & { instructions: string[] } {
  const instructions: string[] = [];
  return {
    instructions,
    listBriefings: async (): Promise<RemoteBriefing[]> => [],
    latestBriefing: async () => null,
    listDrafts: async () => [DRAFT],
    pushDraft: async (id: string) => ({ ...DRAFT, id, status: "pushed" as const }),
    rewriteDraft: async (id: string, instruction: string): Promise<RemoteDraftRewrite> => {
      instructions.push(`${id}:${instruction}`);
      if (mode === "not_configured") {
        throw Object.assign(new Error("no engine"), { code: "rewrite_not_configured" });
      }
      if (mode === "failed") {
        throw Object.assign(new Error("engine failed"), { code: "rewrite_failed" });
      }
      if (mode === "missing") {
        throw Object.assign(new Error("missing draft"), { code: "draft_not_found" });
      }
      return {
        item: { ...DRAFT, id, markdown: "# 已改写", updatedAt: NOW },
        previousMarkdown: DRAFT.markdown,
      };
    },
    listSubagents: async () => [],
    startSubagent: async (type: string) => ({
      id: "sub_1",
      type,
      state: "queued" as const,
      createdAt: NOW,
    }),
    syncPlatforms: async (platforms?: string[]) =>
      (platforms ?? []).map((platform) => ({ platform })),
  };
}

async function startServer(
  t: TestContext,
  options: { runtime?: ReturnType<typeof fakeRuntime>; pwaDir?: string | null } = {},
): Promise<{ baseUrl: string; runtime: ReturnType<typeof fakeRuntime> }> {
  const runtime = options.runtime ?? fakeRuntime();
  const server: http.Server = createMediaDeskServer({
    runtime,
    host: "127.0.0.1",
    pairing: { enabled: true, token: PAIR_TOKEN },
    ...(options.pwaDir !== undefined ? { pwaDir: options.pwaDir } : {}),
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { baseUrl: `http://127.0.0.1:${address.port}`, runtime };
}

async function makePwaDir(t: TestContext): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-pwa-"));
  t.after(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });
  await fs.writeFile(path.join(dir, "index.html"), "<!doctype html><title>PWA</title>");
  await fs.writeFile(path.join(dir, "app.js"), "console.log('pwa');");
  await fs.writeFile(path.join(dir, "manifest.webmanifest"), "{\"name\":\"PWA\"}");
  await fs.writeFile(path.join(dir, "sw.js"), "self.addEventListener('install', () => {});");
  await fs.mkdir(path.join(dir, "icons"));
  await fs.writeFile(path.join(dir, "icons/icon.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>");
  return dir;
}

const auth = { Authorization: `Bearer ${PAIR_TOKEN}`, "Content-Type": "application/json" };

test("the PWA shell is served unauthenticated with correct content types", async (t) => {
  const pwaDir = await makePwaDir(t);
  const { baseUrl } = await startServer(t, { pwaDir });

  const root = await fetch(`${baseUrl}/`);
  assert.equal(root.status, 200);
  assert.match(root.headers.get("content-type") ?? "", /text\/html/);
  assert.equal(root.headers.get("cache-control"), "no-store");
  assert.match(await root.text(), /<title>PWA<\/title>/);

  const script = await fetch(`${baseUrl}/app.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /javascript/);
  assert.match(script.headers.get("cache-control") ?? "", /max-age/);

  const manifest = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get("content-type") ?? "", /manifest\+json/);

  const serviceWorker = await fetch(`${baseUrl}/sw.js`);
  assert.equal(serviceWorker.status, 200);
  assert.equal(serviceWorker.headers.get("cache-control"), "no-store");

  const icon = await fetch(`${baseUrl}/icons/icon.svg`);
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get("content-type") ?? "", /svg/);
});

test("static serving refuses traversal and unknown extensions", async (t) => {
  const pwaDir = await makePwaDir(t);
  const { baseUrl } = await startServer(t, { pwaDir });

  const traversal = await fetch(`${baseUrl}/..%2F..%2Fpackage.json`);
  assert.equal(traversal.status, 404);
  assert.equal(((await traversal.json()) as { error: string }).error, "not_found");

  const nested = await fetch(`${baseUrl}/icons/..%2F..%2Fapp.js`);
  assert.equal(nested.status, 404);

  const wrongExtension = await fetch(`${baseUrl}/secrets.txt`);
  assert.equal(wrongExtension.status, 404);

  const api = await fetch(`${baseUrl}/v1/briefings`);
  assert.equal(api.status, 401);
});

test("the PWA shell respects pwaDir:null so no files are exposed", async (t) => {
  const { baseUrl } = await startServer(t, { pwaDir: null });
  const root = await fetch(`${baseUrl}/`);
  assert.equal(root.status, 401);
  const bot = await fetch(`${baseUrl}/`);
  assert.equal(bot.status, 401);
});

test("remote rewrite requires auth, validates its instruction and updates the draft", async (t) => {
  const { baseUrl, runtime } = await startServer(t);

  const unauth = await fetch(`${baseUrl}/v1/drafts/${DRAFT.id}/rewrite`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ instruction: "更口语化" }),
  });
  assert.equal(unauth.status, 401);

  const missing = await fetch(`${baseUrl}/v1/drafts/${DRAFT.id}/rewrite`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ instruction: "   " }),
  });
  assert.equal(missing.status, 400);

  const tooLong = await fetch(`${baseUrl}/v1/drafts/${DRAFT.id}/rewrite`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ instruction: "a".repeat(4001) }),
  });
  assert.equal(tooLong.status, 400);
  assert.deepEqual(runtime.instructions, []);

  const ok = await fetch(`${baseUrl}/v1/drafts/${DRAFT.id}/rewrite`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ instruction: "更口语化" }),
  });
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as RemoteDraftRewrite;
  assert.equal(body.item.markdown, "# 已改写");
  assert.equal(body.previousMarkdown, DRAFT.markdown);
  assert.deepEqual(runtime.instructions, [`${DRAFT.id}:更口语化`]);

  const badJson = await fetch(`${baseUrl}/v1/drafts/${DRAFT.id}/rewrite`, {
    method: "POST",
    headers: auth,
    body: "{",
  });
  assert.equal(badJson.status, 400);
});

test("remote rewrite maps draft, config and engine failures to structured statuses", async (t) => {
  const missing = await startServer(t, { runtime: fakeRuntime("missing") });
  const missingRes = await fetch(`${missing.baseUrl}/v1/drafts/nope/rewrite`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ instruction: "改写" }),
  });
  assert.equal(missingRes.status, 404);
  assert.equal(((await missingRes.json()) as { error: string }).error, "draft_not_found");

  const unconfigured = await startServer(t, { runtime: fakeRuntime("not_configured") });
  const unconfiguredRes = await fetch(`${unconfigured.baseUrl}/v1/drafts/${DRAFT.id}/rewrite`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ instruction: "改写" }),
  });
  assert.equal(unconfiguredRes.status, 501);

  const failed = await startServer(t, { runtime: fakeRuntime("failed") });
  const failedRes = await fetch(`${failed.baseUrl}/v1/drafts/${DRAFT.id}/rewrite`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ instruction: "改写" }),
  });
  assert.equal(failedRes.status, 502);

  const tokenHash = hashPairToken(PAIR_TOKEN);
  assert.equal(tokenHash.length, 64);
});
