import test from "node:test";
import assert from "node:assert/strict";
import { useWorkshopStore as editor } from "../apps/desktop/src/renderer-react/stores/workshop-store.ts";
import { useStudioStore as studio } from "../apps/desktop/src/renderer-react/stores/studio-store.ts";

test("card preview drops stale pages on edits, theme changes, late renders and draft switches", async (t) => {
  const pending: Array<() => void> = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    creatorhub: { invoke(channel: string, payload: { markdown: string }) {
      assert.equal(channel, "studio:render-card");
      return new Promise(resolve => pending.push(() => resolve({ ok: true, data: {
        ...payload, pages: [{ html: payload.markdown }], captured: true,
      }})));
    }},
  }});
  t.after(() => {
    editor.setState({ selectedDraftId: null, editorContent: "" });
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  });
  editor.setState({ selectedDraftId: "a", editorContent: "旧稿" });
  const first = studio.getState().renderCard();
  editor.setState({ editorContent: "新稿" });
  const second = studio.getState().renderCard();
  pending.pop()!();
  await second;
  pending.shift()!();
  await first;
  assert.equal(studio.getState().cardPages[0].html, "新稿");
  studio.getState().setTheme("ink");
  assert.deepEqual(studio.getState().cardPages, []);
  const last = studio.getState().renderCard();
  editor.setState({ selectedDraftId: "another" });
  pending.shift()!();
  await last;
  assert.deepEqual(studio.getState().cardPages, []);
});
