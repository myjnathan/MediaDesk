# Change: 将后台委托接入 Harness 会话日志与显式恢复语义

## Why

H1 已提供独立 Harness 会话、检查点和受控 worker 基础，但现有后台委托仍只使用 StoryCheckpointStore 与委托记录，没有可重放的步骤事件日志。继续增加自主任务前，需要让真实的委托执行路径先写入同一套会话状态，并保持现有暂停、撤权、退出、身份隔离与未知防重扣行为。

## What Changes

- 新增 `DelegateHarnessJournal`，为每个委托按身份与 ID 派生稳定会话 ID，创建 `research`、`draft` 两个步骤并直接读写 core `HarnessSession` 事件日志。
- 抽取 `runBackgroundDelegate` 执行器：实际 runner 调用前写 `step.started`，成功后写 `step.completed`；暂停/撤权/退出/异常按已知取消或未知结果落盘，未知和失败均阻塞会话。
- 保留 StoryCheckpointStore 作为计费操作幂等账本：已完成的旧步骤迁移为 Harness 复用事件，旧未知检查点仍阻止启动；首次重启不自动重放未知步骤，只有显式用户恢复才重新排队会话步骤。
- 保持 App 对外 IPC、委托记录形状、提醒与账号隔离不变，新增真实服务级自动化反例验证。

## Capabilities

### New Capabilities

### Modified Capabilities
- `agent-harness`: 将后台委托执行路径接入 Harness 会话日志、阻塞与显式恢复语义。

## Impact

影响 `apps/desktop/src/main/background-delegate*.ts` 与新增测试；持久化新增 `harness/sessions/delegate-<hash>.json`，现有 `schedule/delegates.json` 与 `runtime/story-checkpoints.json` 兼容。不改变 IPC 数量、模型调用内容、平台投递或应用安装。
