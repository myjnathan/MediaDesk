import test from "node:test";
import assert from "node:assert/strict";
import { dshChatHandlers } from "../apps/desktop/src/main/handlers-dsh-chat.ts";
import { isBridgeEventChannel } from "../apps/desktop/src/shared/bridge-events.ts";

function fakeService() {
  const sent: string[] = [];
  const snapshot = { phase: "ready" as const, sessionId: "session-fixture", messages: [], error: null, activity: null, confirmation: null };
  return {
    sent,
    service: { snapshot: () => snapshot, send: async (text: string) => { sent.push(text); return true as const; } },
  };
}

test("renderer can only subscribe to named host event channels", () => {
  assert.equal(isBridgeEventChannel("workspace-interrupted"), true);
  assert.equal(isBridgeEventChannel("dsh-chat:snapshot"), true);
  assert.equal(isBridgeEventChannel("dsh:arbitrary"), false);
  assert.equal(isBridgeEventChannel("__proto__"), false);
  assert.equal(isBridgeEventChannel(7), false);
});

test("dsh:chat status and send are narrow operations on the injected main-process service", async () => {
  const fixture = fakeService();
  const handler = dshChatHandlers(fixture.service)["dsh:chat"]!;
  const status = await handler({ op: "status" });
  assert.equal(status.ok, true);
  if (status.ok) assert.deepEqual(status.data, { available: true, snapshot: fixture.service.snapshot() });
  const sent = await handler({ op: "send", text: "你好" });
  assert.deepEqual(sent, { ok: true, data: true });
  assert.deepEqual(fixture.sent, ["你好"]);
});

test("missing runtime, malformed payloads, busy service and privileged operations fail without invoking send", async () => {
  const missing = dshChatHandlers(null)["dsh:chat"]!;
  const status = await missing({ op: "status" });
  assert.deepEqual(status, { ok: true, data: { available: false, snapshot: null } });
  const unavailable = await missing({ op: "send", text: "hello" });
  assert.equal(unavailable.ok, false);
  if (!unavailable.ok) assert.equal(unavailable.error.code, "DSH_UNAVAILABLE");

  const fixture = fakeService();
  const handler = dshChatHandlers(fixture.service)["dsh:chat"]!;
  for (const payload of [null, {}, { op: "shutdown" }, { op: "rpc", method: "session/prompt" }, { op: "send", text: 7 }, { op: "send", text: "   " }, { op: "send", text: "x".repeat(16_001) }]) {
    const result = await handler(payload);
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.error.code, "INVALID_PAYLOAD");
  }
  assert.deepEqual(fixture.sent, []);

  const busy = dshChatHandlers({ ...fixture.service, send: async () => { throw Object.assign(new Error("busy"), { code: "DSH_CHAT_BUSY" }); } })["dsh:chat"]!;
  const rejected = await busy({ op: "send", text: "hello" });
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.error.code, "REQUEST_CONFLICT");
});

test("renderer confirmation reaches only the injected host-authoritative action coordinator", async () => {
  const fixture = fakeService();
  const calls: string[] = [];
  let used = false;
  const actions = {
    confirm: async (actionId: string) => {
      calls.push(`confirm:${actionId}`);
      if (used) return { ok: false as const, code: "CONFIRMATION_NOT_AVAILABLE", message: "确认已失效，请重新发起。" };
      used = true;
      return { ok: true as const, notice: "已暂停后台委托「隔离委托」。", delegate: { id: "delegate-real", status: "paused" } };
    },
    dismiss: (actionId: string) => { calls.push(`dismiss:${actionId}`); return actionId === "action-dismiss"; },
  };
  const handler = dshChatHandlers(fixture.service, actions)["dsh:chat"]!;
  assert.deepEqual(await handler({ op: "confirm", actionId: "action-real" }), {
    ok: true, data: { notice: "已暂停后台委托「隔离委托」。", delegate: { id: "delegate-real", status: "paused" } },
  });
  const replay = await handler({ op: "confirm", actionId: "action-real" });
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.error.code, "REQUEST_CONFLICT");
  assert.deepEqual(await handler({ op: "dismiss", actionId: "action-dismiss" }), { ok: true, data: true });
  assert.equal((await handler({ op: "confirm" })).ok, false);
  assert.deepEqual(fixture.sent, [], "confirm/dismiss never fabricate chat text");
  assert.deepEqual(calls, ["confirm:action-real", "confirm:action-real", "dismiss:action-dismiss"]);
  const withoutActions = dshChatHandlers(fixture.service)["dsh:chat"]!;
  const unavailable = await withoutActions({ op: "confirm", actionId: "action-real" });
  assert.equal(unavailable.ok, false);
  if (!unavailable.ok) assert.equal(unavailable.error.code, "DSH_UNAVAILABLE");
});

test("renderer stop reaches only the injected host turn canceller and maps unavailable/closed failures", async () => {
  const fixture = fakeService();
  let calls = 0;
  const available = dshChatHandlers({
    ...fixture.service,
    cancel: async () => { calls += 1; return calls === 1; },
  })["dsh:chat"]!;
  assert.deepEqual(await available({ op: "cancel" }), { ok: true, data: true });
  assert.deepEqual(await available({ op: "cancel" }), { ok: true, data: false });
  assert.equal(calls, 2);
  const closed = dshChatHandlers({
    ...fixture.service,
    cancel: async () => { throw Object.assign(new Error("closed"), { code: "DSH_CHAT_CLOSED" }); },
  })["dsh:chat"]!;
  const rejected = await closed({ op: "cancel" });
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.error.code, "DSH_UNAVAILABLE");
  const missing = await dshChatHandlers(fixture.service)["dsh:chat"]!({ op: "cancel" });
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.error.code, "DSH_UNAVAILABLE");
  assert.deepEqual(fixture.sent, []);
});
