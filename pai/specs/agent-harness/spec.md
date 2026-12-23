# Capability: agent-harness

## Purpose

为 MediaDesk 的本地自主任务提供可恢复的会话日志、逐调用沙箱和受控 worker 执行边界；首版只验证本地状态与执行隔离基础，不代表真实模型质量、平台投递或操作系统级网络沙箱已通过。

## Requirements

### Requirement: 会话日志只追加且恢复可验证

Harness SHALL 将每个会话保存为版本化事件日志，事件序号从 1 连续递增；加载 SHALL 拒绝损坏、重复序号、未知版本或不合法状态转换的日志，不把部分解析结果当作有效会话。

#### Scenario: 新会话逐步完成两个步骤

- **WHEN** 运行时创建含两个排队步骤的会话并依次成功执行
- **THEN** 持久化日志包含连续序号和步骤开始/完成事件，折叠状态为 `completed`，两个步骤分别保存结果

#### Scenario: 日志序号断裂或状态转换非法

- **WHEN** 磁盘上的日志缺少序号、出现重复序号或从未开始直接完成步骤
- **THEN** 加载以明确的 Harness 错误失败，不返回可用快照，也不覆盖原日志

#### Scenario: 同一进程内多个运行时共享存储并发运行

- **WHEN** 两个 `HarnessRuntime` 用同一个 `StorageDriver` 同时对同一会话调用运行或恢复
- **THEN** 会话级单飞返回同一个执行结果，只启动一次 worker，事件序号连续且不丢事件

### Requirement: 开始执行前持久化意图且未知结果不自动重放

运行时 SHALL 在调用 worker 前先持久化步骤开始事件和操作 ID；发现上次会话存在无终态的 `running` 步骤时 SHALL 先记为 `unknown` 并阻塞会话，后续运行不得自动调用 worker 重放。未知或确定失败步骤只有经显式确认重试后才 SHALL 重新排队；阻塞会话 SHALL 仍可被取消。

#### Scenario: 步骤已开始但运行器在完成后未落结果

- **WHEN** 重新加载的会话最后状态是步骤 `running`，随后调用运行
- **THEN** 该步骤变为 `unknown`、会话变为 `blocked`，worker 调用次数保持零；显式确认重试后运行一次并完成

#### Scenario: worker 超时、崩溃或返回非协议输出

- **WHEN** worker 已启动但超时、异常退出或响应无法按协议解析
- **THEN** 运行时将该步骤记为 `unknown` 并阻塞会话，不自动再次调用 worker

#### Scenario: 确定失败后的显式返修与取消出口

- **WHEN** worker 声明确定的失败，会话进入 `blocked`，用户显式确认返修后再次失败
- **THEN** 只有确认后才重新调用；再次失败可继续明确确认或取消，取消后会话保持 `cancelled`

### Requirement: 逐调用沙箱默认只读且按工作区授权

沙箱策略 SHALL 默认为 `read-only`，只有显式配置才进入 `workspace-write`；工作区与附加可写路径 SHALL 是规范绝对目录。每次 worker 调用前 SHALL 复查根路径未被替换为软链接，失配时在启动 worker 前拒绝。

#### Scenario: 只读模式运行受信 worker

- **WHEN** 会话策略为 `read-only`，worker 读取工作区内文件
- **THEN** 读取成功；worker 写工作区或读取工作区外普通文件均被文件系统权限拒绝

#### Scenario: 工作区可写模式

- **WHEN** 会话策略为 `workspace-write`，worker 入口位于工作区外且 worker 写工作区内新文件
- **THEN** 写入成功且文件可回读；读取工作区外普通文件被拒绝；入口脚本因 Node 加载需要由运行时授予读取，视为受信公开代码，不含秘密且禁止位于任何可写根内

#### Scenario: 工作区路径被软链接替换

- **WHEN** 创建会话后原规范工作区路径被替换为指向其他目录的符号链接
- **THEN** 下一次 worker 调用在启动前以 `SANDBOX_ROOT_CHANGED` 失败，不执行 worker

### Requirement: Worker 使用独立进程、最小环境和有限资源

Harness SHALL 直接以 argv 启动受信 worker 而不经过 shell，只传入最小环境变量，不继承宿主 API key 或任意凭据；主机 SHALL 强制超时、取消、输入/输出上限，并在超时、输出超限或取消时终止 worker 进程组。

#### Scenario: 环境不含宿主机凭据

- **WHEN** 宿主环境中存在一个未允许的凭据样式变量，worker 读取其可见环境
- **THEN** worker 返回的变量名中不包含该宿主变量，只包含允许的最小运行字段

#### Scenario: 超时和输出上限

- **WHEN** worker 超过调用超时或写出超过主机上限的输出
- **THEN** 主机以 `WORKER_TIMEOUT` 或 `WORKER_OUTPUT_LIMIT` 失败并杀掉 worker 进程；调用方得到未知结果错误而非成功

#### Scenario: 响应协议校验

- **WHEN** worker 返回错误 id、非 JSON 或非零退出
- **THEN** 客户端按 `unknown` 结果失败；合法 `ok:false` 响应可声明 `unknown:false` 表示确定的工具失败

### Requirement: 会话可在步骤间暂停、恢复和取消

运行时 SHALL 在执行下一项前检查会话控制状态；暂停时已派发步骤可结束但不得再派发新步骤，恢复后仅领取尚未执行的排队步骤，取消后不再派发且不接受新的恢复执行；若暂停期间完成的已是最后一步，会话 SHALL 直接成为 `completed`，恢复不得把它改回 `running`。

#### Scenario: 第一步执行期间暂停

- **WHEN** worker 执行第一步期间会话被暂停，随后第一步成功返回
- **THEN** 结果被记录且会话保持 `paused`，第二步未调用；恢复后只调用第二步并完成

#### Scenario: 最后一步执行期间暂停

- **WHEN** 仅剩的最后一步执行期间会话被暂停，随后该步骤成功结束
- **THEN** 会话折叠为 `completed`，再次恢复或运行仍保持 `completed`

#### Scenario: 暂停或取消后恢复

- **WHEN** 会话被取消后再次调用运行或恢复
- **THEN** 会话仍为 `cancelled`，不调用任何 worker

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
