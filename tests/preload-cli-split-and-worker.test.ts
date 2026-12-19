import assert from "node:assert/strict";
import test from "node:test";
import { createDomainSurface } from "../apps/desktop/src/preload/domain-surface.ts";
import { createPreloadApi } from "../apps/desktop/src/preload/index.ts";
import {
  MEDIADESK_CLI_READ_TOOL_NAME,
  MEDIADESK_CLI_WRITE_TOOL_NAME,
  classifyCliCommand,
  createMediaDeskCliSplitTools,
} from "../packages/core/src/agent/mediadesk-cli-tool.ts";
import type { CliHost, CliResult } from "../packages/core/src/cli/index.ts";
import { CREATOR_PROFILE_KEY } from "../packages/core/src/agent/creator-profile.ts";
import { registerUnifiedChatSubagent } from "../apps/desktop/src/main/unified-chat-subagent.ts";
import { AgentWorkerBridge } from "../apps/desktop/src/main/agent-worker-bridge.ts";
import type {
  IsolatedWorkerRequest,
  UtilityProcessLike,
  UtilityProcessSpawner,
} from "../apps/desktop/src/main/agent-worker-bridge.ts";
import type { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import type { StorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import type { LlmClient } from "../apps/desktop/src/core/briefing-engine.ts";
import type { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";

function unknownChannel(result: unknown): boolean {
  const value = result as { ok: boolean; error: { code: string; message: string } };
  return value.ok === false && value.error.code === "UNKNOWN_CHANNEL" && value.error.message === "Channel outside domain scope";
}

test("domain surface dispatches only in-scope channels and rejects cross-domain calls", async () => {
  const rawCalls: Array<[string, unknown]> = [];
  const surface = createDomainSurface(async (channel, payload) => {
    rawCalls.push([channel, payload]);
    return { ok: true, data: channel };
  });

  const llm = (await surface.accounts.invoke("llm:get-config")) as { data: string };
  assert.deepEqual(rawCalls[0], ["llm:get-config", undefined]);
  assert.equal(llm.data, "llm:get-config");

  const cli = (await surface.cli.invoke("exec", { command: "status" })) as { data: string };
  assert.deepEqual(rawCalls[1], ["cli:exec", { command: "status" }]);
  assert.equal(cli.data, "cli:exec");

  assert.equal(unknownChannel(await surface.cli.invoke("vault:set", { key: "x" })), true);
  assert.equal(unknownChannel(await surface.media.invoke("billing:activate")), true);
  assert.equal(unknownChannel(await surface.cli.invoke("nope")), true, "unlisted prefixed channel never dispatches");
  assert.equal(rawCalls.length, 2, "cross-domain and unknown actions must not reach the raw invoker");

  assert.equal(Object.isFrozen(surface), true);
  assert.equal(Object.isFrozen(surface.studio), true);
  assert.ok(surface.accounts.channels.includes("llm:get-config"));
  assert.ok(surface.accounts.channels.includes("billing:activate"));
  assert.ok(!surface.media.channels.includes("billing:activate"));
});

test("createPreloadApi exposes frozen domains and keeps invoke/on compatible", async () => {
  const calls: Array<[string, unknown]> = [];
  const bridge = createPreloadApi({
    invoke: async (channel: string, payload?: unknown) => {
      calls.push([channel, payload]);
      return { ok: true, data: channel };
    },
  });

  const routed = (await bridge.domains.studio.invoke("render-card", { draftId: "d1" })) as { data: string };
  assert.deepEqual(calls[0], ["studio:render-card", { draftId: "d1" }]);
  assert.equal(routed.data, "studio:render-card");

  assert.equal(unknownChannel(await bridge.domains.cli.invoke("vault:set")), true);
  assert.equal(unknownChannel(await bridge.domains.media.invoke("billing:activate")), true);
  assert.equal(calls.length, 1, "domain rejections must not touch ipcRenderer.invoke");

  assert.equal(Object.isFrozen(bridge), true);
  assert.equal(Object.isFrozen(bridge.domains), true);
  for (const domain of Object.values(bridge.domains)) {
    assert.equal(Object.isFrozen(domain), true);
  }

  const forwarded = await bridge.invoke("platforms:list", undefined);
  assert.deepEqual(forwarded, { ok: true, data: "platforms:list" });
  assert.equal(calls.length, 2);
});

function makeCliHost(): { host: CliHost; writes: Array<{ key: string; value: unknown }> } {
  const writes: Array<{ key: string; value: unknown }> = [];
  const host = {
    runtime: {},
    storage: {
      readText: async () => "",
      readJson: async () => null,
      writeText: async () => undefined,
      writeJson: async (key: string, value: unknown) => {
        writes.push({ key, value });
      },
    },
  } as unknown as CliHost;
  return { host, writes };
}

test("classifyCliCommand separates read, write and destructive commands", () => {
  assert.deepEqual(classifyCliCommand("status"), { level: "read", domain: "status", subcommand: "" });
  assert.equal(classifyCliCommand("mediadesk draft list").level, "read");
  assert.deepEqual(classifyCliCommand("mediadesk draft list"), { level: "read", domain: "draft", subcommand: "list" });
  assert.equal(classifyCliCommand("schedule next-slot --platform wechat-mp").level, "read");
  assert.equal(classifyCliCommand("llm presets").level, "read");
  assert.equal(classifyCliCommand("profile set --niche 科技").level, "write");
  assert.equal(classifyCliCommand("idea add --title 选题").level, "write");
  assert.equal(classifyCliCommand("profile reset").level, "destructive");
  assert.equal(classifyCliCommand("mcp remove notion").level, "destructive");
  assert.equal(classifyCliCommand("draft delete d1").level, "destructive");
});

test("mediadesk_cli_read blocks writes and mediadesk_cli_write gates destructive commands", async () => {
  const { host, writes } = makeCliHost();
  const [readTool, writeTool] = createMediaDeskCliSplitTools(host);
  assert.equal(readTool.name, MEDIADESK_CLI_READ_TOOL_NAME);
  assert.equal(writeTool.name, MEDIADESK_CLI_WRITE_TOOL_NAME);

  const help = await readTool.execute("r1", { command: "help" });
  assert.equal((help.details as CliResult).ok, true);

  const blockedWrite = await readTool.execute("r2", { command: "profile set --niche 科技" });
  assert.equal((blockedWrite.details as CliResult).error?.code, "READ_ONLY_TOOL");
  assert.equal(
    (blockedWrite.details as CliResult).error?.message,
    "只读工具禁止写操作，请改用 mediadesk_cli_write。",
  );

  const blockedDelete = await readTool.execute("r3", { command: "profile reset" });
  assert.equal((blockedDelete.details as CliResult).error?.code, "READ_ONLY_TOOL");
  assert.equal(writes.length, 0);

  const normalWrite = await writeTool.execute("w1", { command: "profile set --niche 科技" });
  assert.equal((normalWrite.details as CliResult).ok, true);
  assert.equal((normalWrite.details as CliResult).mutated, true);
  assert.equal(writes.length, 1);

  const resetBlocked = await writeTool.execute("w2", { command: "profile reset" });
  assert.equal((resetBlocked.details as CliResult).ok, false);
  assert.equal((resetBlocked.details as CliResult).error?.code, "CONFIRMATION_REQUIRED");
  assert.equal(
    (resetBlocked.details as CliResult).error?.message,
    "高风险删除/重置操作需要用户明确确认（附加 --confirm）。",
  );
  assert.equal(writes.length, 1);

  const resetConfirmed = await writeTool.execute("w3", { command: "profile reset --confirm" });
  assert.equal((resetConfirmed.details as CliResult).ok, true);
  assert.equal(writes.length, 2);

  const [permittedRead, permittedWrite] = createMediaDeskCliSplitTools(host, { allowDestructive: true });
  assert.equal(permittedRead.name, MEDIADESK_CLI_READ_TOOL_NAME);
  const resetPermitted = await permittedWrite.execute("w4", { command: "profile reset" });
  assert.equal((resetPermitted.details as CliResult).ok, true);
  assert.equal(writes.length, 3);
});

function makeChatStorage(profile: unknown): StorageDriver {
  return {
    readText: async (key: string) => (key === "style/STYLE.md" ? "# 我的风格\n保持真诚" : null),
    readJson: async (key: string) => (key === CREATOR_PROFILE_KEY ? profile : null),
  } as unknown as StorageDriver;
}

function makeChatVault(configured: boolean): LocalCredentialVault {
  return {
    getSecret: (keyId: string) => {
      if (!configured) return null;
      if (keyId === "llm:apiKey") return "sk-test";
      if (keyId === "llm:config") return JSON.stringify({ model: "gpt-test", baseUrl: "" });
      return null;
    },
    setSecret: () => undefined,
  } as unknown as LocalCredentialVault;
}

function makeChatRuntime(): {
  runtime: MediaDeskRuntime;
  handlers: Map<string, (input: unknown) => unknown>;
} {
  const handlers = new Map<string, (input: unknown) => unknown>();
  const runtime = {
    subagents: {
      register(type: string, handler: (input: unknown) => unknown) {
        handlers.set(type, handler);
      },
    },
    listBriefings: async () => [{ generatedAt: "2026-01-01T00:00:00.000Z", summary: "今日简报内容" }],
    listSnapshots: async () => [
      { platform: "douyin", accountName: "douyin-account", followers: 10, viewsLast7d: 20 },
    ],
    listDrafts: async () => [
      { id: "d1", title: "草稿A", markdown: "# 草稿", updatedAt: "2026-01-01T00:00:00.000Z" },
    ],
  };
  return { runtime: runtime as unknown as MediaDeskRuntime, handlers };
}

test("registerUnifiedChatSubagent injects CreatorProfile, strips think tags and keeps guidance", async () => {
  const profile = {
    identity: { creatorName: "Nathan", niche: "科技" },
    platformStrategy: { primaryPlatforms: ["wechat-mp"] },
  };
  const { runtime, handlers } = makeChatRuntime();
  let capturedPrompt = "";
  const llmClient: LlmClient = {
    complete: async (prompt) => {
      capturedPrompt = prompt;
      return "<think>先梳理选题结构</think>最终建议正文";
    },
  };
  registerUnifiedChatSubagent({
    runtime,
    vault: makeChatVault(true),
    storage: makeChatStorage(profile),
    llmClient,
  });
  const handler = handlers.get("chat-reply");
  assert.ok(handler);

  const result = (await handler({ message: "帮我选题" })) as { reply: string };
  assert.ok(capturedPrompt.includes("创作者档案"), "harness prompt carries the CreatorProfile section");
  assert.ok(capturedPrompt.includes("Nathan"));
  assert.ok(capturedPrompt.includes("科技"));
  assert.ok(capturedPrompt.includes("# 我的风格"));
  assert.ok(capturedPrompt.includes("今日简报内容"));
  assert.ok(capturedPrompt.includes("douyin-account"));
  assert.ok(capturedPrompt.includes("草稿A"));
  assert.ok(capturedPrompt.endsWith("帮我选题"));
  assert.equal(result.reply, "最终建议正文");
  assert.ok(!result.reply.includes("<think>"));

  const empty = (await handler({ message: "   " })) as { reply: string };
  assert.equal(empty.reply, "请输入你想咨询的内容。");

  const missingRuntime = makeChatRuntime();
  let llmCalled = false;
  registerUnifiedChatSubagent({
    runtime: missingRuntime.runtime,
    vault: makeChatVault(false),
    storage: makeChatStorage(profile),
    llmClient: {
      complete: async () => {
        llmCalled = true;
        return "should not run";
      },
    },
  });
  const noKey = (await missingRuntime.handlers.get("chat-reply")!({ message: "你好" })) as { reply: string };
  assert.ok(noKey.reply.includes("BYOK LLM 配置"));
  assert.equal(llmCalled, false);
});

interface FakeWorker extends UtilityProcessLike {
  readonly posted: IsolatedWorkerRequest[];
  readonly killed: boolean;
  emitMessage(message: unknown): void;
  emitExit(code: number): void;
}

function makeFakeSpawner(): { spawner: UtilityProcessSpawner; children: FakeWorker[] } {
  const children: FakeWorker[] = [];
  const spawner: UtilityProcessSpawner = {
    fork: () => {
      const posted: IsolatedWorkerRequest[] = [];
      const messageListeners: Array<(message: unknown) => void> = [];
      const exitListeners: Array<(code: unknown) => void> = [];
      let killed = false;
      const child: FakeWorker = {
        posted,
        get killed() {
          return killed;
        },
        postMessage(message: unknown) {
          posted.push(message as IsolatedWorkerRequest);
        },
        on(event: "message" | "exit", listener: (...args: unknown[]) => void) {
          if (event === "message") messageListeners.push(listener);
          else exitListeners.push(listener);
        },
        kill() {
          killed = true;
          return true;
        },
        emitMessage(message: unknown) {
          for (const listener of messageListeners) listener(message);
        },
        emitExit(code: number) {
          for (const listener of exitListeners) listener(code);
        },
      };
      children.push(child);
      return child;
    },
  };
  return { spawner, children };
}

test("AgentWorkerBridge correlates concurrent requests in utility-process mode", async () => {
  const { spawner, children } = makeFakeSpawner();
  const bridge = new AgentWorkerBridge({ spawner, entryPath: "/worker.mjs", requestTimeoutMs: 5_000 });
  assert.equal(bridge.mode, "utility-process");
  assert.equal(bridge.isRunning, false);

  const first = bridge.request<string>("alpha", { n: 1 });
  const second = bridge.request<string>("beta", { n: 2 });
  assert.equal(children.length, 1);
  const [requestA, requestB] = children[0]!.posted;
  assert.equal(requestA!.method, "alpha");
  assert.equal(requestB!.method, "beta");
  assert.equal(bridge.isRunning, true);

  children[0]!.emitMessage({ id: requestB!.id, ok: true, result: "beta-result" });
  children[0]!.emitMessage({ id: requestA!.id, ok: true, result: "alpha-result" });
  assert.equal(await first, "alpha-result");
  assert.equal(await second, "beta-result");

  const failed = bridge.request("gamma");
  children[0]!.emitMessage({
    id: children[0]!.posted[2]!.id,
    ok: false,
    error: { code: "TOOL_FAILED", message: "boom" },
  });
  await assert.rejects(failed, (error: unknown) => (error as { code?: string }).code === "TOOL_FAILED");

  bridge.dispose();
  assert.equal(bridge.isRunning, false);
  assert.equal(children[0]!.killed, true);
});

test("AgentWorkerBridge recovers from crashes and enforces maxRestarts", async () => {
  const { spawner, children } = makeFakeSpawner();
  const bridge = new AgentWorkerBridge({
    spawner,
    entryPath: "/worker.mjs",
    requestTimeoutMs: 5_000,
    maxRestarts: 1,
  });

  const inFlight = bridge.request("slow");
  children[0]!.emitExit(1);
  await assert.rejects(inFlight, (error: unknown) => (error as { code?: string }).code === "WORKER_CRASHED");
  assert.equal(bridge.restartCount, 1);
  assert.equal(bridge.isRunning, false);

  const respawned = bridge.request("again");
  assert.equal(children.length, 2, "next request respawns the worker");
  children[1]!.emitMessage({ id: children[1]!.posted[0]!.id, ok: true, result: "recovered" });
  assert.equal(await respawned, "recovered");

  const secondCrash = bridge.request("third");
  children[1]!.emitExit(1);
  await assert.rejects(secondCrash, (error: unknown) => (error as { code?: string }).code === "WORKER_CRASHED");
  assert.equal(bridge.restartCount, 2);

  await assert.rejects(
    bridge.request("exhausted"),
    (error: unknown) => (error as { code?: string }).code === "WORKER_RESTART_EXHAUSTED",
  );
  assert.equal(children.length, 2, "no respawn after exceeding maxRestarts");
  bridge.dispose();
});

test("AgentWorkerBridge falls back in-process when no spawner is available", async () => {
  const calls: Array<[string, unknown]> = [];
  const bridge = new AgentWorkerBridge({
    fallbackExecutor: async (method, payload) => {
      calls.push([method, payload]);
      return { method, payload };
    },
  });
  assert.equal(bridge.mode, "in-process-fallback");
  assert.equal(bridge.isRunning, false);
  const result = await bridge.request("echo", { value: 1 });
  assert.deepEqual(result, { method: "echo", payload: { value: 1 } });
  assert.deepEqual(calls, [["echo", { value: 1 }]]);
  bridge.dispose();
  bridge.dispose();
});
