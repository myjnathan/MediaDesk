import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DshRuntimeSupervisor,
  buildDshRuntimeEnvironment,
  type DshRuntimeLaunchOptions,
} from "../packages/core/src/agent-host/dsh-runtime-supervisor.ts";

const fixtureSource = [
  'import fs from "node:fs";',
  'let buffered = "";',
  'const mode = process.env.FIXTURE_MODE ?? "graceful";',
  'if (mode === "env") fs.writeFileSync(process.env.FIXTURE_ENV_PROOF, JSON.stringify(process.env));',
  'function send(value) { process.stdout.write(JSON.stringify(value) + "\\n"); }',
  'function result(id, value) { send({ jsonrpc: "2.0", id, result: value }); }',
  'process.stdin.on("data", (chunk) => {',
  '  buffered += chunk.toString("utf8");',
  '  const lines = buffered.split("\\n"); buffered = lines.pop() ?? "";',
  '  for (const line of lines) {',
  '    if (!line) continue; const msg = JSON.parse(line);',
  '    if (msg.method === "initialize") result(msg.id, { serverInfo: { name: "fixture-sdk", version: "1" } });',
  '    else if (msg.method === "echo") { send({ jsonrpc: "2.0", method: "fixture/echo", params: msg.params }); result(msg.id, msg.params); }',
  '    else if (msg.method === "ask") { send({ jsonrpc: "2.0", id: "srv-1", method: "approval/request", params: { sessionId: "s" } }); result(msg.id, { sent: true }); }',
  '    else if (msg.id === "srv-1") fs.appendFileSync(process.env.FIXTURE_ENV_PROOF + ".reply", JSON.stringify(msg));',
  '    else if (msg.method === "slow") { /* deliberately never answer */ }',
  '    else if (msg.method === "crash") process.exit(9);',
  '    else if (msg.method === "shutdown") { if (mode === "hang") continue; result(msg.id, {}); setTimeout(() => process.exit(mode === "bad-exit" ? 7 : 0), 15); }',
  '  }',
  '});',
  'process.stdout.write("not-json diagnostic line\\n");',
].join("\n");

type FixtureOptions = { mode?: string; requestTimeoutMs?: number; shutdownTimeoutMs?: number };

async function fixture(t: test.TestContext, options: FixtureOptions = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "md-dsh-supervisor-"));
  const entryPath = path.join(root, "fixture-sdk.mjs");
  const runtimeHome = path.join(root, "isolated-home");
  const workDir = path.join(root, "isolated-work");
  const envProof = path.join(root, "child-env.json");
  await writeFile(entryPath, fixtureSource, "utf8");
  const notifications: Array<{ method: string; params: unknown }> = [];
  const launch: DshRuntimeLaunchOptions = {
    nodePath: process.execPath,
    entryPath,
    runtimeHome,
    cwd: workDir,
    initialize: { cwd: workDir, provider: "fixture-provider", model: "fixture-chat", maxTokens: 256 },
    explicitEnv: { FIXTURE_MODE: options.mode ?? "graceful", FIXTURE_ENV_PROOF: envProof, FIXTURE_API_KEY: "only-fixture" },
    requestTimeoutMs: options.requestTimeoutMs ?? 1_000,
    shutdownTimeoutMs: options.shutdownTimeoutMs ?? 1_000,
    onNotification: (method, params) => { notifications.push({ method, params }); },
  };
  let supervisor: DshRuntimeSupervisor | null = new DshRuntimeSupervisor(launch);
  t.after(async () => {
    if (supervisor) await supervisor.shutdown(50).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  });
  return { root, entryPath, runtimeHome, workDir, envProof, notifications, launch, get supervisor() { return supervisor!; }, replace(next: DshRuntimeSupervisor) { supervisor = next; } };
}

test("child environment strips inherited provider secrets and isolates all user state", () => {
  const env = buildDshRuntimeEnvironment({
    runtimeHome: "/isolated/runtime",
    baseEnv: { PATH: "/usr/bin", HOME: "/real/home", DEEPSEEK_API_KEY: "real-a", OPENAI_API_KEY: "real-b", SOME_TOKEN: "real-c", LANG: "zh_CN.UTF-8" },
    explicitEnv: { FIXTURE_API_KEY: "explicit-fixture", HOME: "/real/home", DSH_HOME: "/real/dsh" },
  });
  assert.equal(env.PATH, "/usr/bin");
  assert.equal(env.HOME, "/isolated/runtime");
  assert.equal(env.DSH_HOME, "/isolated/runtime");
  assert.equal(env.XDG_CONFIG_HOME, "/isolated/runtime/.config");
  assert.equal(env.DSH_TELEMETRY_MODE, "DISABLED");
  assert.equal(env.FIXTURE_API_KEY, "explicit-fixture");
  assert.equal(env.DEEPSEEK_API_KEY, undefined);
  assert.equal(env.OPENAI_API_KEY, undefined);
  assert.equal(env.SOME_TOKEN, undefined);
  assert.equal(env.LANG, "zh_CN.UTF-8");
});

test("initialize, outbound requests and notifications share official newline JSON-RPC framing", async (t) => {
  const f = await fixture(t, { mode: "env" });
  const initialized = await f.supervisor.start();
  assert.deepEqual(initialized, { serverInfo: { name: "fixture-sdk", version: "1" } });
  assert.equal(f.supervisor.state, "ready");
  assert.deepEqual(await f.supervisor.request("echo", { value: 42 }), { value: 42 });
  assert.deepEqual(f.notifications, [{ method: "fixture/echo", params: { value: 42 } }]);
  const childEnv = JSON.parse(await readFile(f.envProof, "utf8"));
  assert.equal(childEnv.HOME, f.runtimeHome);
  assert.ok(childEnv.PATH.split(path.delimiter)[0].startsWith(path.dirname(process.execPath)));
});

test("request timeout rejects only that request and graceful shutdown drains to exit 0", async (t) => {
  const f = await fixture(t, { requestTimeoutMs: 80 });
  await f.supervisor.start();
  await assert.rejects(() => f.supervisor.request("slow"), { code: "DSH_REQUEST_TIMEOUT" });
  assert.deepEqual(await f.supervisor.request("echo", { stillAlive: true }), { stillAlive: true });
  assert.equal(await f.supervisor.shutdown(), await f.supervisor.shutdown());
  assert.equal(f.supervisor.state, "exited");
  assert.deepEqual(await f.supervisor.shutdown(), { code: 0, signal: null, graceful: true });
});

test("unexpected runtime death rejects pending work, exposes non-graceful exit and refuses later requests", async (t) => {
  const f = await fixture(t);
  await f.supervisor.start();
  await assert.rejects(() => f.supervisor.request("crash"), { code: "DSH_RUNTIME_EXITED" });
  assert.deepEqual(await f.supervisor.shutdown(), { code: 9, signal: null, graceful: false });
  await assert.rejects(() => f.supervisor.request("echo", {}), { code: "DSH_RUNTIME_NOT_READY" });
});

test("shutdown escalates a runtime that ignores the protocol request and never reports false grace", async (t) => {
  const f = await fixture(t, { mode: "hang", shutdownTimeoutMs: 70 });
  await f.supervisor.start();
  const outcome = await f.supervisor.shutdown();
  assert.equal(outcome.graceful, false);
  assert.notEqual(outcome.code, 0);
  assert.equal(f.supervisor.state, "exited");
});

test("a nonzero runtime exit during otherwise acknowledged shutdown is not graceful", async (t) => {
  const f = await fixture(t, { mode: "bad-exit" });
  await f.supervisor.start();
  assert.deepEqual(await f.supervisor.shutdown(), { code: 7, signal: null, graceful: false });
});

test("server approval requests fail closed when no host approval channel is attached", async (t) => {
  const f = await fixture(t);
  await f.supervisor.start();
  assert.deepEqual(await f.supervisor.request("ask"), { sent: true });
  let reply = "";
  for (let attempt = 0; attempt < 20 && !reply; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    reply = await readFile(f.envProof + ".reply", "utf8").catch(() => "");
  }
  assert.deepEqual(JSON.parse(reply), { jsonrpc: "2.0", id: "srv-1", result: { outcome: "rejected" } });
  const outcome = await f.supervisor.shutdown();
  assert.equal(outcome.graceful, true);
});
