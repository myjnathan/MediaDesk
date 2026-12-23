import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { useAppStore } from "../apps/desktop/src/renderer-react/state/app-store.ts";
import {
  identityStatusText,
  modelStatusText,
  type LlmStatus,
} from "../apps/desktop/src/renderer-react/domain/model-status.ts";

type Payload = Record<string, unknown>;
type Result = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string } };
type Handler = (channel: string, payload: Payload) => unknown;

const ok = (data: unknown): Result => ({ ok: true, data });
const fail = (message: string): Result => ({ ok: false, error: { code: "EDIT_FAILED", message } });
let handler: Handler = () => fail("未处理");

async function invoke(channel: string, payload?: unknown): Promise<unknown> {
  return handler(channel, payload && typeof payload === "object" ? payload as Payload : {});
}

(globalThis as unknown as { window: { creatorhub: { invoke: typeof invoke } } }).window = {
  creatorhub: { invoke },
};

const CONFIGURED = {
  configured: true,
  model: "deepseek-chat",
  baseUrl: "http://127.0.0.1:9/v1",
  temperature: 0.2,
  apiKeyPreview: "sk-1****",
};
const UNCONFIGURED = {
  configured: false,
  model: "",
  baseUrl: "",
  temperature: 0.2,
  apiKeyPreview: "",
};
const ACCOUNT = { currentId: null, currentName: "默认账号", accounts: [{ id: null, name: "默认账号", builtin: true }] };
const PROVIDERS = {
  activeId: "p1",
  providers: [{
    id: "p1",
    name: "本地",
    baseUrl: "http://127.0.0.1:9/v1",
    model: "deepseek-chat",
    apiFormat: "openai-completions",
    hasApiKey: true,
    isActive: true,
  }],
};

function reset(status: LlmStatus = "loading", label = "", activeId: string | null = null): void {
  useAppStore.setState({
    llmStatus: status,
    llmLabel: label,
    llmActiveId: activeId,
    error: "",
    toast: "",
    statusText: "",
    busy: false,
    bilingualList: [],
    bilingualListError: "",
  });
}

beforeEach(() => reset());

test("T11 model and identity status copy never label loading or initial failure as demo", () => {
  assert.equal(modelStatusText("loading", ""), "正在读取模型…");
  assert.equal(modelStatusText("loading", "旧模型"), "正在读取模型…");
  assert.equal(identityStatusText("loading", null), "当前创作身份 · 正在读取模型配置");
  assert.equal(modelStatusText("error", ""), "模型配置待重试");
  assert.equal(identityStatusText("error", "p1"), "当前创作身份 · 模型配置待确认");
  assert.equal(modelStatusText("ready", "演示模式"), "演示模式");
  assert.equal(identityStatusText("ready", null), "当前创作身份 · 仅本机演示空间");
  assert.equal(modelStatusText("ready", "deepseek-chat"), "deepseek-chat");
  assert.equal(identityStatusText("ready", "p1"), "当前创作身份 · 本机工作区，已配置模型");
  for (const [status, label, active] of [
    ["loading", "", null],
    ["error", "", null],
  ] as const) {
    assert.equal(modelStatusText(status, label).includes("演示模式"), false);
    assert.equal(identityStatusText(status, active).includes("演示空间"), false);
  }
});

test("T11 bootstrap holds loading until config resolves and then becomes ready", async () => {
  let releaseConfig!: (value: unknown) => void;
  const pendingConfig = new Promise<unknown>((resolve) => { releaseConfig = resolve; });
  handler = (channel) => {
    if (channel === "llm:get-config") return pendingConfig;
    if (channel === "creator:accounts") return ok(ACCOUNT);
    if (channel === "studio:works") return ok([]);
    if (channel === "llm:providers-list") return ok(PROVIDERS);
    return fail("unexpected");
  };
  reset("loading");
  const booting = useAppStore.getState().bootstrap();
  await Promise.resolve();
  const pending = useAppStore.getState();
  assert.equal(pending.llmStatus, "loading");
  assert.equal(modelStatusText(pending.llmStatus, pending.llmLabel), "正在读取模型…");
  assert.equal(identityStatusText(pending.llmStatus, pending.llmActiveId), "当前创作身份 · 正在读取模型配置");
  releaseConfig(ok(CONFIGURED));
  await booting;
  const ready = useAppStore.getState();
  assert.equal(ready.llmStatus, "ready");
  assert.equal(ready.llmLabel, "deepseek-chat");
  assert.equal(ready.llmActiveId, "p1");
  assert.equal(modelStatusText(ready.llmStatus, ready.llmLabel), "deepseek-chat");
  assert.equal(identityStatusText(ready.llmStatus, ready.llmActiveId), "当前创作身份 · 本机工作区，已配置模型");
});

test("T11 initial config failure becomes retryable error while successful refresh recovers", async () => {
  handler = (channel) => {
    if (channel === "llm:get-config") return fail("读取模型配置失败");
    if (channel === "creator:accounts") return ok(ACCOUNT);
    if (channel === "studio:works") return ok([]);
    if (channel === "llm:providers-list") return ok({ activeId: null, providers: [] });
    return fail("unexpected");
  };
  reset("loading");
  await useAppStore.getState().bootstrap();
  let state = useAppStore.getState();
  assert.equal(state.llmStatus, "error");
  assert.equal(modelStatusText(state.llmStatus, state.llmLabel), "模型配置待重试");
  assert.equal(identityStatusText(state.llmStatus, state.llmActiveId), "当前创作身份 · 模型配置待确认");
  assert.match(state.error, /读取模型配置失败/);
  handler = (channel) => {
    if (channel === "llm:get-config") return ok(UNCONFIGURED);
    if (channel === "llm:providers-list") return ok({ activeId: null, providers: [] });
    return fail("unexpected");
  };
  assert.equal(await useAppStore.getState().refreshLlmLabel(), true);
  state = useAppStore.getState();
  assert.equal(state.llmStatus, "ready");
  assert.equal(state.llmLabel, "演示模式");
  assert.equal(identityStatusText(state.llmStatus, state.llmActiveId), "当前创作身份 · 仅本机演示空间");
});

test("T11 failed refresh after readiness keeps the previous ready label and identity status", async () => {
  reset("ready", "旧模型", "old");
  handler = (channel) => {
    if (channel === "llm:get-config") return fail("刷新模型配置失败");
    if (channel === "llm:providers-list") return ok({ activeId: null, providers: [] });
    return fail("unexpected");
  };
  assert.equal(await useAppStore.getState().refreshLlmLabel(), false);
  const state = useAppStore.getState();
  assert.equal(state.llmStatus, "ready");
  assert.equal(state.llmLabel, "旧模型");
  assert.equal(state.llmActiveId, "old");
  assert.match(state.error, /刷新模型配置失败/);
  assert.equal(identityStatusText(state.llmStatus, state.llmActiveId), "当前创作身份 · 本机工作区，已配置模型");
});
