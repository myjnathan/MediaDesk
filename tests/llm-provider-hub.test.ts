import assert from "node:assert/strict";
import test from "node:test";
import {
  buildModelsUrlCandidates,
  fetchProviderModels,
  parseModelsPayload,
} from "../packages/core/src/llm/index.ts";
import {
  activateLlmProvider,
  deleteLlmProvider,
  getProviderSecret,
  listLlmProviders,
  saveLlmProvider,
  type ProviderVaultLike,
} from "../apps/desktop/src/main/llm-provider-store.ts";
import { LLM_API_KEY_ID, LLM_CONFIG_ID, readLlmSettings } from "../apps/desktop/src/main/studio-support.ts";

function makeMemoryVault(): ProviderVaultLike {
  const store = new Map<string, string>();
  return {
    getSecret: (keyId) => store.get(keyId) ?? null,
    setSecret: (keyId, plaintext) => {
      store.set(keyId, plaintext);
    },
    flush: async () => undefined,
  };
}

test("model-fetch derives multi-protocol candidate URLs and parses/filters responses", async () => {
  assert.deepEqual(buildModelsUrlCandidates("https://api.deepseek.com", "openai-completions"), [
    "https://api.deepseek.com/v1/models",
  ]);
  assert.deepEqual(buildModelsUrlCandidates("https://open.bigmodel.cn/api/paas/v4", "openai-completions"), [
    "https://open.bigmodel.cn/api/paas/v4/models",
    "https://open.bigmodel.cn/api/paas/v4/v1/models",
  ]);
  assert.deepEqual(
    buildModelsUrlCandidates("https://dashscope.aliyuncs.com/apps/anthropic", "anthropic-messages"),
    [
      "https://dashscope.aliyuncs.com/apps/anthropic/v1/models",
      "https://dashscope.aliyuncs.com/v1/models",
      "https://dashscope.aliyuncs.com/models",
      "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
    ],
  );
  assert.deepEqual(
    buildModelsUrlCandidates("https://generativelanguage.googleapis.com", "google-generative-ai"),
    ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000"],
  );

  const filtered = parseModelsPayload({
    data: [
      { id: "gpt-4.1", owned_by: "openai" },
      { id: "dall-e-3", supported_endpoint_types: ["image-generation"] },
      { id: "text-embedding-3-small", supported_endpoint_types: ["embeddings"] },
    ],
  });
  assert.deepEqual(filtered, [{ id: "gpt-4.1", ownedBy: "openai" }]);

  const geminiModels = parseModelsPayload(
    { models: [{ name: "models/gemini-2.5-flash" }, { name: "gemini-2.5-pro" }] },
    "google-generative-ai",
  );
  assert.deepEqual(geminiModels, [{ id: "gemini-2.5-flash" }, { id: "gemini-2.5-pro" }]);

  const seenHeaders: Record<string, string>[] = [];
  let calls = 0;
  const fetchImpl = (async (_url: string | URL, init?: RequestInit) => {
    calls += 1;
    seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
    if (calls === 1) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify({ data: [{ id: "claude-sonnet-4-5" }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  const fetched = await fetchProviderModels(
    {
      baseUrl: "https://relay.example.com/api/anthropic",
      apiKey: "sk-ant-secret-12345678",
      apiFormat: "anthropic-messages",
      customHeaders: { "X-Custom": "yes" },
    },
    { fetchImpl },
  );
  assert.equal(fetched.ok, true);
  if (fetched.ok) {
    assert.deepEqual(fetched.models, [{ id: "claude-sonnet-4-5" }]);
    assert.equal(fetched.endpoint, "https://relay.example.com/v1/models");
  }
  assert.equal(seenHeaders[0]!["x-api-key"], "sk-ant-secret-12345678");
  assert.equal(seenHeaders[0]!["anthropic-version"], "2023-06-01");
  assert.equal(seenHeaders[0]!["X-Custom"], "yes");
});

test("multi-provider vault store supports CRUD, 1-click switch, key preservation, and legacy sync", async () => {
  const vault = makeMemoryVault();
  vault.setSecret(LLM_API_KEY_ID, "sk-legacy-1111");
  vault.setSecret(
    LLM_CONFIG_ID,
    JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com", temperature: 0.3 }),
  );

  const migrated = listLlmProviders(vault);
  assert.equal(migrated.providers.length, 1);
  assert.equal(migrated.providers[0]!.presetId, "deepseek");
  assert.equal(migrated.providers[0]!.isActive, true);

  const second = await saveLlmProvider(vault, {
    presetId: "packycode",
    name: "Packy Relay",
    apiFormat: "anthropic-messages",
    baseUrl: "https://www.packyapi.net",
    endpoints: ["https://www.packyapi.net", "https://api.packycode.com"],
    model: "claude-sonnet-4-5",
    models: ["claude-sonnet-4-5", "claude-opus-4-1"],
    apiKey: "sk-packy-2222",
    customHeaders: { "X-Team": "media" },
    activate: true,
  });
  assert.equal(second.state.providers.length, 2);
  assert.equal(second.state.activeId, second.provider.id);

  const activeSettings = readLlmSettings(vault);
  assert.equal(activeSettings?.apiKey, "sk-packy-2222");
  assert.equal(activeSettings?.apiFormat, "anthropic-messages");
  assert.deepEqual(activeSettings?.customHeaders, { "X-Team": "media" });

  await saveLlmProvider(vault, {
    id: second.provider.id,
    name: "Packy Relay Pro",
    baseUrl: "https://api.packycode.com",
    model: "claude-opus-4-1",
    activate: true,
  });
  assert.equal(getProviderSecret(vault, second.provider.id), "sk-packy-2222");

  const switched = await activateLlmProvider(vault, migrated.providers[0]!.id);
  assert.equal(switched?.activeId, migrated.providers[0]!.id);
  assert.equal(readLlmSettings(vault)?.apiKey, "sk-legacy-1111");

  const afterDelete = await deleteLlmProvider(vault, migrated.providers[0]!.id);
  assert.equal(afterDelete?.providers.length, 1);
  assert.notEqual(afterDelete?.activeId, migrated.providers[0]!.id);
});
