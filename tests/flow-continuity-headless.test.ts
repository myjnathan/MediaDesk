import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { useAppStore } from "../apps/desktop/src/renderer-react/state/app-store.ts";
import { switchCreatorAccount } from "../apps/desktop/src/renderer-react/state/app-actions.ts";
import { getErrorRecoveryAction } from "../apps/desktop/src/renderer-react/domain/error-recovery.ts";
import { matchFinderSettings } from "../apps/desktop/src/renderer-react/domain/finder-settings.ts";
import { creatorHandlers } from "../apps/desktop/src/main/creator-tools.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";
import type {
  BilingualDocument,
  BilingualSummary,
  GeneratedBilingualEdition,
} from "../apps/desktop/src/shared/bilingual.ts";
import type { CreatorAccountState } from "../apps/desktop/src/shared/creator-account.ts";

type Payload = Record<string, unknown>;
type InvokeResult = { ok: true; data: unknown } | { ok: false; error: { code: string; message: string } };
type Handler = (channel: string, payload: Payload) => unknown;

const calls: Array<{ channel: string; payload: Payload }> = [];
let handler: Handler = () => fail("未处理");

const ok = (data: unknown): InvokeResult => ({ ok: true, data });
const fail = (message = "操作失败"): InvokeResult => ({ ok: false, error: { code: "EDIT_FAILED", message } });

async function invoke(channel: string, payload?: unknown): Promise<unknown> {
  const body = (payload && typeof payload === "object" ? payload : {}) as Payload;
  calls.push({ channel, payload: body });
  return handler(channel, body);
}

(globalThis as unknown as { window: { creatorhub: { invoke: typeof invoke } } }).window = {
  creatorhub: { invoke },
};

const PAGES = [
  { title: "雨停后的侧光", caption: "雨停后先找侧光，让人物与背景分开。", layers: [] },
  { title: "手机放低一点", caption: "手机放低一点，保持地平线水平更稳。", layers: [] },
  { title: "擦干镜头", caption: "最后擦干镜头再按快门，画面更干净。", layers: [] },
  { title: "街角留白", caption: "街角留白三分构图，让画面更有呼吸感。", layers: [] },
];

const XHS_BODY = "雨停后先找侧光，让人物与背景分开。手机放低一点，保持地平线水平。最后擦干镜头再按快门。";

function edition(): GeneratedBilingualEdition {
  return {
    xhs: { title: "雨天手机摄影避坑", body: XHS_BODY, tags: ["摄影", "雨天"], pages: PAGES },
    x: { text: "Three framing habits for rain photos.", posts: ["Three framing habits for rain photos."] },
  };
}

function doc(overrides: {
  id?: string;
  goal?: string;
  xhsApproval?: "approved" | "unapproved";
  xApproval?: "approved" | "unapproved";
} = {}): BilingualDocument {
  const cards = PAGES.map((page, index) => ({
    id: `card-${index + 1}`,
    title: page.title,
    caption: page.caption,
    layers: page.layers,
  }));
  return {
    schemaVersion: 1,
    id: overrides.id ?? "1700000000000-abcdef",
    goal: overrides.goal ?? "雨天手机摄影",
    createdAt: "2026-12-22T01:00:00.000Z",
    updatedAt: "2026-12-22T01:00:00.000Z",
    notice: "",
    sources: [],
    xhs: {
      title: "雨天手机摄影避坑",
      body: XHS_BODY,
      tags: ["摄影", "雨天"],
      cards,
      revision: 1,
      approval: overrides.xhsApproval ?? "unapproved",
      history: [],
    },
    x: {
      text: "Three framing habits for rain photos.",
      posts: ["Three framing habits for rain photos."],
      includeCards: false,
      cards: [],
      revision: 1,
      approval: overrides.xApproval ?? "unapproved",
      history: [],
    },
  };
}

function summary(overrides: {
  id?: string;
  xhsApproval?: "approved" | "unapproved";
  xApproval?: "approved" | "unapproved";
} = {}): BilingualSummary {
  return {
    id: overrides.id ?? "1700000000000-abcdef",
    goal: "雨天手机摄影",
    updatedAt: "2026-12-22T01:00:00.000Z",
    xhs: {
      title: "雨天手机摄影避坑",
      revision: 1,
      approval: overrides.xhsApproval ?? "unapproved",
      cards: 4,
    },
    x: {
      text: "Three framing habits for rain photos.",
      revision: 1,
      approval: overrides.xApproval ?? "unapproved",
      posts: 1,
    },
  };
}

function account(id: string | null, name: string): CreatorAccountState {
  return {
    currentId: id,
    currentName: name,
    accounts: [
      { id: null, name: "默认账号", builtin: true },
      ...(id ? [{ id, name, builtin: false }] : []),
    ],
  };
}

function resetStore(): void {
  calls.length = 0;
  handler = () => fail("未处理");
  useAppStore.setState({
    area: "home",
    mode: "A",
    viewTab: "xhs",
    cardIndex: 0,
    conversationWidth: 32,
    drawer: null,
    activeWorkId: null,
    fullscreen: false,
    doc: null,
    bilingualList: [],
    account: null,
    llmLabel: "演示模式",
    llmActiveId: null,
    llmStatus: "ready",
    chatMessages: [],
    attachedRefs: [],
    busy: false,
    statusText: "",
    toast: "",
    error: "",
    partnerName: "Muse",
    partnerSkin: "red-panda",
    partnerSize: 1,
  });
}

beforeEach(resetStore);

test("T01 refreshLlmLabel reports config failure and syncs success", async () => {
  useAppStore.setState({ llmLabel: "旧模型", llmActiveId: "old" });
  handler = (channel) =>
    channel === "llm:get-config"
      ? fail("读取模型配置失败")
      : channel === "llm:providers-list"
        ? ok({ activeId: null, providers: [] })
        : fail();
  let rejected = false;
  let outcome: unknown;
  try {
    outcome = await useAppStore.getState().refreshLlmLabel();
  } catch {
    rejected = true;
  }
  assert.ok(
    rejected || outcome === false,
    `refreshLlmLabel must surface llm:get-config failure instead of resolving undefined (got ${String(outcome)})`,
  );
  assert.equal(useAppStore.getState().llmLabel, "旧模型");

  handler = (channel) =>
    channel === "llm:get-config"
      ? ok({
          configured: true,
          model: "新模型",
          baseUrl: "http://127.0.0.1:9/v1",
          temperature: 0.2,
          apiKeyPreview: "sk-1****",
        })
      : channel === "llm:providers-list"
        ? ok({
            activeId: "p1",
            providers: [{
              id: "p1",
              name: "本地",
              baseUrl: "http://127.0.0.1:9/v1",
              model: "新模型",
              apiFormat: "openai-completions",
              hasApiKey: true,
              isActive: true,
            }],
          })
        : fail();
  await useAppStore.getState().refreshLlmLabel();
  assert.equal(useAppStore.getState().llmLabel, "新模型");
  assert.equal(useAppStore.getState().llmActiveId, "p1");
});

test("T02 attached refs ride generation payload, clear on success and stay on failure", async () => {
  const ref = {
    id: "lib:folderA/note.md",
    label: "note.md",
    text: "文件夹A的授权原文",
    source: "授权文件夹《A》 · note.md",
  };
  const payloads: Payload[] = [];
  const saved = doc({ id: "1700000000001-aaaaaa" });
  handler = (channel, payload) => {
    if (channel !== "studio:works") return fail();
    if (payload.op === "story-bilingual") {
      payloads.push(payload);
      return ok({ edition: edition(), notice: "", sources: [] });
    }
    if (payload.op === "bilingual-save") return ok(saved);
    if (payload.op === "bilingual-list") return ok([summary({ id: saved.id })]);
    return fail();
  };
  useAppStore.getState().addAttachedRef(ref);
  await useAppStore.getState().generateBilingual("用文件夹A做图文");
  const sent = payloads[0];
  const attachment = sent && sent.attachment && typeof sent.attachment === "object"
    ? (sent.attachment as { localText?: string })
    : null;
  assert.ok(
    attachment && String(attachment.localText).includes("文件夹A的授权原文"),
    "generation payload must carry attached ref text",
  );
  assert.deepEqual(useAppStore.getState().attachedRefs, []);
  assert.equal(useAppStore.getState().doc?.id, saved.id);

  useAppStore.getState().addAttachedRef(ref);
  handler = (channel, payload) =>
    channel === "studio:works" && payload.op === "story-bilingual" ? fail("生成失败") : fail();
  await useAppStore.getState().generateBilingual("再次生成");
  assert.equal(useAppStore.getState().attachedRefs.length, 1, "failure must retain attached refs");
  assert.equal(useAppStore.getState().doc?.id, saved.id, "failure must keep the previous doc");
  assert.ok(
    useAppStore.getState().chatMessages.some((message) => message.role === "assistant" && message.text.includes("生成失败")),
  );
});

test("T03 generateBilingual and openBilingual reset workspace mode to A", async () => {
  const saved = doc({ id: "1700000000002-bbbbbb" });
  handler = (channel, payload) => {
    if (channel !== "studio:works") return fail();
    if (payload.op === "story-bilingual") return ok({ edition: edition(), notice: "", sources: [] });
    if (payload.op === "bilingual-save") return ok(saved);
    if (payload.op === "bilingual-list") return ok([summary({ id: saved.id })]);
    if (payload.op === "bilingual-load") return ok(saved);
    return fail();
  };
  useAppStore.setState({ mode: "C", viewTab: "video" });
  await useAppStore.getState().generateBilingual("生成新作品");
  assert.equal(useAppStore.getState().mode, "A", "new generation must start in Mode A");
  useAppStore.setState({ mode: "B" });
  await useAppStore.getState().openBilingual(saved.id);
  assert.equal(useAppStore.getState().mode, "A", "opening a work must return to Mode A");
});

test("T04 approving X edition updates document and bilingual list", async () => {
  const pending = doc({ id: "1700000000003-cccccc", xApproval: "unapproved" });
  const approved = doc({ id: pending.id, xApproval: "approved" });
  useAppStore.setState({
    bilingualList: [summary({ id: pending.id, xApproval: "unapproved" })],
  });
  handler = (channel, payload) => {
    if (channel !== "studio:works") return fail();
    if (payload.op === "bilingual-load") return ok(pending);
    if (payload.op === "bilingual-approve") return ok(approved);
    if (payload.op === "bilingual-list") return ok([summary({ id: pending.id, xApproval: "approved" })]);
    return fail();
  };
  await useAppStore.getState().openBilingual(pending.id);
  assert.equal(useAppStore.getState().viewTab, "xhs");
  const next = await useAppStore.getState().approveEdition("x", pending.x.revision);
  assert.equal(next?.x.approval, "approved");
  assert.equal(useAppStore.getState().doc?.x.approval, "approved");
  assert.equal(
    useAppStore.getState().bilingualList[0]?.x.approval,
    "approved",
    "bilingualList must refresh after approving the X edition",
  );
});

test("T05 approveEdition and deliverBatch refresh bilingual-list", async () => {
  const current = doc({ id: "1700000000004-dddddd" });
  const approvedX = doc({ id: current.id, xApproval: "approved" });
  let listCalls = 0;
  handler = (channel, payload) => {
    if (channel !== "studio:works") return fail();
    if (payload.op === "bilingual-approve") return ok(approvedX);
    if (payload.op === "bilingual-deliver") {
      return ok({
        results: [{
          target: "x-en",
          state: "done",
          message: "已记录本地交接。",
          submitted: true,
          reused: false,
          revision: 1,
          version: "v1",
        }],
      });
    }
    if (payload.op === "bilingual-list") {
      listCalls += 1;
      return ok([summary({ id: current.id, xApproval: "approved" })]);
    }
    return fail();
  };
  useAppStore.setState({ doc: current, mode: "A" });
  await useAppStore.getState().approveEdition("x", current.x.revision);
  const afterApprove = listCalls;
  assert.ok(afterApprove >= 1, `approveEdition must refresh bilingual-list (called ${afterApprove})`);
  await useAppStore.getState().deliverBatch(["x-en"]);
  assert.ok(
    listCalls > afterApprove,
    `deliverBatch must refresh bilingual-list (called ${listCalls}, before ${afterApprove})`,
  );
});

test("T06 navigation and new chat clear stale toast", async () => {
  useAppStore.getState().showToast("旧提示");
  useAppStore.getState().setArea("sources");
  assert.equal(useAppStore.getState().toast, "", "changing area must clear the stale toast");
  resetStore();
  useAppStore.getState().showToast("旧提示2");
  useAppStore.getState().startNewChat();
  assert.equal(useAppStore.getState().toast, "", "starting a new chat must clear the stale toast");
});

test("T07 switching creator account during generation cannot pollute the new identity", async () => {
  const secret = "old-account-secret";
  const saved = doc({ id: "1700000000005-eeeeee", goal: secret });
  let storyStarted: (() => void) | null = null;
  const started = new Promise<void>((resolve) => {
    storyStarted = resolve;
  });
  const gateHandle: { release?: (value: InvokeResult) => void } = {};
  const gate = new Promise<InvokeResult>((resolve) => {
    gateHandle.release = resolve;
  });
  const first = account("acc1", "第一身份");
  const second = account("acc2", "第二身份");
  useAppStore.setState({ account: first });
  handler = (channel, payload) => {
    if (channel === "creator:accounts") return payload.op === "select" ? ok(second) : ok(first);
    if (channel !== "studio:works") return fail();
    if (payload.op === "story-bilingual") {
      storyStarted?.();
      return gate;
    }
    if (payload.op === "bilingual-save") return ok(saved);
    if (payload.op === "bilingual-list") return ok([]);
    return fail();
  };
  const generation = useAppStore.getState().generateBilingual(secret);
  await started;
  assert.equal(useAppStore.getState().busy, true);
  let switchState: "resolved" | "rejected" | "waiting" = "waiting";
  const switching = switchCreatorAccount({ op: "select", id: "acc2" }).then(
    () => {
      switchState = "resolved";
    },
    () => {
      switchState = "rejected";
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  gateHandle.release?.(ok({ edition: edition(), notice: "", sources: [] }));
  await generation;
  await Promise.race([switching, new Promise((resolve) => setTimeout(resolve, 200))]);
  if (switchState === "waiting") await switching;
  const after = useAppStore.getState();
  const switched = after.account?.currentId === "acc2";
  const leaked = Boolean(after.doc && JSON.stringify(after.doc).includes(secret))
    || after.chatMessages.some((message) => JSON.stringify(message).includes(secret));
  assert.equal(
    switched && leaked,
    false,
    `stale generation leaked into account ${String(after.account?.currentId)}`,
  );
});

test("T08 error recovery maps search and model errors to the right drawer stack target", () => {
  assert.deepEqual(
    getErrorRecoveryAction("已关闭联网检索，未调用模型或检索。请先在「设置 → 工具中心 → 联网检索」中开启。"),
    { label: "前往开启联网检索", drawer: "tools" },
  );
  assert.deepEqual(
    getErrorRecoveryAction("请先在「工具中心 → 联网检索」中配置搜索密钥"),
    { label: "前往开启联网检索", drawer: "tools" },
  );
  assert.deepEqual(
    getErrorRecoveryAction("请先在设置中配置模型。"),
    { label: "前往配置模型 API", drawer: "api" },
  );
  assert.deepEqual(
    getErrorRecoveryAction("模型鉴权失败，请在「API 与密钥」中检查密钥和访问权限。"),
    { label: "前往配置模型 API", drawer: "api" },
  );
  assert.equal(getErrorRecoveryAction("网络临时超时，请重试。"), null);
  assert.equal(getErrorRecoveryAction(""), null);

  resetStore();
  const action = getErrorRecoveryAction("已关闭联网检索，未调用模型或检索。");
  assert.ok(action);
  useAppStore.getState().pushDrawer(action.drawer);
  assert.equal(useAppStore.getState().drawer, "tools");
  assert.deepEqual(useAppStore.getState().drawerStack, ["tools"]);
  useAppStore.getState().popDrawer();
  assert.equal(useAppStore.getState().drawer, null);
});

test("T09 tools return follows source and saved search key can be cleared safely", async (t) => {
  resetStore();
  useAppStore.getState().setDrawer("settings");
  useAppStore.getState().pushDrawer("tools");
  assert.deepEqual(useAppStore.getState().drawerStack, ["settings", "tools"]);
  useAppStore.getState().popDrawer();
  assert.equal(useAppStore.getState().drawer, "settings");
  useAppStore.getState().setDrawer("tools");
  useAppStore.getState().popDrawer();
  assert.equal(useAppStore.getState().drawer, null);
  assert.deepEqual(matchFinderSettings("联网检索").map((item) => item.id), ["tools"]);
  assert.equal(matchFinderSettings("不存在的设置项").length, 0);

  const dataDir = await mkdtemp(join(tmpdir(), "flow-search-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let config = { disabled: [], custom: [], memoryEnabled: false, searchMode: "auto", searchProvider: "deepseek" };
  const secrets = new Map<string, string>([["creator.search.deepseek", "fixture-search-key"]]);
  let flushFails = true;
  const deps = {
    dataDir,
    storage: {
      readJson: async () => config,
      writeJson: async (_key: string, value: typeof config) => { config = structuredClone(value); },
    },
    vault: {
      getSecret: (key: string) => secrets.get(key) ?? null,
      setSecret: (key: string, value: string) => { secrets.set(key, value); },
      deleteSecret: (key: string) => secrets.delete(key),
      flush: async () => { if (flushFails) throw new Error("磁盘已满"); },
    },
  } as unknown as DesktopIpcDependencies;
  const call = creatorHandlers(deps)["creator:tools"]!;
  const before = await call({ op: "read" });
  assert.ok(before.ok);
  assert.equal((before.data as { hasKey: boolean }).hasKey, true);
  const failedClear = await call({ op: "clear-search-key" });
  assert.equal(failedClear.ok, false);
  assert.equal(secrets.get("creator.search.deepseek"), "fixture-search-key");
  const afterFailure = await call({ op: "read" });
  assert.ok(afterFailure.ok);
  assert.equal((afterFailure.data as { hasKey: boolean }).hasKey, true);
  flushFails = false;
  const cleared = await call({ op: "clear-search-key" });
  assert.ok(cleared.ok, cleared.ok ? "" : cleared.error.message);
  assert.equal((cleared.data as { hasKey: boolean }).hasKey, false);
  assert.equal(secrets.has("creator.search.deepseek"), false);
  assert.equal(JSON.stringify(cleared).includes("fixture-search-key"), false);
  const again = await call({ op: "clear-search-key" });
  assert.ok(again.ok);
  assert.equal((again.data as { hasKey: boolean }).hasKey, false);
  assert.equal(config.searchProvider, "deepseek");
  assert.equal(config.searchMode, "auto");
});
