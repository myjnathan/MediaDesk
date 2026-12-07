import assert from "node:assert/strict";
import test from "node:test";
import { createAgentHandlers } from "../apps/desktop/src/main/handlers-agent.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { MediaDeskRuntime } from "../packages/core/src/facade/media-desk-runtime.ts";
import type { StorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import { llmPreset } from "../apps/desktop/src/renderer-react/domain/labels.ts";
import {
  expectError,
  expectOk,
  handlerFor,
  makeHarness,
} from "./helpers/ipc-base-harness.ts";

async function agentDeps() {
  const harness = await makeHarness();
  const deps: DesktopIpcDependencies = {
    ...harness.deps,
    // The handlers only forward these into AgentRuntimeCache; the vault decides
    // whether the Pi runtime may be built, so no live runtime is ever created.
    runtime: {} as MediaDeskRuntime,
    storage: {} as StorageDriver,
  };
  return { harness, deps };
}

test("agent:prompt fails with MISSING_API_KEY when no BYOK config is stored", async () => {
  const { deps } = await agentDeps();
  const prompt = handlerFor(createAgentHandlers(deps) as never, "agent:prompt");
  const result = await prompt({ message: "帮我改写这段" });
  assert.equal(expectError(result).code, "MISSING_API_KEY");
});

test("agent:prompt rejects blank, oversized and malformed payloads before building a runtime", async () => {
  const { deps } = await agentDeps();
  const prompt = handlerFor(createAgentHandlers(deps) as never, "agent:prompt");
  assert.equal(expectError(await prompt(undefined)).code, "INVALID_PAYLOAD");
  assert.equal(expectError(await prompt({ message: "   " })).code, "INVALID_PAYLOAD");
  assert.equal(
    expectError(await prompt({ message: "x".repeat(8_001) })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await prompt({ message: "hi", sessionId: "../escape" })).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(await prompt({ message: "hi", sessionId: 42 })).code,
    "INVALID_PAYLOAD",
  );
});

test("agent:abort reports un-aborted when no turn is in flight", async () => {
  const { deps } = await agentDeps();
  const abort = handlerFor(createAgentHandlers(deps) as never, "agent:abort");
  const response = expectOk<{ sessionId: string; aborted: boolean }>(
    await abort({ sessionId: "workshop-ui" }),
  );
  assert.equal(response.sessionId, "workshop-ui");
  assert.equal(response.aborted, false);
  assert.equal(expectError(await abort("nope")).code, "INVALID_PAYLOAD");
  assert.equal(expectError(await abort({ sessionId: "" })).code, "INVALID_PAYLOAD");
});

test("agent:reset clears the default UI session without a live runtime", async () => {
  const { deps } = await agentDeps();
  const reset = handlerFor(createAgentHandlers(deps) as never, "agent:reset");
  const response = expectOk<{ sessionId: string }>(await reset({}));
  assert.equal(response.sessionId, "workshop-chat");
  assert.equal(expectError(await reset({ sessionId: "has space" })).code, "INVALID_PAYLOAD");
});

test("agent handlers fail closed when the desktop runtime is unavailable", async () => {
  const harness = await makeHarness();
  const handlers = createAgentHandlers(harness.deps);
  const prompt = handlerFor(handlers as never, "agent:prompt");
  assert.equal(
    expectError(await prompt({ message: "hi" })).code,
    "INTERNAL_ERROR",
  );
  const reset = handlerFor(handlers as never, "agent:reset");
  assert.equal(expectError(await reset({})).code, "INTERNAL_ERROR");
});

test("LLM presets expose the documented provider defaults", () => {
  assert.deepEqual(llmPreset("anthropic"), {
    baseUrl: "https://api.anthropic.com",
    model: "claude-sonnet-4-5",
  });
  assert.deepEqual(llmPreset("google"), {
    baseUrl: "https://generativelanguage.googleapis.com",
    model: "gemini-2.5-flash",
  });
  assert.deepEqual(llmPreset("openai"), {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  });
  assert.deepEqual(llmPreset("ollama"), {
    baseUrl: "http://127.0.0.1:11434/v1",
    model: "qwen2.5",
    apiKey: "ollama",
  });
  assert.equal(llmPreset("nope"), null);
  // Callers receive a copy, so mutating one preset cannot leak into the next.
  const first = llmPreset("deepseek");
  first!.model = "mutated";
  assert.equal(llmPreset("deepseek")!.model, "deepseek-chat");
});
