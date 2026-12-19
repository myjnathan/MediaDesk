import assert from "node:assert/strict";
import test from "node:test";
import { useShellStore } from "../apps/desktop/src/renderer-react/app-state.ts";
import { createAgentActions } from "../apps/desktop/src/renderer-react/stores/workshop-agent-slice.ts";

type Invoke = (channel: string, payload: unknown) => Promise<unknown>;
type AnyState = Record<string, unknown>;

function installBridge(invoke: Invoke): () => void {
  const previous = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { creatorhub: { invoke } };
  return () => {
    (globalThis as { window?: unknown }).window = previous;
  };
}

test("ShellState defaults activePlatform to wechat-mp and syncs via setActivePlatform", () => {
  assert.equal(useShellStore.getState().activePlatform, "wechat-mp");
  useShellStore.getState().setActivePlatform("xiaohongshu");
  assert.equal(useShellStore.getState().activePlatform, "xiaohongshu");
  useShellStore.getState().setActivePlatform("wechat-mp");
  assert.equal(useShellStore.getState().activePlatform, "wechat-mp");
});

test("sendAgentChat forwards the shared activePlatform as context.targetPlatform", async () => {
  const captured: Array<{ channel: string; payload: unknown }> = [];
  const restore = installBridge(async (channel, payload) => {
    captured.push({ channel, payload });
    return {
      ok: true,
      data: { sessionId: "coherence", reply: "ok", stopReason: "stop", trace: [] },
    };
  });

  try {
    useShellStore.getState().setActivePlatform("douyin");
    let state: AnyState = {
      chatBusy: false,
      selectedDraftId: "draft_coherence",
      editorContent: "",
      editorTitle: "",
    };
    const set = (partial: unknown): void => {
      const next =
        typeof partial === "function"
          ? (partial as (snapshot: AnyState) => Partial<AnyState>)(state)
          : (partial as Partial<AnyState>);
      state = { ...state, ...next };
    };
    const build = createAgentActions as unknown as (
      apply: (partial: unknown) => void,
      read: () => AnyState,
    ) => { sendAgentChat(text: string): Promise<void> };

    await build(set, () => state).sendAgentChat("帮我改写开头");

    const prompt = captured.find((entry) => entry.channel === "agent:prompt");
    assert.ok(prompt, "agent:prompt was not invoked");
    const context = (prompt.payload as { context?: Record<string, unknown> }).context;
    assert.equal(context?.targetPlatform, "douyin");
    assert.equal(context?.selectedDraftId, "draft_coherence");
  } finally {
    restore();
    useShellStore.getState().setActivePlatform("wechat-mp");
  }
});
