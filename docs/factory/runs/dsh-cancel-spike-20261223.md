---
status: isolated-experiment
date: 2026-12-23
acceptance: not-product
---

# 官方 DSH 在途工具取消实验

## 假设与输入

- 假设：宿主中断官方 Agent 时，官方 caller signal 到达自研工具，工具主体停止等待，内核不会在取消后继续向模型发送“成功”第二轮。
- 输入：隔离官方 `dsh --profile headless --patch … --permission-mode read-only --json`，回环确定性模型桩发出 `fixture_wait_for_cancel({"waitMs":30000})`；临时自研工具通过 `defineTool` 注册，监听 `exec.signal`，只向合成 sentinel 追加 `started`/`aborted`/`finished`。不写真实作品。

## 实测结果

- 轮询 sentinel 确认真实工具主体进入 `started`；随后向该官方进程 PID 发送 SIGINT。
- sentinel 顺序为 `started → aborted`，没有 `finished`。
- 官方 `--json` 事件为 `session → status → status → tool_call → error`，没有 `final`、没有第二轮模型成功答复。
- 回环模型桩仅收到一次请求（第一次决定工具调用），SIGINT 后没有第二次请求。
- 官方进程退出码 **130**。
- stderr 同时出现：`dsh: session "…": flush on a closed handle`。

## 结论与未验边界

- 支持 caller signal 真实到达在途插件工具、等待主体被中止，内核未伪造完成。但不能宣称优雅取消/持久化已完成：SIGINT 路径退出非零并出现会话日志句柄已关闭的刷新警告。
- 生产桥必须优先验证官方可等待的程序化 cancel/close 或受控子进程协议，等 Agent 静止且日志落盘后返回；UI 的“已停止”只据宿主与官方退出事实显示。进程意外死亡仍需走 unknown 保护。
- 未验证生产宿主服务、真实付费在途取消、应用退出回收完整进程树、重启恢复或 Electron UI；这是 A5 的部分反面证据，不提升验收等级。
