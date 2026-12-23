import test from "node:test";
import assert from "node:assert/strict";
import { DshHostBridge } from "../apps/desktop/src/main/dsh-host-bridge.ts";

test("host bridge serves only an authenticated bounded read-only works projection on loopback", async (t) => {
  let calls = 0;
  const bridge = new DshHostBridge({
    recentWorks: async (limit) => {
      calls += 1;
      return [{ id: "work-real", goal: "真实作品目标", updatedAt: "2026-12-23T00:00:00.000Z", xhs: { title: "标题", revision: 2, approval: "approved" as const, cards: 3 }, x: { text: "正文", revision: 1, approval: "unapproved" as const, posts: 1 } }].slice(0, limit);
    },
    listDelegates: async (limit) => [
      { id: "delegate-real", draftId: "真实委托主题", platform: "xiaohongshu", status: "active", updatedAt: "2026-12-23T00:00:01.000Z" },
      { id: "delegate-extra", draftId: "不应超出限额", platform: "x", status: "paused", updatedAt: "2026-12-23T00:00:02.000Z" },
    ].slice(0, limit),
  });
  await bridge.ready();
  t.after(() => bridge.close());
  assert.ok(bridge.endpoint.startsWith("http://127.0.0.1:"));
  assert.ok(bridge.token.length >= 40);
  const response = await fetch(`${bridge.endpoint}/v1/works/recent`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${bridge.token}` }, body: JSON.stringify({ limit: 3 }),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(calls, 1);
  const delegates = await fetch(`${bridge.endpoint}/v1/delegates/list`, {
    method: "POST", headers: { authorization: `Bearer ${bridge.token}` }, body: JSON.stringify({ limit: 1 }),
  });
  assert.equal(delegates.status, 200);
  assert.deepEqual(await delegates.json(), { delegates: [{ id: "delegate-real", draftId: "真实委托主题", platform: "xiaohongshu", status: "active", updatedAt: "2026-12-23T00:00:01.000Z" }] });
  assert.equal((await fetch(`${bridge.endpoint}/v1/delegates/list`, { method: "POST", body: "{}" })).status, 401);
  assert.deepEqual(data, { works: [{ id: "work-real", goal: "真实作品目标", updatedAt: "2026-12-23T00:00:00.000Z", xhs: { title: "标题", revision: 2, approval: "approved", cards: 3 }, x: { text: "正文", revision: 1, approval: "unapproved", posts: 1 } }] });
  const unauthorized = await fetch(`${bridge.endpoint}/v1/works/recent`, { method: "POST", body: "{}" });
  assert.equal(unauthorized.status, 401);
  const forbidden = await fetch(`${bridge.endpoint}/v1/shell`, { method: "POST", headers: { authorization: `Bearer ${bridge.token}` }, body: "{}" });
  assert.equal(forbidden.status, 404);
  const bad = await fetch(`${bridge.endpoint}/v1/works/recent`, { method: "POST", headers: { authorization: `Bearer ${bridge.token}`, "content-type": "application/json" }, body: JSON.stringify({ limit: 500 }) });
  assert.equal(bad.status, 400);
  assert.equal(calls, 1);
});

test("closed host bridge rejects requests and cannot be reused", async () => {
  const bridge = new DshHostBridge({ recentWorks: async () => [] });
  await bridge.ready();
  const endpoint = bridge.endpoint;
  await bridge.close();
  await bridge.close();
  await assert.rejects(() => fetch(`${endpoint}/v1/works/recent`, { method: "POST", body: "{}" }));
});
