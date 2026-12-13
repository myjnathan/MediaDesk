import assert from "node:assert/strict";
import test from "node:test";
import {
  buildModelsUrlCandidates,
  classifyLatencyTier,
  fetchProviderModels,
  findProviderPreset,
  LLM_PROVIDER_CATEGORIES,
  LLM_PROVIDER_PRESETS,
  matchProviderPreset,
  parseCcSwitchImport,
  parseModelsPayload,
  pickFastestEndpoint,
  sanitizeSpeedtestTimeoutMs,
  testEndpoints,
} from "../packages/core/src/llm/index.ts";
import { resolvePiModel } from "../packages/core/src/agent/pi-model.ts";
import {
  activateLlmProvider,
  deleteLlmProvider,
  duplicateLlmProvider,
  getProviderSecret,
  listLlmProviders,
  reorderLlmProviders,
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

test("CC Switch preset catalog covers all categories and matches aliases", () => {
  assert.ok(LLM_PROVIDER_PRESETS.length >= 18);
  assert.equal(LLM_PROVIDER_CATEGORIES.length, 5);
  for (const id of ["deepseek", "anthropic", "openai", "google", "openrouter", "siliconflow", "ollama"]) {
    assert.ok(findProviderPreset(id), `missing preset ${id}`);
  }
  const qwen = findProviderPreset("qwen");
  assert.ok(qwen);
  assert.equal(matchProviderPreset(qwen, "通义千问"), true);
  assert.equal(matchProviderPreset(qwen, "dashscope"), true);
  assert.equal(matchProviderPreset(qwen, "nonexistent-xyz"), false);
});

test("speedtest performs warmup + timed probe, clamps timeouts, and picks fastest node", async () => {
  assert.equal(sanitizeSpeedtestTimeoutMs(500), 2_000);
  assert.equal(sanitizeSpeedtestTimeoutMs(999_999), 30_000);
  assert.equal(sanitizeSpeedtestTimeoutMs(undefined), 8_000);
  assert.equal(classifyLatencyTier(120), "fast");
  assert.equal(classifyLatencyTier(640), "medium");
  assert.equal(classifyLatencyTier(1250), "slow");
  assert.equal(classifyLatencyTier(null), "error");

  const hits = new Map<string, number>();
  let clock = 1_000;
  const fetchImpl = (async (input: string | URL) => {
    const url = String(input);
    const count = (hits.get(url) ?? 0) + 1;
    hits.set(url, count);
    // Warmup vs timed probe: simulate slow vs fast latency on the 2nd request
    if (count === 2) clock += url.includes("fast.example") ? 85 : 620;
    return new Response("ok", { status: 200 });
  }) as typeof fetch;

  const results = await testEndpoints(
    ["", "not-a-url", "https://slow.example/v1", "https://fast.example/v1"],
    { fetchImpl, now: () => clock },
  );

  assert.equal(results.length, 4);
  assert.equal(results[0]!.tier, "error");
  assert.equal(results[1]!.tier, "error");
  assert.equal(hits.get("https://fast.example/v1"), 2, "expected 1 warmup + 1 timed request");
  assert.equal(hits.get("https://slow.example/v1"), 2);
  const fastest = pickFastestEndpoint(results);
  assert.equal(fastest?.url, "https://fast.example/v1");
});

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

  // Live fetch with 404 fallback + Anthropic protocol headers + secret redaction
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

test("parseCcSwitchImport supports ccswitch:// deep links and CC Switch JSON", () => {
  const fromLink = parseCcSwitchImport(
    "ccswitch://v1/import?resource=provider&app=claude&name=PackyRelay&endpoint=https://relay.packy.example/v1&apiKey=sk-relay-9999&model=claude-sonnet-4-5",
  );
  assert.equal(fromLink.name, "PackyRelay");
  assert.equal(fromLink.apiFormat, "anthropic-messages");
  assert.equal(fromLink.baseUrl, "https://relay.packy.example/v1");
  assert.equal(fromLink.apiKey, "sk-relay-9999");
  assert.equal(fromLink.model, "claude-sonnet-4-5");

  const fromJson = parseCcSwitchImport(
    JSON.stringify({
      name: "My NewAPI",
      settingsConfig: {
        env: {
          OPENAI_BASE_URL: "https://gateway.example.com/v1",
          OPENAI_API_KEY: "sk-gw-1234",
          OPENAI_MODEL: "gpt-4.1",
        },
      },
    }),
  );
  assert.equal(fromJson.name, "My NewAPI");
  assert.equal(fromJson.baseUrl, "https://gateway.example.com/v1");
  assert.equal(fromJson.apiKey, "sk-gw-1234");
  assert.equal(fromJson.model, "gpt-4.1");

  assert.throws(() => parseCcSwitchImport("not json or link"));
});

test("multi-provider vault store supports CRUD, 1-click switch, key preservation, reorder, and legacy sync", async () => {
  const vault = makeMemoryVault();
  // Seed legacy vault entry to confirm seamless auto-migration
  vault.setSecret(LLM_API_KEY_ID, "sk-legacy-1111");
  vault.setSecret(
    LLM_CONFIG_ID,
    JSON.stringify({ model: "deepseek-chat", baseUrl: "https://api.deepseek.com", temperature: 0.3 }),
  );

  const migrated = listLlmProviders(vault);
  assert.equal(migrated.providers.length, 1);
  assert.equal(migrated.providers[0]!.presetId, "deepseek");
  assert.equal(migrated.providers[0]!.isActive, true);

  // Add second provider with explicit Anthropic protocol & custom headers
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

  // Legacy readLlmSettings must mirror the active provider including apiFormat & customHeaders
  const activeSettings = readLlmSettings(vault);
  assert.equal(activeSettings?.apiKey, "sk-packy-2222");
  assert.equal(activeSettings?.apiFormat, "anthropic-messages");
  assert.deepEqual(activeSettings?.customHeaders, { "X-Team": "media" });

  // resolvePiModel honors explicit apiFormat & custom headers even on custom base URLs
  const resolved = resolvePiModel({
    apiKey: activeSettings!.apiKey,
    model: activeSettings!.model,
    baseUrl: activeSettings!.baseUrl,
    apiFormat: activeSettings!.apiFormat,
    headers: activeSettings!.customHeaders,
  });
  assert.equal(resolved.model.api, "anthropic-messages");
  assert.equal(resolved.model.baseUrl, "https://www.packyapi.net");
  assert.equal(resolved.model.headers?.["X-Team"], "media");

  // Editing without providing apiKey preserves the stored secret
  await saveLlmProvider(vault, {
    id: second.provider.id,
    name: "Packy Relay Pro",
    baseUrl: "https://api.packycode.com",
    model: "claude-opus-4-1",
    activate: true,
  });
  assert.equal(getProviderSecret(vault, second.provider.id), "sk-packy-2222");

  // Duplicate + reorder + 1-click activate back to legacy DeepSeek + delete active
  const dup = await duplicateLlmProvider(vault, second.provider.id);
  assert.ok(dup);
  assert.equal(dup.state.providers.length, 3);
  const reordered = await reorderLlmProviders(vault, [
    dup.provider.id,
    migrated.providers[0]!.id,
    second.provider.id,
  ]);
  assert.equal(reordered.providers[0]!.id, dup.provider.id);

  const switched = await activateLlmProvider(vault, migrated.providers[0]!.id);
  assert.equal(switched?.activeId, migrated.providers[0]!.id);
  assert.equal(readLlmSettings(vault)?.apiKey, "sk-legacy-1111");

  const afterDelete = await deleteLlmProvider(vault, migrated.providers[0]!.id);
  assert.equal(afterDelete?.providers.length, 2);
  assert.notEqual(afterDelete?.activeId, migrated.providers[0]!.id);
});
