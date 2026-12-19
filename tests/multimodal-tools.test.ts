import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createMediaDeskTools, type MediaDeskToolHost } from "../packages/core/src/agent/mediadesk-tools.ts";
import {
  AGENT_MULTIMODAL_TOOL_NAMES,
  createMediaDeskMultimodalTools,
  type AgentImageAttachment,
  type MediaDeskMultimodalHost,
} from "../packages/core/src/agent/multimodal-tools.ts";
import {
  generateAiImageWithCascade,
  inferImageProtocol,
  mapAspectToSize,
  type ImageProviderCandidate,
} from "../packages/core/src/media/ai-image-client.ts";
import {
  AGENT_PREVIEWS_DIRNAME,
  MAX_AGENT_PREVIEW_FILES,
  MAX_IPC_ATTACHMENTS,
  MAX_IPC_IMAGE_BYTES,
  createAgentMultimodalHost,
  extractAgentAttachments,
} from "../apps/desktop/src/main/agent-multimodal-host.ts";
import { saveLlmProvider } from "../apps/desktop/src/main/llm-provider-store.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";
import type { PiAgentProgressEvent } from "../packages/core/src/agent/pi-agent-runtime.ts";

const PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PNG_BYTES = new Uint8Array(Buffer.from(PNG_B64, "base64"));

interface FakeVault {
  getSecret(key: string): string | null;
  setSecret(key: string, value: string): void;
  flush(): Promise<void>;
}

function makeVault(): FakeVault {
  const secrets = new Map<string, string>();
  return {
    getSecret: (key) => secrets.get(key) ?? null,
    setSecret: (key, value) => void secrets.set(key, value),
    flush: async () => {},
  };
}

function makeDeps(vault: FakeVault, dataDir: string): DesktopIpcDependencies {
  return { vault: vault as unknown as LocalCredentialVault, dataDir } as unknown as DesktopIpcDependencies;
}

async function tempDataDir(): Promise<string> {
  return fs.promises.mkdtemp(path.join(os.tmpdir(), "mediadesk-mm-"));
}

function jsonResponse(data: unknown): Response {
  return { ok: true, status: 200, json: async () => data } as unknown as Response;
}

function bytesResponse(bytes: Uint8Array): Response {
  const copy = new Uint8Array(bytes);
  return { ok: true, status: 200, arrayBuffer: async () => copy.buffer } as unknown as Response;
}

function failureResponse(status: number): Response {
  return { ok: false, status } as unknown as Response;
}

function candidate(over: Partial<ImageProviderCandidate>): ImageProviderCandidate {
  return {
    id: "prov", presetId: "openai", name: "OpenAI", protocol: "openai",
    baseUrl: "https://api.openai.com", apiKey: "sk-test-openai", model: "gpt-image-1", ...over,
  };
}

function expectNoInlineBinary(text: string): void {
  assert.equal(text.includes("data:image/"), false, "response must not leak data URLs");
  assert.equal(text.includes("base64"), false, "response must not leak base64 payloads");
}

function toolHost(): MediaDeskToolHost {
  return {
    listDrafts: async () => [],
    getDraft: async () => null,
    searchDrafts: async () => [],
    readStyle: async () => "",
    listSchedule: async () => [],
    suggestNextSlot: async () => null,
    listMcpSources: async () => [],
    pullMcpDocument: async () => {
      throw new Error("unused");
    },
  };
}

function fakeMultimodalHost(): MediaDeskMultimodalHost {
  const image = (over: Partial<AgentImageAttachment>): AgentImageAttachment => ({
    id: "att-1", kind: "image", title: "卡片", previewPath: "/tmp/agent-previews/a.png",
    fileUrl: "file:///tmp/agent-previews/a.png", dataUrl: "data:image/png;base64,QUJD",
    mime: "image/png", width: 1, height: 1, source: "local-card", suggestedFileName: "a.png", ...over,
  });
  return {
    generateCardImages: async () => ({ summary: "1 张卡片", attachments: [image({})] }),
    generateCoverImages: async () => ({ summary: "2 张封面", attachments: [image({ source: "local-cover" })] }),
    generateAiImage: async () => ({
      summary: "本地降级", fallbackReason: "模型不支持生图", attachments: [image({ source: "local-fallback" })],
    }),
    composeVideoStoryboard: async () => ({
      summary: "1 镜分镜",
      attachments: [{
        id: "sb-1", kind: "storyboard", title: "分镜", aspect: "9:16", secondsPerSlide: 2, source: "local-storyboard",
        slides: [{
          index: 0, heading: "一", previewPath: "/tmp/agent-previews/s0.png",
          fileUrl: "file:///tmp/agent-previews/s0.png", dataUrl: "data:image/png;base64,QUJD", width: 1, height: 1,
        }],
      }],
    }),
  };
}

test("invariant guard: createMediaDeskTools stays at exactly 12 read-only tools", () => {
  assert.equal(createMediaDeskTools(toolHost()).length, 12);
});

test("multimodal tools: registers the exact 4 names and strips inline binary from results", async () => {
  const tools = createMediaDeskMultimodalTools(fakeMultimodalHost());
  assert.deepEqual(tools.map((tool) => tool.name), [...AGENT_MULTIMODAL_TOOL_NAMES]);
  const calls: Array<[string, Record<string, unknown>]> = [
    ["generate_card_images", {}],
    ["generate_cover_images", { title: "封面" }],
    ["generate_ai_image", { prompt: "一只猫" }],
    ["compose_video_storyboard", { title: "分镜", slides: [{ heading: "一", body: "正文" }, { heading: "二", body: "正文" }] }],
  ];
  for (const [name, args] of calls) {
    const tool = tools.find((item) => item.name === name)!;
    const result = await tool.execute(`call-${name}`, args);
    const text = result.content[0]!.type === "text" ? result.content[0]!.text : "";
    assert.ok(text.includes('"ok":true'));
    expectNoInlineBinary(text);
    expectNoInlineBinary(JSON.stringify(result.details));
    for (const item of result.details.attachments) {
      if (item.kind === "image") assert.equal("dataUrl" in item, false);
      else for (const slide of item.slides) assert.equal("dataUrl" in slide, false);
    }
  }
});

test("ai image client: OpenAI payload omits response_format and decodes b64_json", async () => {
  const calls: RequestInit[] = [];
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    calls.push(init ?? {});
    return jsonResponse({ data: [{ b64_json: PNG_B64 }] });
  }) as typeof fetch;
  const result = await generateAiImageWithCascade([candidate({})], { prompt: "一只猫", aspectRatio: "3:4" }, { fetchImpl });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.providerId, "prov");
  assert.equal(result.mime, "image/png");
  assert.equal(result.width, 1);
  assert.equal(urls[0], "https://api.openai.com/v1/images/generations");
  const body = JSON.parse(String(calls[0]!.body)) as Record<string, unknown>;
  assert.equal("response_format" in body, false);
  assert.equal(body.size, "1024x1536");
  assert.equal((calls[0]!.headers as Record<string, string>).Authorization, "Bearer sk-test-openai");
});

test("ai image client: SiliconFlow sends image_size/batch_size and downloads the https URL", async () => {
  const urls: string[] = [];
  const bodies: Array<Record<string, unknown>> = [];
  const responses = [jsonResponse({ images: [{ url: "https://cdn.example.com/img.png" }] }), bytesResponse(PNG_BYTES)];
  let index = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    urls.push(String(input));
    if (init?.body) bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
    return responses[index++]!;
  }) as typeof fetch;
  const flow = candidate({
    id: "sf", presetId: "siliconflow", name: "SiliconFlow", protocol: "siliconflow",
    baseUrl: "https://api.siliconflow.cn/v1", apiKey: "sk-test-sf", model: "black-forest-labs/FLUX.1-schnell",
  });
  const result = await generateAiImageWithCascade([flow], { prompt: "一只猫", aspectRatio: "3:4" }, { fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(urls[0], "https://api.siliconflow.cn/v1/images/generations");
  assert.equal(urls[1], "https://cdn.example.com/img.png");
  assert.equal(bodies[0]!.image_size, "768x1024");
  assert.equal(bodies[0]!.batch_size, 1);
});

test("ai image client: Gemini uses x-goog-api-key and inlineData responseModalities", async () => {
  let seen: { url: string; init?: RequestInit } | null = null;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seen = { url: String(input), init };
    return jsonResponse({ candidates: [{ content: { parts: [{ inlineData: { data: PNG_B64 } }] } }] });
  }) as typeof fetch;
  const gemini = candidate({
    id: "g", presetId: "google", name: "Gemini", protocol: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com", apiKey: "sk-test-gemini", model: "gemini-2.5-flash-image",
  });
  const result = await generateAiImageWithCascade([gemini], { prompt: "一只猫", aspectRatio: "1:1" }, { fetchImpl });
  assert.equal(result.ok, true);
  const request = seen as unknown as { url: string; init?: RequestInit };
  assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent");
  assert.equal((request.init!.headers as Record<string, string>)["x-goog-api-key"], "sk-test-gemini");
  const body = JSON.parse(String(request.init!.body)) as { generationConfig: { responseModalities: string[] } };
  assert.deepEqual(body.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
});

test("ai image client: cascade fails over to the next provider after an HTTP error", async () => {
  const responses = [failureResponse(500), jsonResponse({ data: [{ b64_json: PNG_B64 }] })];
  let index = 0;
  const fetchImpl = (async () => responses[index++]!) as typeof fetch;
  const first = candidate({ id: "broken", name: "Broken" });
  const second = candidate({ id: "healthy", name: "Healthy" });
  const result = await generateAiImageWithCascade([first, second], { prompt: "一只猫" }, { fetchImpl });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.providerId, "healthy");
});

test("ai image client: DeepSeek infers no image protocol and empty cascades explain why", async () => {
  assert.equal(inferImageProtocol("deepseek", "https://api.deepseek.com/v1"), null);
  assert.equal(inferImageProtocol("openai", "https://api.openai.com/v1"), "openai");
  assert.equal(mapAspectToSize("3:4", "siliconflow"), "768x1024");
  assert.equal(mapAspectToSize("1:1", "gemini"), "1:1");
  assert.equal(mapAspectToSize("9:16", "openai"), "1024x1536");
  const empty = await generateAiImageWithCascade([], { prompt: "一只猫" });
  assert.equal(empty.ok, false);
  if (!empty.ok) assert.ok(empty.reason.includes("未配置支持生图的模型"));
});

test("multimodal host: renders local card pages to real PNGs under agent-previews", async () => {
  const dataDir = await tempDataDir();
  try {
    const host = createAgentMultimodalHost(makeDeps(makeVault(), dataDir));
    const details = await host.generateCardImages({ markdown: "### 小标题\n\n正文一句话", theme: "apple", maxPages: 2 });
    assert.ok(details.attachments.length >= 1);
    const previewRoot = path.join(dataDir, AGENT_PREVIEWS_DIRNAME);
    for (const attachment of details.attachments) {
      assert.equal(attachment.source, "local-card");
      assert.ok(attachment.previewPath.startsWith(previewRoot + path.sep));
      assert.equal(fs.existsSync(attachment.previewPath), true);
      assert.equal("dataUrl" in attachment, false);
    }
  } finally {
    await fs.promises.rm(dataDir, { recursive: true, force: true });
  }
});

test("multimodal host: DeepSeek-only yields a local-fallback card with a Chinese reason", async () => {
  const dataDir = await tempDataDir();
  try {
    const vault = makeVault();
    await saveLlmProvider(vault, {
      presetId: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com",
      model: "deepseek-chat", apiKey: "sk-test-deepseek", activate: true,
    });
    const host = createAgentMultimodalHost(makeDeps(vault, dataDir));
    const details = await host.generateAiImage({
      prompt: "小红书封面：桌面上的咖啡与笔记本", aspectRatio: "3:4", fallbackTheme: "apple",
    });
    assert.ok(details.fallbackReason);
    assert.ok(details.fallbackReason.includes("DeepSeek"));
    assert.ok(details.fallbackReason.includes("不支持生图"));
    const [attachment] = details.attachments;
    assert.equal(attachment!.kind, "image");
    if (attachment!.kind === "image") {
      assert.equal(attachment.source, "local-fallback");
      assert.equal(fs.existsSync(attachment.previewPath), true);
    }
  } finally {
    await fs.promises.rm(dataDir, { recursive: true, force: true });
  }
});

test("multimodal host: composeVideoStoryboard writes one PNG per slide and prunes the LRU cache", async () => {
  const dataDir = await tempDataDir();
  try {
    const previewRoot = path.join(dataDir, AGENT_PREVIEWS_DIRNAME);
    await fs.promises.mkdir(previewRoot, { recursive: true });
    const stale = new Date(Date.now() - 86_400_000);
    for (let i = 0; i < 105; i += 1) {
      const file = path.join(previewRoot, `stale-${i}.png`);
      await fs.promises.writeFile(file, PNG_BYTES);
      await fs.promises.utimes(file, stale, stale);
    }
    const host = createAgentMultimodalHost(makeDeps(makeVault(), dataDir));
    const details = await host.composeVideoStoryboard({
      title: "三分钟讲清 AI 写作", aspect: "9:16", theme: "ink", secondsPerSlide: 2,
      slides: [{ heading: "开场", body: "先抛结论" }, { heading: "实测", body: "再给证据" }],
    });
    const [board] = details.attachments;
    assert.equal(board!.kind, "storyboard");
    if (board!.kind === "storyboard") {
      assert.equal(board.source, "local-storyboard");
      assert.equal(board.slides.length, 2);
      for (const slide of board.slides) assert.equal(fs.existsSync(slide.previewPath), true);
    }
    assert.equal((await fs.promises.readdir(previewRoot)).length, MAX_AGENT_PREVIEW_FILES);
  } finally {
    await fs.promises.rm(dataDir, { recursive: true, force: true });
  }
});

function toolEndEvent(attachments: unknown[]): PiAgentProgressEvent {
  return {
    type: "tool_end", sessionId: "s1", toolCallId: "c1", toolName: "generate_card_images",
    isError: false, result: { content: [], details: { attachments } },
  };
}

test("extractAgentAttachments hydrates allowlisted previews and rejects path traversal", async () => {
  const dataDir = await tempDataDir();
  try {
    const previewRoot = path.join(dataDir, AGENT_PREVIEWS_DIRNAME);
    await fs.promises.mkdir(previewRoot, { recursive: true });
    const inside = path.join(previewRoot, "safe.png");
    await fs.promises.writeFile(inside, PNG_BYTES);
    const base = { kind: "image", title: "卡片", fileUrl: "file:///x", width: 1, height: 1, source: "local-card", suggestedFileName: "x.png" };
    const events = [toolEndEvent([
      { ...base, id: "safe", previewPath: inside, mime: "image/png" },
      { ...base, id: "evil", previewPath: "/etc/passwd", mime: "image/png" },
      { ...base, id: "evil-rel", previewPath: "../../etc/passwd", mime: "image/png" },
    ])];
    const out = await extractAgentAttachments(events, dataDir);
    assert.equal(out.length, 1);
    const [only] = out;
    assert.equal(only!.id, "safe");
    if (only!.kind === "image") {
      assert.ok(only.dataUrl?.startsWith("data:image/png;base64,"));
    }

    const oversized = path.join(previewRoot, "huge.png");
    await fs.promises.writeFile(oversized, Buffer.alloc(MAX_IPC_IMAGE_BYTES + 1));
    const big = await extractAgentAttachments(
      [toolEndEvent([{ ...base, id: "huge", previewPath: oversized, mime: "image/png" }])],
      dataDir,
    );
    assert.equal(big.length, 1);
    if (big[0]!.kind === "image") assert.equal(big[0]!.dataUrl, undefined);
  } finally {
    await fs.promises.rm(dataDir, { recursive: true, force: true });
  }
});

test("extractAgentAttachments caps at 12 items and hydrates only valid storyboard slides", async () => {
  const dataDir = await tempDataDir();
  try {
    const previewRoot = path.join(dataDir, AGENT_PREVIEWS_DIRNAME);
    await fs.promises.mkdir(previewRoot, { recursive: true });
    const inside = path.join(previewRoot, "slide.png");
    await fs.promises.writeFile(inside, PNG_BYTES);
    const base = { kind: "image", title: "卡片", fileUrl: "file:///x", width: 1, height: 1, source: "local-card", suggestedFileName: "x.png" };
    const many = Array.from({ length: 13 }, (_, i) => ({ ...base, id: `img-${i}`, previewPath: inside, mime: "image/png" }));
    const capped = await extractAgentAttachments([toolEndEvent(many)], dataDir);
    assert.equal(capped.length, MAX_IPC_ATTACHMENTS);

    const slides = [
      { index: 0, heading: "一", previewPath: inside, fileUrl: "file:///x", width: 1, height: 1 },
      { index: 1, heading: "二", previewPath: "/etc/passwd", fileUrl: "file:///y", width: 1, height: 1 },
    ];
    const board = {
      id: "sb", kind: "storyboard", title: "分镜", aspect: "9:16", secondsPerSlide: 2,
      source: "local-storyboard", slides,
    };
    const out = await extractAgentAttachments([toolEndEvent([board])], dataDir);
    assert.equal(out.length, 1);
    const [storyboard] = out;
    assert.equal(storyboard!.kind, "storyboard");
    if (storyboard!.kind === "storyboard") {
      assert.equal(storyboard.slides.length, 1);
      assert.ok(storyboard.slides[0]!.dataUrl?.startsWith("data:image/png;base64,"));
    }
  } finally {
    await fs.promises.rm(dataDir, { recursive: true, force: true });
  }
});
