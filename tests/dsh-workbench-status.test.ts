import assert from "node:assert/strict";
import test from "node:test";
import { workbenchStatusModel } from "../apps/desktop/src/shared/dsh-workbench.ts";

test("工作台可见状态只投影可读加载、错误与显式重试，不自动启动", () => {
  assert.deepEqual(workbenchStatusModel({ phase: "idle", message: "", canRetry: false, visible: false }), {
    state: "idle", title: "官方创作工作台待启动", message: "打开创作工作区后将在这里显示官方页面。",
    role: "status", busy: false, retryLabel: null, icon: "none",
  });
  assert.deepEqual(workbenchStatusModel({ phase: "loading", message: "正在加载官方创作工作台…", canRetry: false, visible: false }), {
    state: "loading", title: "正在加载官方创作工作台", message: "正在加载官方创作工作台…",
    role: "status", busy: true, retryLabel: null, icon: "loader",
  });
  assert.deepEqual(workbenchStatusModel({ phase: "error", message: "官方工作台页面加载失败，可显式重试。", canRetry: true, visible: false }), {
    state: "error", title: "官方工作台暂时不可用", message: "官方工作台页面加载失败，可显式重试。",
    role: "alert", busy: false, retryLabel: "重试官方工作台", icon: "error",
  });
  assert.deepEqual(workbenchStatusModel({ phase: "error", message: "入口不在固定目录", canRetry: false, visible: false }), {
    state: "error", title: "官方工作台暂时不可用", message: "入口不在固定目录",
    role: "alert", busy: false, retryLabel: null, icon: "error",
  });
  assert.deepEqual(workbenchStatusModel({ phase: "ready", message: "不得显示旧状态", canRetry: false, visible: true }), {
    state: "ready", title: "", message: "", role: null, busy: false, retryLabel: null, icon: "none",
  });
});

test("显式重试进行中禁用再次触发且保持用户可读，不能把失败状态伪装成ready", () => {
  const retrying = workbenchStatusModel({ phase: "error", message: "官方工作台启动超时；已停止本次启动，可显式重试。", canRetry: true, visible: false }, true);
  assert.equal(retrying.title, "正在重新连接官方工作台");
  assert.equal(retrying.busy, true);
  assert.equal(retrying.role, "alert");
  assert.equal(retrying.icon, "loader");
  assert.equal(retrying.retryLabel, "正在重试…");
  assert.notEqual(retrying.state, "ready");
  assert.equal(Object.isFrozen(retrying), true);
});
