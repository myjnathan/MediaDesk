import assert from "node:assert/strict";
import test from "node:test";
import { createDesktopNotifier } from "../apps/desktop/src/main/desktop-notification.ts";

test("desktop notifier does not consume an alert id when show throws synchronously", () => {
  const shown: string[] = [];
  let fail = true;
  const notify = createDesktopNotifier({
    disabled: false,
    supported: () => true,
    show: (title) => {
      if (fail) {
        fail = false;
        throw new Error("通知展示失败");
      }
      shown.push(title);
    },
  });
  assert.throws(() => notify("标题", "正文", "background-delegate:one"), /展示失败/);
  notify("标题", "正文", "background-delegate:one");
  notify("标题", "正文", "background-delegate:one");
  assert.deepEqual(shown, ["标题"], "retry after failed show must actually display, later duplicates stay suppressed");
});

test("unsupported notification does not poison the stable id and disabled test mode is a no-op", () => {
  let supported = false;
  const shown: string[] = [];
  const notify = createDesktopNotifier({
    disabled: false,
    supported: () => supported,
    show: (title) => { shown.push(title); },
  });
  assert.throws(() => notify("候选", "正文", "background-delegate:two"), /暂不可用/);
  supported = true;
  notify("候选", "正文", "background-delegate:two");
  assert.deepEqual(shown, ["候选"]);

  const disabled = createDesktopNotifier({
    disabled: true,
    supported: () => { throw new Error("disabled must not probe support"); },
    show: () => { throw new Error("disabled must not show"); },
  });
  disabled("测试", "正文", "background-delegate:three");
});
