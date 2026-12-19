import test from "node:test";
import assert from "node:assert/strict";
import { useWorkshopStore as editor } from "../apps/desktop/src/renderer-react/stores/workshop-store.ts";
import { useStudioStore as studio } from "../apps/desktop/src/renderer-react/stores/studio-store.ts";

test("late WeChat renders cannot replace edits, undo, theme changes or another draft", async (t) => {
  const pending: Array<() => void> = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    creatorhub: { invoke(channel: string, payload: { markdown: string }) {
      assert.equal(channel, "studio:wechat-theme");
      return new Promise(resolve => pending.push(() => resolve({ ok: true, data: {
        ...payload, html: payload.markdown, warnings: [], blocks: [{ type: "paragraph", text: payload.markdown }],
      }})));
    }},
  }});
  t.after(() => {
    editor.setState({ selectedDraftId: null, editorContent: "" });
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  const render = () => studio.getState().renderWechat();
  const output = () => studio.getState().wechatHtml;
  editor.setState({ selectedDraftId: "a", editorContent: "限 12 人" });
  const first = render();
  pending.shift()!();
  await first;
  assert.equal(output(), "限 12 人");
  editor.setState({ editorContent: "限 8 人" });
  assert.equal(output(), "");
  const slow = render();
  editor.setState({ editorContent: "限 12 人" });
  const newer = render();
  pending.pop()!();
  await newer;
  pending.shift()!();
  await slow;
  assert.equal(output(), "限 12 人");
  studio.getState().setTheme("ink");
  assert.equal(output(), "");
  const late = render();
  editor.setState({ selectedDraftId: "b" });
  pending.shift()!();
  await late;
  assert.equal(output(), "");
  assert.deepEqual(studio.getState().wechatBlocks, []);
});
