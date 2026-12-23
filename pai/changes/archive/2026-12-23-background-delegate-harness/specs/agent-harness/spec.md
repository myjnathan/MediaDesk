# Spec Delta: agent-harness

## ADDED Requirements

### Requirement: 后台委托为每个身份与委托保存稳定 Harness 会话

后台委托服务 SHALL 为每个委托按身份和委托 ID 派生稳定的 Harness 会话 ID，并记录 `research`、`draft` 两个步骤。会话 SHALL 使用追加式事件日志；已有旧 StoryCheckpointStore 完成项 SHALL 在新会话中记录为复用完成，而不是重新调用 runner。

#### Scenario: 一次后台委托完成两个步骤

- **WHEN** 委托执行取样和摘要两个步骤均成功
- **THEN** 对应 Harness 会话日志依次记录创建、建议步骤开始/完成、摘要步骤开始/完成，折叠状态为 `completed`，且已有候选提醒行为不变

#### Scenario: 旧已完成检查点迁移

- **WHEN** 委托在 H2 之前已保存 `research` 完成检查点，升级后继续执行
- **THEN** Harness 会话记录已复用的 `research` 完成事件且不再次调用 runner，然后执行 `draft`

### Requirement: 后台委托的真实调用先记意图再记结果

委托执行器 SHALL 在调用实际 runner 前先写入步骤开始事件和操作 ID；成功后写入结果，异常或进程中断后未得到终态时 SHALL 以未知结果阻塞会话，不得在重启时自动重放。

#### Scenario: 摘要调用异常或中断

- **WHEN** `research` 已完成，`draft` runner 抛出异常或在开始后没有返回
- **THEN** Harness 会话的 `draft` 步骤为 `unknown` 且会话为 `blocked`；关闭并重建服务后启动扫描不再次调用 runner，委托保持 `stopped` 并提示未知防重扣

#### Scenario: 断开日志仍可显式恢复

- **WHEN** 用户清除旧未知检查点后显式恢复该委托
- **THEN** 只有显式恢复请求先把阻塞的 Harness 步骤重新排队，随后再次调用 `draft` 一次并完成会话

### Requirement: 暂停、撤权与退出记录为已知取消或未知停止

在途委托被暂停或撤权时 SHALL 把步骤记录为已知取消失败并阻塞 Harness 会话，恢复时显式重排；完全退出时 SHALL 继续使用未知结果防重扣语义。会话日志写入失败 SHALL 使该委托停止并转入未知保护，不能继续派发下一步。

#### Scenario: 暂停摘要调用后恢复

- **WHEN** `draft` runner 执行期间委托被暂停，随后用户显式恢复
- **THEN** 第一次调用在 Harness 会话留下已知取消失败，恢复后重新排队并只执行未完成的摘要步骤，最终会话完成且提醒仍只发一次

#### Scenario: Harness 会话损坏

- **WHEN** 对应持久化会话文件在委托启动前已损坏
- **THEN** 委托停止且不调用 runner，原损坏日志不被覆盖
