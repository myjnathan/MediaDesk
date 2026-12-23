# Design: BackgroundDelegate × Harness

## 责任分工

- `BackgroundDelegate` 记录仍是用户可见后台任务与提醒的状态投影。
- `StoryCheckpointStore` 继续承担昂贵模型/联网调用的计费幂等与旧数据兼容，不删除旧存储。
- core `HarnessSession` 是步骤级追加式事件日志：派发前 `step.started`，结果后 `step.completed`，异常/中断保留 `step.unknown` 或 `step.failed` 并阻塞，显式恢复才 `step.requeued`。
- 本轮后台 runner 仍是进程内 LLM/检索适配器，不经 Node worker；受控 worker 与 OS 沙箱用于未来不受信工具，不把当前后台 runner 假装成已隔离。

## 文件拆分

| 文件 | 责任 |
|---|---|
| `background-delegate-session.ts` | 会话 ID 派生、创建/加载、运行前中断收敛、兼容旧完成检查点、步骤事件与显式重排 |
| `background-delegate-runtime.ts` | 从原服务抽出的真实委托执行循环，协调 runner、旧检查点、Harness 会话、身份与提醒 |
| `background-delegate.ts` | 控制面（创建/暂停/恢复/撤权/退出/列表）与运行表 |

## 恢复规则

- `create` 和 `resumeOnLaunch` 启动不带隐式重排：发现未知/失败阻塞时停止。
- 仅用户显式 `resume(id)` 设置 `explicitResume`，允许把一个阻塞步骤 `step.requeued`。
- 旧 `pending` 检查点先转 `unknown` 再停止；旧 `unknown` 不调用 runner。
- Harness 写入失败进入未知保护，旧检查点维持未知；不继续下一动作。
