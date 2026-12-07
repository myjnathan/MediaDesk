import assert from "node:assert/strict";
import crypto from "node:crypto";
import type http from "node:http";
import test, { type TestContext } from "node:test";
import {
  assertSafeBinding,
  createMediaDeskServer,
  hashPairToken,
  type MediaDeskServerRuntime,
} from "../packages/server/src/index.ts";
import {
  MediaDeskIosClient,
  MobileClientError,
} from "../apps/mobile-ios/src/client.ts";
import type {
  RemoteBriefing,
  RemoteDraft,
  RemoteSubagent,
} from "../packages/core/src/contracts/remote-api.ts";

const NOW = "2026-12-06T12:00:00.000Z";
const PAIR_TOKEN = "pair-token-sentinel-42d91c";
const WRONG_TOKEN = "wrong-pair-token-sentinel-999";

const briefing: RemoteBriefing = {
  id: "brief_1",
  generatedAt: NOW,
  summary: "今日简报",
  model: "gpt-test",
  sourceCount: 2,
  status: "generated",
};

const draft: RemoteDraft = {
  id: "draft_1",
  title: "草稿",
  markdown: "# 草稿",
  status: "draft",
  source: "notion",
  createdAt: NOW,
  updatedAt: NOW,
};

function fakeRuntime(): MediaDeskServerRuntime & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    listBriefings: async () => [briefing],
    latestBriefing: async () => briefing,
    listDrafts: async () => [draft],
    pushDraft: async (id: string) => {
      calls.push(`push:${id}`);
      return { ...draft, id, status: "pushed" as const, updatedAt: NOW };
    },
    rewriteDraft: async (id: string, instruction: string) => {
      calls.push(`rewrite:${id}:${instruction}`);
      return {
        item: { ...draft, id, markdown: `# ${instruction}`, updatedAt: NOW },
        previousMarkdown: draft.markdown,
      };
    },
    listSubagents: async (): Promise<RemoteSubagent[]> => [
      { id: "sub_0", type: "compliance", state: "succeeded", createdAt: NOW },
    ],
    startSubagent: async (type: string, input: unknown) => {
      calls.push(`subagent:${type}:${JSON.stringify(input)}`);
      return { id: "sub_1", type, state: "queued", createdAt: NOW };
    },
    syncPlatforms: async (platforms?: string[]) => {
      calls.push(`sync:${(platforms ?? []).join(",")}`);
      return (platforms ?? []).map((platform) => ({ platform }));
    },
  };
}

async function startServer(
  t: TestContext,
  options: {
    token?: string;
    tokenSha256?: string;
    pairingEnabled?: boolean;
    runtime?: MediaDeskServerRuntime & { calls: string[] };
    host?: string;
  } = {},
): Promise<{ server: http.Server; baseUrl: string; runtime: MediaDeskServerRuntime & { calls: string[] } }> {
  const runtime = options.runtime ?? fakeRuntime();
  const server = createMediaDeskServer({
    runtime,
    host: options.host ?? "127.0.0.1",
    pairing:
      options.pairingEnabled === false
        ? { enabled: false }
        : {
            enabled: true,
            token: options.tokenSha256 ? undefined : (options.token ?? PAIR_TOKEN),
            tokenSha256: options.tokenSha256,
          },
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { server, baseUrl: `http://127.0.0.1:${address.port}`, runtime };
}

async function readJson(res: Response): Promise<{ text: string; body: Record<string, unknown> }> {
  const text = await res.text();
  return { text, body: JSON.parse(text) as Record<string, unknown> };
}

test("hashPairToken stores only the SHA-256 hex digest", () => {
  assert.equal(
    hashPairToken(PAIR_TOKEN),
    crypto.createHash("sha256").update(PAIR_TOKEN).digest("hex"),
  );
});

test("pairing mode rejects missing or wrong tokens and serves briefings when paired", async (t) => {
  const { baseUrl, runtime } = await startServer(t);
  const auth = { "X-MediaDesk-Pair-Token": PAIR_TOKEN };

  const unauth = await fetch(`${baseUrl}/v1/briefings`);
  assert.equal(unauth.status, 401);
  assert.ok(!(await unauth.text()).includes(PAIR_TOKEN));

  const wrong = await fetch(`${baseUrl}/v1/briefings`, {
    headers: { "X-MediaDesk-Pair-Token": WRONG_TOKEN },
  });
  assert.equal(wrong.status, 401);
  assert.ok(!(await wrong.text()).includes(WRONG_TOKEN));

  const authorized = await fetch(`${baseUrl}/v1/briefings`, { headers: auth });
  assert.equal(authorized.status, 200);
  const listed = await readJson(authorized);
  assert.ok(!listed.text.includes(PAIR_TOKEN));
  assert.deepEqual(listed.body.items, [briefing]);

  const latest = await readJson(await fetch(`${baseUrl}/v1/briefings/latest`, { headers: auth }));
  assert.deepEqual(latest.body.item, briefing);

  const drafts = await readJson(await fetch(`${baseUrl}/v1/drafts`, { headers: auth }));
  assert.deepEqual(drafts.body.items, [draft]);

  const pushed = await readJson(
    await fetch(`${baseUrl}/v1/drafts/${draft.id}/push`, { method: "POST", headers: auth }),
  );
  assert.equal((pushed.body.item as RemoteDraft).status, "pushed");
  assert.deepEqual(runtime.calls, [`push:${draft.id}`]);

  const agents = await readJson(await fetch(`${baseUrl}/v1/subagents`, { headers: auth }));
  assert.equal((agents.body.items as RemoteSubagent[])[0].type, "compliance");

  const started = await fetch(`${baseUrl}/v1/subagents`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ type: "compliance", input: { draftId: draft.id } }),
  });
  assert.equal(started.status, 202);
  const startedBody = await readJson(started);
  assert.equal((startedBody.body.item as RemoteSubagent).type, "compliance");
  assert.ok(!startedBody.text.includes(PAIR_TOKEN));

  const synced = await readJson(
    await fetch(`${baseUrl}/v1/sync`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ platforms: ["x", "douyin"] }),
    }),
  );
  assert.deepEqual(synced.body.items, [{ platform: "x" }, { platform: "douyin" }]);
  assert.ok(runtime.calls.includes("sync:x,douyin"));
});

test("pairing accepts a precomputed token hash and health stays tokenless", async (t) => {
  const { baseUrl } = await startServer(t, { tokenSha256: hashPairToken(PAIR_TOKEN) });

  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);
  const healthBody = await readJson(health);
  assert.deepEqual(Object.keys(healthBody.body).sort(), ["mode", "ok"]);
  assert.equal(healthBody.body.mode, "paired");

  const res = await fetch(`${baseUrl}/v1/briefings`, {
    headers: { "X-MediaDesk-Pair-Token": PAIR_TOKEN },
  });
  assert.equal(res.status, 200);
});

test("local mode works without a pairing token but never binds LAN interfaces without pairing", async (t) => {
  const { baseUrl } = await startServer(t, { pairingEnabled: false });
  const local = await fetch(`${baseUrl}/v1/briefings`);
  assert.equal(local.status, 200);

  assert.throws(() => assertSafeBinding("0.0.0.0", { enabled: false }), /wildcard|0\.0\.0\.0/i);
  assert.throws(
    () => createMediaDeskServer({ runtime: fakeRuntime(), host: "0.0.0.0" }),
    /wildcard|0\.0\.0\.0/i,
  );
  // Pairing never relaxes the wildcard refusal: a paired companion still must not bind 0.0.0.0.
  assert.throws(
    () => assertSafeBinding("0.0.0.0", { enabled: true, token: PAIR_TOKEN }),
    /wildcard|0\.0\.0\.0/i,
  );
  assert.throws(
    () => createMediaDeskServer({ runtime: fakeRuntime(), host: "0.0.0.0", pairing: { enabled: true, token: PAIR_TOKEN } }),
    /wildcard|0\.0\.0\.0/i,
  );
  assert.throws(() => createMediaDeskServer({ runtime: fakeRuntime(), pairing: { enabled: true } }), /token/i);
});

test("server validates JSON bodies and unknown routes without leaking internals", async (t) => {
  const { baseUrl, runtime } = await startServer(t);
  const auth = { "X-MediaDesk-Pair-Token": PAIR_TOKEN, "Content-Type": "application/json" };

  const bad = await fetch(`${baseUrl}/v1/subagents`, {
    method: "POST",
    headers: auth,
    body: "{",
  });
  assert.equal(bad.status, 400);

  const missingType = await fetch(`${baseUrl}/v1/subagents`, {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ input: {} }),
  });
  assert.equal(missingType.status, 400);
  assert.deepEqual(runtime.calls, []);

  const unknown = await fetch(`${baseUrl}/v1/nope`, { headers: auth });
  assert.equal(unknown.status, 404);
  assert.ok(!(await unknown.text()).includes(PAIR_TOKEN));
});

test("iOS SDK connects, lists, pushes drafts, and triggers subagents", async (t) => {
  const { baseUrl } = await startServer(t);
  const client = new MediaDeskIosClient({ baseUrl, pairToken: PAIR_TOKEN });

  const briefings = await client.getBriefings();
  assert.deepEqual(briefings, [briefing]);
  assert.deepEqual(await client.getLatestBriefing(), briefing);

  const drafts = await client.listDrafts();
  assert.equal(drafts[0].id, draft.id);
  assert.equal((await client.pushDraft(draft.id)).status, "pushed");

  const subagents = await client.listSubagents();
  assert.equal(subagents[0].type, "compliance");
  const started = await client.startSubagent("compliance", { draftId: draft.id });
  assert.equal(started.type, "compliance");
  assert.equal(started.state, "queued");
});

test("iOS SDK maps auth failures and never leaks the pairing token", async (t) => {
  const { baseUrl } = await startServer(t);
  const client = new MediaDeskIosClient({ baseUrl, pairToken: WRONG_TOKEN });

  await assert.rejects(client.getBriefings(), (error: unknown) => {
    assert.ok(error instanceof MobileClientError);
    assert.equal(error.status, 401);
    assert.ok(!error.message.includes(WRONG_TOKEN));
    assert.ok(!error.message.includes(PAIR_TOKEN));
    return true;
  });

  assert.throws(() => new MediaDeskIosClient({ baseUrl: "ftp://example.test", pairToken: "x" }));
  assert.throws(
    () => new MediaDeskIosClient({ baseUrl: "http://user:pass@example.test", pairToken: "x" }),
  );
  assert.throws(() => new MediaDeskIosClient({ baseUrl: "http://127.0.0.1:1", pairToken: "  " }));
});
