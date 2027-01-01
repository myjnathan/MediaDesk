# M46 · 持续委托与反馈复盘

基于 M42–M45 已核验的事实母版、多端独立派生稿、Blender 3D 静图门禁与作品版本标识，M46 在活动制作台新增「持续委托」模式，把长周期活动制作串联为**可暂停/修改/取消、有预算与 3D 静图停点的委托计划**、**严格隔离的按账号记忆控制**、**授权反馈导入与观察/推断分离复盘**，以及**跨会话持久化、去重、重试上限与取消零副作用的后台队列**。所有流程仅在本机隔离目录验证，不发布测试作品、不虚构真实用户反馈。

## 用户旅程

```mermaid
flowchart LR
  A[配置持续委托计划: 频率/账号/步骤/预算/3D定妆停点] --> B[事件入队与 dedupKey 去重]
  B --> C{预算剩余 & 未暂停/取消/撤权?}
  C -->|超预算| D[budget_exhausted 停机，零额外副作用]
  C -->|遇 3D 静图停点| E[awaiting_hero_gate 暂停等待确认]
  E -->|人工通过| F[推进步骤并记录 sideEffectLog]
  C -->|否/取消/撤权| G[永久墓碑，后续零副作用]
  H[按平台+账号管理立场/语言/视觉/内容记忆] --> I[导入授权反馈 JSON 并整批可撤]
  I --> J[分离展示观察/未知理解度/推断与下轮选题]
```

## 行为规格与硬性不变量

1. **可暂停、可修改、可取消、有预算的持续委托计划**：
   - 明确 `planId`、名称、目标、频率、素材范围、账号清单、有序步骤（支持 `requiresHeroGate: true` 3D 单帧定妆停点）、预算（`maxSteps`、`maxDurationSec`、`maxGpuSeconds`、`maxRetries`）与停止条件。
   - 执行前核对预算；超出任一上限即切入 `budget_exhausted` 并拒绝执行。
   - 遇 `requiresHeroGate: true` 且尚未批准时，暂停在 `awaiting_hero_gate`，批准前禁止继续推进。
   - 支持暂停、继续、人工接管（`taken_over`）、取消（`cancelled`）与撤销授权（`consent_revoked`）。
2. **按账号记忆控制（严格隔离）**：
   - 支持按 `(platform, accountId)` 查看、新增、纠正、停用/恢复与删除 `stance` / `language` / `visual` / `content` 四类偏好规则。
   - 严格隔离：读取某账号生效记忆时绝不混入其他账号或已停用/已删除规则。
   - 敏感信息防护：拒绝密钥、令牌、Cookie、邮箱、手机号等私密文本写入记忆。
3. **授权反馈导入与观察/推断分离复盘**：
   - 必须先登记作品版本引用（`platform`、`accountId`、`workId`、`version`、`postId`）且显式勾选 `consent === true`；文件上限 `64 KB`、每次 `1–100` 条；拒绝未登记版本、冲突重复帖与未授权导入。
   - 支持整批撤回 `revokeFeedbackBatch`，原子清除该批次产生的全部指标与推断建议，保留作品与版本原件。
   - 复盘结果严格分离 `observations[]`（有精确引用的实测数字）与 `inferences[]`（关联 `basedOnObservationIds[]`、下轮选题建议及「推断待验证，不代表因果结论」声明）。
   - **理解度诚实判定**：仅有播放量 `views` 而无 `attempts > 0` 理解证据时，明确返回 `comprehension.status = 'unknown'`（「仅凭播放量无法判断受众理解程度，结论为未知。」）。
   - 明确标明隔离样本仅证明流程，不能替代真实反馈。
4. **跨会话持久化、去重、重试上限与取消零副作用队列**：
   - 队列状态原子落盘（写临时文件后 `rename`）至 `userData/cycle-queues/`（SHA-256 哈希命名，渲染端不可指定路径）。
   - 重复 `dedupKey = planId:eventKey` 返回 `{ deduplicated: true, skipped: true }`，不重复入队。
   - 失败任务按 `maxRetries` 控制重试上限；崩溃/重启恢复（`recover`）将遗留 `running` 任务转为 `interrupted_recoverable`，严禁静默重放。
   - `cancelled` / `consent_revoked` 建立永久墓碑，后续 `tick` / `enqueue` / `retry` / `recover` 必须产生**零新增副作用记录**（`sideEffectLog` 长度不变）。
5. **不增加 Studio 主右侧卡密度**：
   - 「持续委托」作为 `EventDesk` 顶栏第五模式标签挂载，内部无第二层 sticky 顶栏，表格使用 `overflow-wrap: break-word`，`360px` / `920px` 零横向溢出。
