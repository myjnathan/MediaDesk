import assert from "node:assert/strict";
import test from "node:test";
import { useAppStore } from "../apps/desktop/src/renderer-react/state/app-store.ts";

type Payload = Record<string, unknown>;
type Handler = (payload: Payload) => unknown;
const UNKNOWN = "上次模型请求结果未知，可能已经计费。为避免重复扣费已停止自动重试，请核对模型用量后明确选择重试。";
const ok = (data: unknown) => ({ ok: true, data });
const fail = (message: string, code = "EDIT_FAILED") => ({ ok: false, error: { code, message } });
const confirmRequired = (message: string) => fail(message, "CONFIRM_RETRY_REQUIRED");
let handler: Handler = () => fail("unhandled");
const calls: Array<{ channel: string; payload: Payload }> = [];

(globalThis as unknown as {
  window: { creatorhub: { invoke: (channel: string, payload: Payload) => unknown } };
}).window = {
  creatorhub: {
    invoke: (channel, payload) => {
      calls.push({ channel, payload });
      return Promise.resolve(handler(payload));
    },
  },
};

function reset(): void {
  calls.length = 0;
  useAppStore.setState({
    accountEpoch: 0,
    doc: null,
    chatMessages: [],
    attachedRefs: [],
    busy: false,
    statusText: "",
    error: "",
    toast: "",
    storyRetry: null,
    storyRetryConfirmed: false,
    attachmentRevocationEpoch: 0,
    revokedFolderEpochs: {},
    bilingualList: [],
    bilingualListError: "",
  });
}

test("unknown result requires explicit acknowledgment and retries the same goal without a duplicate user message", async () => {
  reset();
  useAppStore.setState({
    attachedRefs: [{ id: "ref-a", label: "资料 A", text: "原资料 A", source: "library" }],
  });
  let storyCalls = 0;
  let listCalls = 0;
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      storyCalls += 1;
      if (storyCalls === 1) return confirmRequired(UNKNOWN);
      return ok({ edition: { xhs: {}, x: {} }, toolCalls: [], sources: [], notice: "" });
    }
    if (payload.op === "bilingual-save") {
      return ok({ id: "saved-confirmed", xhs: { title: "确认后的作品", cards: [] }, x: {} });
    }
    if (payload.op === "bilingual-list") {
      listCalls += 1;
      return ok([]);
    }
    return fail("unhandled");
  };
  const store = useAppStore.getState();
  await store.generateBilingual("  原始 目标  ");
  let state = useAppStore.getState();
  assert.equal(calls[0]?.payload.goal, "原始 目标");
  assert.equal("confirmRetry" in (calls[0]?.payload ?? {}), false);
  assert.deepEqual(calls[0]?.payload.attachment, { localText: "原资料 A" });
  assert.equal(state.error, UNKNOWN);
  assert.deepEqual(state.storyRetry, {
    goal: "原始 目标", message: UNKNOWN, localText: "原资料 A", refs: [{ id: "ref-a", text: "原资料 A" }],
  });
  assert.equal(state.storyRetryConfirmed, false);
  assert.deepEqual(state.chatMessages.map((message) => message.role), ["user", "assistant"]);

  await state.retryStoryGeneration();
  assert.equal(storyCalls, 1, "unconfirmed retry must not call the model");
  useAppStore.setState({
    attachedRefs: [{ id: "ref-b", label: "资料 B", text: "不同资料 B", source: "library" }],
  });
  state = useAppStore.getState();
  state.setStoryRetryConfirmed(true);
  await useAppStore.getState().retryStoryGeneration();
  const storyPayloads = calls.filter((entry) => entry.payload.op === "story-bilingual").map((entry) => entry.payload);
  assert.equal(storyPayloads.length, 2);
  assert.deepEqual(storyPayloads[1], {
    op: "story-bilingual", goal: "原始 目标", confirmRetry: true,
    attachment: { localText: "原资料 A" },
  });
  state = useAppStore.getState();
  assert.equal(state.error, "");
  assert.equal(state.storyRetry, null);
  assert.equal(state.storyRetryConfirmed, false);
  assert.equal(state.doc?.id, "saved-confirmed");
  assert.deepEqual(state.attachedRefs, [{ id: "ref-b", label: "资料 B", text: "不同资料 B", source: "library" }]);
  assert.equal(state.chatMessages.filter((message) => message.role === "user").length, 1);
  assert.match(state.chatMessages.at(-1)?.text ?? "", /已完成小红书四页图文/);
  assert.ok(listCalls >= 1);
});

test("confirmed retry consumes only snapshot refs and keeps refs added while awaiting acknowledgment", async () => {
  reset();
  const refA = { id: "ref-a", label: "资料 A", text: "原资料 A", source: "library" };
  const refB = { id: "ref-b", label: "资料 B", text: "原资料 B", source: "library" };
  const refC = { id: "ref-c", label: "资料 C", text: "新资料 C", source: "library" };
  useAppStore.setState({ attachedRefs: [refA, refB] });
  let storyCalls = 0;
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      storyCalls += 1;
      return storyCalls === 1
        ? confirmRequired(UNKNOWN)
        : ok({ edition: { xhs: {}, x: {} }, toolCalls: [], sources: [], notice: "" });
    }
    if (payload.op === "bilingual-save") {
      return ok({ id: "saved-scope", xhs: { title: "引用范围", cards: [] }, x: {} });
    }
    if (payload.op === "bilingual-list") return ok([]);
    return fail("unhandled");
  };
  await useAppStore.getState().generateBilingual("带两份资料的目标");
  useAppStore.setState({ attachedRefs: [refA, refB, refC] });
  useAppStore.getState().setStoryRetryConfirmed(true);
  await useAppStore.getState().retryStoryGeneration();
  const retry = calls.filter((entry) => entry.payload.op === "story-bilingual").at(-1)?.payload;
  assert.deepEqual(retry, {
    op: "story-bilingual",
    goal: "带两份资料的目标",
    confirmRetry: true,
    attachment: { localText: "原资料 A\n\n原资料 B" },
  });
  assert.deepEqual(useAppStore.getState().attachedRefs, [refC]);
  assert.equal(useAppStore.getState().storyRetry, null);
});

test("confirmed retry keeps a same-id reference whose text changed after failure", async () => {
  reset();
  const original = { id: "ref-same", label: "资料", text: "旧文本", source: "library" };
  const updated = { ...original, text: "新文本" };
  useAppStore.setState({ attachedRefs: [original] });
  let storyCalls = 0;
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      storyCalls += 1;
      return storyCalls === 1
        ? confirmRequired(UNKNOWN)
        : ok({ edition: { xhs: {}, x: {} }, toolCalls: [], sources: [], notice: "" });
    }
    if (payload.op === "bilingual-save") {
      return ok({ id: "saved-same-id", xhs: { title: "同 ID 新文本", cards: [] }, x: {} });
    }
    if (payload.op === "bilingual-list") return ok([]);
    return fail("unhandled");
  };
  await useAppStore.getState().generateBilingual("同 ID 更新测试");
  useAppStore.setState({ attachedRefs: [updated] });
  useAppStore.getState().setStoryRetryConfirmed(true);
  await useAppStore.getState().retryStoryGeneration();
  const retry = calls.filter((entry) => entry.payload.op === "story-bilingual").at(-1)?.payload;
  assert.deepEqual(retry, {
    op: "story-bilingual",
    goal: "同 ID 更新测试",
    confirmRetry: true,
    attachment: { localText: "旧文本" },
  });
  assert.deepEqual(useAppStore.getState().attachedRefs, [updated]);
});

test("revoking a folder removes its pending snapshot refs and requires fresh acknowledgment", async () => {
  reset();
  const refA = { id: "lib:folder-a/note.md", label: "A", text: "已撤权资料 A", source: "授权文件夹《A》" };
  const refB = { id: "lib:folder-b/note.md", label: "B", text: "仍授权资料 B", source: "授权文件夹《B》" };
  useAppStore.setState({ attachedRefs: [refA, refB] });
  let storyCalls = 0;
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      storyCalls += 1;
      return storyCalls === 1
        ? confirmRequired(UNKNOWN)
        : ok({ edition: { xhs: {}, x: {} }, toolCalls: [], sources: [], notice: "" });
    }
    if (payload.op === "bilingual-save") {
      return ok({ id: "saved-revoked", xhs: { title: "撤权后的范围", cards: [] }, x: {} });
    }
    if (payload.op === "bilingual-list") return ok([]);
    return fail("unhandled");
  };
  await useAppStore.getState().generateBilingual("撤权范围测试");
  useAppStore.getState().setStoryRetryConfirmed(true);
  useAppStore.getState().removeAttachedRefsForFolder("folder-a");
  let state = useAppStore.getState();
  assert.deepEqual(state.attachedRefs, [refB]);
  assert.deepEqual(state.storyRetry?.refs, [{ id: refB.id, text: refB.text }]);
  assert.equal(state.storyRetry?.localText, refB.text);
  assert.equal(state.storyRetryConfirmed, false);
  await state.retryStoryGeneration();
  assert.equal(storyCalls, 1, "revocation must clear acknowledgment and block retry until rechecked");
  useAppStore.getState().setStoryRetryConfirmed(true);
  await useAppStore.getState().retryStoryGeneration();
  const retry = calls.filter((entry) => entry.payload.op === "story-bilingual").at(-1)?.payload;
  assert.deepEqual(retry, {
    op: "story-bilingual", goal: "撤权范围测试", confirmRetry: true, attachment: { localText: "仍授权资料 B" },
  });
  state = useAppStore.getState();
  assert.deepEqual(state.attachedRefs, []);
  assert.equal(state.storyRetry, null);
});

test("revoking the only pending ref clears confirmation, and in-flight revocation prevents a new snapshot", async () => {
  reset();
  const refA = { id: "lib:folder-a/only.md", label: "A", text: "唯一撤权资料 A", source: "授权文件夹《A》" };
  useAppStore.setState({ attachedRefs: [refA] });
  let callsBefore = 0;
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      callsBefore += 1;
      return confirmRequired(UNKNOWN);
    }
    return fail("unhandled");
  };
  await useAppStore.getState().generateBilingual("唯一资料测试");
  useAppStore.getState().setStoryRetryConfirmed(true);
  useAppStore.getState().removeAttachedRefsForFolder("folder-a");
  let state = useAppStore.getState();
  assert.equal(state.storyRetry, null);
  assert.equal(state.storyRetryConfirmed, false);
  assert.match(state.error, /授权已变更/);
  assert.match(state.chatMessages.at(-1)?.text ?? "", /授权已变更/);
  await state.retryStoryGeneration();
  assert.equal(callsBefore, 1);

  reset();
  useAppStore.setState({ attachedRefs: [refA] });
  let resolveStory!: (value: unknown) => void;
  handler = (payload) => payload.op === "story-bilingual"
    ? new Promise((resolve) => { resolveStory = resolve; })
    : fail("unhandled");
  const generating = useAppStore.getState().generateBilingual("在途撤权测试");
  useAppStore.getState().removeAttachedRefsForFolder("folder-a");
  resolveStory(confirmRequired(UNKNOWN));
  await generating;
  state = useAppStore.getState();
  assert.match(state.error, /授权已变更/);
  assert.match(state.chatMessages.at(-1)?.text ?? "", /授权已变更/);
  assert.equal(state.storyRetry, null, "revocation during flight must not create a retry snapshot from old private text");
  assert.equal(state.storyRetryConfirmed, false);
  await state.retryStoryGeneration();
  assert.equal(calls.filter((entry) => entry.payload.op === "story-bilingual").length, 1);
});

test("revoking a folder invalidates derived wiki refs while keeping unrelated derived topics", async () => {
  reset();
  const fromA = {
    id: "wiki:topic-from-a", label: "A 专题", text: "由 folder-a 资料生成的概览与要点",
    source: "专题 Wiki《A》", folderIds: ["folder-a", "folder-b"],
  };
  const fromB = {
    id: "wiki:topic-from-b", label: "B 专题", text: "仅由 folder-b 资料生成的另一专题",
    source: "专题 Wiki《B》", folderIds: ["folder-b"],
  };
  const legacyUnknown = {
    id: "wiki:legacy-topic", label: "旧专题", text: "缺少依赖来源的旧快照",
    source: "专题 Wiki《旧》",
  };
  useAppStore.setState({ attachedRefs: [fromA, fromB, legacyUnknown] });
  let storyCalls = 0;
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      storyCalls += 1;
      return storyCalls === 1
        ? confirmRequired(UNKNOWN)
        : ok({ edition: { xhs: {}, x: {} }, toolCalls: [], sources: [], notice: "" });
    }
    if (payload.op === "bilingual-save") {
      return ok({ id: "saved-wiki-scope", xhs: { title: "专题撤权", cards: [] }, x: {} });
    }
    if (payload.op === "bilingual-list") return ok([]);
    return fail("unhandled");
  };
  await useAppStore.getState().generateBilingual("专题撤权范围测试");
  useAppStore.getState().setStoryRetryConfirmed(true);
  useAppStore.getState().removeAttachedRefsForFolder("folder-a");
  let state = useAppStore.getState();
  assert.deepEqual(state.attachedRefs, [fromB]);
  assert.deepEqual(state.storyRetry?.refs, [{ id: fromB.id, text: fromB.text, folderIds: ["folder-b"] }]);
  assert.equal(state.storyRetry?.localText, fromB.text);
  assert.equal(state.storyRetryConfirmed, false);
  await state.retryStoryGeneration();
  assert.equal(storyCalls, 1, "derived wiki revocation must require renewed acknowledgment");
  useAppStore.getState().setStoryRetryConfirmed(true);
  await useAppStore.getState().retryStoryGeneration();
  assert.equal(storyCalls, 2);
  assert.deepEqual(calls.filter((entry) => entry.payload.op === "story-bilingual").at(-1)?.payload, {
    op: "story-bilingual", goal: "专题撤权范围测试", confirmRetry: true, attachment: { localText: fromB.text },
  });
  state = useAppStore.getState();
  assert.deepEqual(state.attachedRefs, []);
  assert.equal(state.storyRetry, null);
});

test("full revocation preserves a newer unrelated error instead of overwriting it", async () => {
  reset();
  const refA = { id: "lib:folder-a/only.md", label: "A", text: "唯一撤权资料 A", source: "授权文件夹《A》" };
  useAppStore.setState({ attachedRefs: [refA] });
  handler = (payload) => payload.op === "story-bilingual" ? confirmRequired(UNKNOWN) : fail("unhandled");
  await useAppStore.getState().generateBilingual("错误已被替换测试");
  useAppStore.setState({ error: "新的保存失败" });
  useAppStore.getState().removeAttachedRefsForFolder("folder-a");
  const state = useAppStore.getState();
  assert.equal(state.error, "新的保存失败");
  assert.equal(state.storyRetry, null);
  assert.equal(state.storyRetryConfirmed, false);
});

test("revoking a submitted ref while a story request is in flight discards a successful result without saving", async () => {
  reset();
  const refA = { id: "lib:folder-a/note.md", label: "A", text: "将撤权的资料 A", source: "授权文件夹《A》", folderIds: ["folder-a"] };
  useAppStore.setState({ attachedRefs: [refA] });
  let releaseStory!: (value: unknown) => void;
  let saves = 0;
  handler = (payload) => {
    if (payload.op === "story-bilingual") return new Promise((resolve) => { releaseStory = resolve; });
    if (payload.op === "bilingual-save") { saves += 1; return ok({ id: "should-not-save" }); }
    return fail("unhandled");
  };
  const generating = useAppStore.getState().generateBilingual("在途成功撤权测试");
  useAppStore.getState().removeAttachedRefsForFolder("folder-a");
  releaseStory(ok({ edition: { xhs: { title: "不应保存" }, x: {} }, toolCalls: [], sources: [], notice: "" }));
  await generating;
  const state = useAppStore.getState();
  assert.equal(saves, 0, "discarded in-flight success must not call bilingual-save");
  assert.equal(state.doc, null);
  assert.equal(state.busy, false);
  assert.match(state.error, /授权已变更/);
  assert.match(state.chatMessages.at(-1)?.text ?? "", /在途结果未保存/);
  assert.equal(state.storyRetry, null);
});

test("revoking an unrelated folder keeps an in-flight confirmation and a later unrelated in-flight success", async () => {
  reset();
  const refB = { id: "wiki:topic-b", label: "B 专题", text: "仍授权的 B 专题", source: "专题 Wiki《B》", folderIds: ["folder-b"] };
  useAppStore.setState({ attachedRefs: [refB] });
  let releaseFirst!: (value: unknown) => void;
  let releaseSecond!: (value: unknown) => void;
  let storyCalls = 0;
  let saves = 0;
  let savedPayload: Record<string, unknown> | undefined;
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      storyCalls += 1;
      if (storyCalls === 1) return new Promise((resolve) => { releaseFirst = resolve; });
      if (storyCalls === 2) return new Promise((resolve) => { releaseSecond = resolve; });
      return fail("unexpected story call");
    }
    if (payload.op === "bilingual-save") {
      saves += 1;
      savedPayload = payload as Record<string, unknown>;
      return ok({ id: "saved-unrelated-keep", xhs: { title: "仍可保存", cards: [] }, x: {} });
    }
    if (payload.op === "bilingual-list") return ok([]);
    return fail("unhandled");
  };
  const first = useAppStore.getState().generateBilingual("无关撤权保留测试");
  useAppStore.getState().removeAttachedRefsForFolder("folder-a");
  releaseFirst(confirmRequired(UNKNOWN));
  await first;
  let state = useAppStore.getState();
  assert.deepEqual(state.storyRetry?.refs, [{ id: refB.id, text: refB.text, folderIds: ["folder-b"] }]);
  assert.equal(state.error, UNKNOWN);
  assert.equal(state.storyRetryConfirmed, false);
  useAppStore.getState().setStoryRetryConfirmed(true);
  const retry = useAppStore.getState().retryStoryGeneration();
  useAppStore.getState().removeAttachedRefsForFolder("folder-c");
  releaseSecond(ok({ edition: { xhs: { title: "仍可保存" }, x: {} }, toolCalls: [], sources: [], notice: "" }));
  await retry;
  state = useAppStore.getState();
  assert.equal(storyCalls, 2);
  assert.equal(saves, 1, "unrelated revocation must not discard a still-authorized success");
  assert.deepEqual(savedPayload?.attachmentScope, { folderIds: ["folder-b"], unscoped: false });
  assert.equal(state.doc?.id, "saved-unrelated-keep");
  assert.equal(state.error, "");
  assert.deepEqual(state.attachedRefs, []);
});

test("normal generation omits confirmRetry and new chat or identity switch clears pending confirmation", async () => {
  reset();
  handler = (payload) => {
    if (payload.op === "story-bilingual") {
      if (payload.goal === "已知失败") return fail("画面检查未通过", "EDIT_FAILED");
      return payload.goal === "失败目标"
        ? confirmRequired(UNKNOWN)
        : ok({ edition: { xhs: {}, x: {} }, toolCalls: [], sources: [], notice: "" });
    }
    if (payload.op === "bilingual-save") {
      return ok({ id: "fresh", xhs: { title: "新作品", cards: [] }, x: {} });
    }
    if (payload.op === "bilingual-list") return ok([]);
    return fail("unhandled");
  };
  await useAppStore.getState().generateBilingual("已知失败");
  assert.equal(useAppStore.getState().storyRetry, null);
  assert.equal(useAppStore.getState().error, "画面检查未通过");
  calls.length = 0;

  await useAppStore.getState().generateBilingual("失败目标");
  useAppStore.getState().setStoryRetryConfirmed(true);
  assert.equal(useAppStore.getState().storyRetryConfirmed, true);
  useAppStore.getState().startNewChat();
  assert.equal(useAppStore.getState().storyRetry, null);
  assert.equal(useAppStore.getState().storyRetryConfirmed, false);
  await useAppStore.getState().retryStoryGeneration();
  assert.equal(calls.filter((entry) => entry.payload.op === "story-bilingual").length, 1);

  await useAppStore.getState().generateBilingual("失败目标");
  useAppStore.getState().setStoryRetryConfirmed(true);
  useAppStore.getState().resetForIdentity({
    currentId: null, currentName: "默认账号",
    accounts: [{ id: null, name: "默认账号", builtin: true }],
  });
  assert.equal(useAppStore.getState().storyRetry, null);
  assert.equal(useAppStore.getState().storyRetryConfirmed, false);

  calls.length = 0;
  await useAppStore.getState().generateBilingual("新目标");
  const payload = calls.find((entry) => entry.payload.op === "story-bilingual")?.payload;
  assert.deepEqual(payload, { op: "story-bilingual", goal: "新目标" });
  assert.equal(useAppStore.getState().storyRetry, null);
  assert.equal(useAppStore.getState().storyRetryConfirmed, false);
});
