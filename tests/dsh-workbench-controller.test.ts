import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DshWorkbenchController, defaultGroupAlive } from "../apps/desktop/src/main/dsh-workbench-controller.ts";
import { PINNED_DSH_RUNTIME, type DshRuntimePaths } from "../apps/desktop/src/main/dsh-workbench-runtime.ts";

const secret = "fixture-token-1234567890";
class FakeChild extends EventEmitter {
  pid = 424242;
  exitCode: number | null = null;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  exit(code: number | null) { this.exitCode = code; this.emit("exit", code, null); }
}

async function fixture(t: { after(fn: () => Promise<void> | void): void }) {
  const base = await mkdtemp(path.join(os.tmpdir(), "md-workbench-unit-"));
  const root = path.join(base, "dsh");
  const runtime = path.join(root, "runtime");
  const node = path.join(runtime, "node/node_modules/node/bin/node");
  const entry = path.join(runtime, "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js");
  const policy = path.join(root, "policy.yml");
  const plugin = path.join(root, "plugin.mjs");
  const dataParent = path.join(base, "tmp");
  await mkdir(path.dirname(node), { recursive: true });
  await mkdir(path.dirname(entry), { recursive: true });
  await mkdir(dataParent);
  await writeFile(node, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  await chmod(node, 0o755);
  await writeFile(entry, "console.log('official fixture')\n");
  await writeFile(policy, "fixtures: []\n");
  await writeFile(plugin, "export {};\n");
  const bytes = (await stat(entry)).size;
  await writeFile(path.join(runtime, "manifest.json"), JSON.stringify({
    schemaVersion: 1, runtime: "official DeepSeek Harness SDK", package: "@deepseek-ai/dsh",
    version: PINNED_DSH_RUNTIME.dshVersion, license: "MIT", nodeVersion: PINNED_DSH_RUNTIME.nodeVersion,
    platform: process.platform, arch: process.arch, entry: "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js",
    node: "node/node_modules/node/bin/node", dshBytes: bytes,
  }));
  const paths: DshRuntimePaths = { nodePath: node, entryPath: entry, policyPath: policy, pluginPath: plugin };
  t.after(() => rm(base, { recursive: true, force: true }));
  return { root, paths, dataParent };
}

test("控制器隔离启动、入口只交付一次、报告无凭据、健康检查与退出目录清理", async (t) => {
  const f = await fixture(t);
  const child = new FakeChild();
  let spawned: { command: string; args: readonly string[]; env: NodeJS.ProcessEnv; cwd: string } | null = null;
  let alive = true;
  const fetches: string[] = [];
  const controller = new DshWorkbenchController({
    resourcesRoot: f.root, paths: f.paths, dataParent: f.dataParent, startupTimeoutMs: 1000, stopTimeoutMs: 200,
    spawn: ((command: string, args: readonly string[], options: { env: NodeJS.ProcessEnv; cwd: string }) => {
      spawned = { command, args, env: options.env, cwd: options.cwd };
      setImmediate(() => child.stderr.emit("data", Buffer.from(`ready at http://127.0.0.1:43123/?token=${secret}\n`)));
      return child;
    }) as never,
    killGroup: ((_pid: number, signal: NodeJS.Signals) => { assert.equal(signal, "SIGTERM"); alive = false; child.exit(0); }) as never,
    groupAlive: (() => alive) as never,
    fetch: (async (url: string) => { fetches.push(url); return new Response(null, { status: 302 }); }) as never,
  });
  const started = await controller.start();
  assert.equal(started.ok, true);
  assert.equal(started.ok && started.view.state, "ready");
  assert.equal(started.ok && started.view.origin, "http://127.0.0.1:43123");
  assert.equal(started.ok && started.view.version, "0.3.0-rc.4");
  const publicView = JSON.stringify(started);
  assert.equal(publicView.includes(secret), false);
  assert.equal(publicView.includes("token="), false);
  assert.equal(publicView.includes("md-workbench-"), false);
  const launch = spawned as { command: string; args: readonly string[]; env: NodeJS.ProcessEnv; cwd: string } | null;
  assert.ok(launch);
  assert.deepEqual(launch?.args.slice(0, 6), [f.paths.entryPath, "--profile", "web", "--no-open", "--host", "127.0.0.1"]);
  assert.deepEqual(launch?.args.slice(6), ["--port", "0"]);
  for (const key of Object.keys(launch?.env ?? {})) {
    if (/^(DSH_|MEDIADESK_|DEEPSEEK_|OPENAI_|ANTHROPIC_|GEMINI_|GOOGLE_)/.test(key)) {
      assert.equal(key, "DSH_HOME", "only the clean isolated DSH_HOME is injected");
    }
  }
  assert.equal(launch?.env.DSH_HOME, path.join(launch?.cwd ?? "?", "dsh-home"));
  assert.equal(launch?.env.HOME?.startsWith(launch?.cwd ?? "?"), true);
  assert.deepEqual(await readdir(f.dataParent), [path.basename(launch?.cwd ?? "")]);
  assert.equal(controller.takeEntryUrl(), `http://127.0.0.1:43123/?token=${secret}`);
  assert.equal(controller.takeEntryUrl(), null, "authentication entry is consumed once");
  const health = await controller.checkHealth();
  assert.equal(health.ok, true);
  assert.deepEqual(fetches, ["http://127.0.0.1:43123/"]);
  alive = false;
  child.exit(7);
  assert.equal(controller.view().state, "failed", "unexpected exit never auto-restarts");
  assert.equal(controller.view().lastError?.code, "PROCESS_EXITED");
  assert.equal(controller.view().origin, null);
  assert.equal((await controller.checkHealth()).ok, false);
  const stopped = await controller.stop();
  assert.equal(stopped.ok, true);
  assert.deepEqual(stopped.shutdown, { exited: true, forced: false, groupGone: true, code: 7 });
  assert.deepEqual(await readdir(f.dataParent), []);
  assert.equal(controller.view().state, "stopped");
  assert.equal(controller.view().origin, null);
  assert.equal((await controller.stop()).ok, true, "stop is idempotent");
});

test("单实例拒绝、启动超时清理、早退与 spawn 异常分类且释放占用", async (t) => {
  const f = await fixture(t);
  let child = new FakeChild();
  let alive = false;
  let kills = 0;
  let spawns = 0;
  let mode = "ready";
  const controller = new DshWorkbenchController({
    resourcesRoot: f.root, paths: f.paths, dataParent: f.dataParent, startupTimeoutMs: 25, stopTimeoutMs: 80,
    spawn: (() => {
      spawns += 1;
      child = new FakeChild();
      alive = true;
      if (mode === "throw") throw Error("fixture spawn failure");
      if (mode === "ready") setImmediate(() => child.stdout.emit("data", `http://127.0.0.1:43124/${secret}`));
      if (mode === "early") setImmediate(() => { alive = false; child.exit(3); });
      return child;
    }) as never,
    killGroup: ((_pid: number, signal: NodeJS.Signals) => { kills += 1; alive = false; child.exit(signal === "SIGKILL" ? 137 : 0); }) as never,
    groupAlive: (() => alive) as never,
    fetch: (async () => { throw Error("offline fixture"); }) as never,
  });
  const first = await controller.start();
  assert.equal(first.ok, true);
  const second = await controller.start();
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.error.code, "ALREADY_RUNNING");
  assert.equal(spawns, 1);
  assert.equal((await controller.checkHealth()).ok, false);
  assert.equal((await controller.stop()).ok, true);
  assert.equal(kills, 1);
  mode = "throw";
  const thrown = await controller.start();
  assert.equal(thrown.ok, false);
  if (!thrown.ok) { assert.equal(thrown.error.code, "SPAWN_FAILED"); assert.equal(thrown.error.retryable, true); }
  assert.deepEqual(await readdir(f.dataParent), []);
  mode = "early";
  const early = await controller.start();
  assert.equal(early.ok, false);
  if (!early.ok) assert.equal(early.error.code, "PROCESS_EXITED");
  assert.deepEqual(await readdir(f.dataParent), []);
  mode = "timeout";
  kills = 0;
  const timedOut = await controller.start();
  assert.equal(timedOut.ok, false);
  if (!timedOut.ok) { assert.equal(timedOut.error.code, "START_TIMEOUT"); assert.equal(timedOut.error.retryable, true); }
  assert.equal(kills, 1);
  assert.deepEqual(await readdir(f.dataParent), []);
  mode = "ready";
  assert.equal((await controller.start()).ok, true, "failed attempts release single-instance ownership");
  await controller.stop();
});

test("资源校验失败不启动子进程", async (t) => {
  const f = await fixture(t);
  let spawns = 0;
  const controller = new DshWorkbenchController({
    resourcesRoot: f.root, paths: { ...f.paths, entryPath: f.paths.policyPath }, dataParent: f.dataParent,
    spawn: (() => { spawns += 1; return new FakeChild(); }) as never,
  });
  const result = await controller.start();
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error.code, "PATH_MISMATCH");
  assert.equal(spawns, 0);
  assert.deepEqual(await readdir(f.dataParent), []);
});

test("默认进程组探测使用绝对ps，空PATH下退出后仍能收敛", async (t) => {
  if (process.platform === "win32") return;
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { detached: true, stdio: "ignore" });
  t.after(() => { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already exited */ } });
  await new Promise<void>((resolve, reject) => { child.once("spawn", resolve); child.once("error", reject); });
  const oldPath = process.env.PATH;
  try {
    process.env.PATH = "";
    assert.equal(defaultGroupAlive(child.pid!), true);
    process.kill(-child.pid!, "SIGKILL");
    await new Promise<void>(resolve => { child.once("exit", () => resolve()); });
    const deadline = Date.now() + 2_000;
    while (defaultGroupAlive(child.pid!) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(defaultGroupAlive(child.pid!), false);
  } finally {
    if (oldPath === undefined) delete process.env.PATH; else process.env.PATH = oldPath;
  }
});

test("真实随包官方 Web 进程经控制器启动、健康检查与进程组优雅退出", {
  skip: !process.env.MEDIADESK_DSH_OFFICIAL_NODE || !process.env.MEDIADESK_DSH_OFFICIAL_ENTRY, timeout: 40_000,
}, async (t) => {
  const root = path.resolve("apps/desktop/resources/dsh");
  const dataParent = await mkdtemp(path.join(os.tmpdir(), "md-workbench-official-"));
  t.after(() => rm(dataParent, { recursive: true, force: true }));
  const controller = new DshWorkbenchController({
    resourcesRoot: root, dataParent, startupTimeoutMs: 20_000, stopTimeoutMs: 5_000, paths: {
      nodePath: process.env.MEDIADESK_DSH_OFFICIAL_NODE ?? "",
      entryPath: process.env.MEDIADESK_DSH_OFFICIAL_ENTRY ?? "",
      policyPath: path.join(root, "mediadesk-policy.patch.yml"),
      pluginPath: path.join(root, "plugins/mediadesk-business.mjs"),
    },
  });
  const started = await controller.start();
  assert.equal(started.ok, true, started.ok ? "" : JSON.stringify(started.error));
  if (!started.ok) return;
  assert.match(started.view.origin ?? "", /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal("pid" in started.view && typeof started.view.pid === "number", true);
  const entry = controller.takeEntryUrl();
  assert.ok(entry);
  const parsed = new URL(entry);
  assert.equal(parsed.origin, started.view.origin);
  assert.equal(parsed.searchParams.size > 0 || parsed.pathname.length > 1, true);
  assert.equal(controller.takeEntryUrl(), null);
  assert.equal((await controller.checkHealth()).ok, true);
  const stopped = await controller.stop();
  assert.equal(stopped.ok, true);
  assert.equal(stopped.shutdown.exited, true);
  assert.equal(stopped.shutdown.forced, false);
  assert.equal(stopped.shutdown.groupGone, true);
  assert.deepEqual(await readdir(dataParent), []);
});
