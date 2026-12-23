# Harness 真实执行接入 Loop

> **2026-12-23 R9 已被用户直接指令覆盖**：本 Loop 不再以扩展或打通自研 `HarnessRuntime` 为实现目标；用户确认采用 LobsterAI 式路线，保留 MediaDesk 自有产品层，捆绑固定版本官方 DSH 完整内核，只自研业务插件/宿主适配，并删除旧自研 Harness 全部实现。当前权威事实见 [PROJECT_STATE](../../../PROJECT_STATE.md) 与活动规格 [upstream-harness-ui-adoption](../../../pai/changes/upstream-harness-ui-adoption/proposal.md)。以下仅作历史记录及安全边界参考。

> 授权：Nathan 于 2026-12-23 要求设计并自主运行 Loop，自动调用匹配 Skills，采用 Spec 驱动开发，直至 Harness 真正接入当前产品能力并完成本地自主验收。保留“不提交、不推送、不接触真实平台账号”；本 Loop 不改写真实账号、真实平台或付费模型凭证。活动 Goal 保存持久恢复状态。

## 目标与完成口径

把当前“业务循环旁路写 Harness 日志”升级为“生产主进程调用 `HarnessRuntime` 调度真实步骤，经受控执行适配器完成工作”。完成必须同时满足：

1. 后台委托与故事生成的真实生产入口实际使用 `HarnessRuntime` 创建、运行、恢复和控制步骤；不再由业务循环手工追加 `step.started/completed/failed/unknown` 作为主调度器。
2. 真实检索/模型调用经可替换的生产执行适配器与主机能力桥完成；凭证只留在主机，worker 最少环境，禁止把测试 fixture 冒充生产模型。
3. 暂停、恢复、取消、未知结果显式重排、完成/异常持久化、候选投影、提醒 outbox 与来源撤权/保存语义保持；进程崩溃后不自动重复付费。
4. 存在桌面可观察状态或等价稳定读回，能区分 queued/running/blocked/completed/cancelled 与实际执行位置。
5. 红绿单测、真实子进程/存储集成、真实 Electron 与打包烟雾测试通过；独立只读复核无阻断；`./scripts/verify.sh` 全绿。
6. 真实供应商质量、真实平台账号、真人采用、安装版长时恢复与 OS 级不可信沙箱仍单列外部/未验边界，不以本地绿灯改写 `acceptance_level: local_artifact`。

## 状态机

```mermaid
flowchart TD
  A["读 Goal / PROJECT_STATE / 工作树 / 长期 Spec"] --> B{"就绪且证据一致？"}
  B -->|否：仅补缺口或保留断点| Z["记录缺口，不推进受影响实现"]
  B -->|是| C["选一个最小未满足 Spec 结果"]
  C --> D["自动加载 Skills：software-development + tdd；排障加 debugging"]
  D --> E["修订 flows / PAI Change / 可观察验收与反例"]
  E --> F["公开入口红灯测试并核实业务失败"]
  F --> G["最小实现与回归"]
  G --> H["独立只读复核；反例回 F"]
  H -->|阻断| F
  H -->|通过| I["静态门禁 + ./scripts/verify.sh + 适用打包/Electron 实测"]
  I -->|失败| F
  I -->|通过| J["归档 PAI Change，更新 PROJECT_STATE/acceptance-loop/恢复摘要"]
  J --> K{"全部完成口径满足？"}
  K -->|否| A
  K -->|是| L["独立最终验收与交付；Goal complete；外部边界保留"]
```

## 自动路由

| 触发 | 自动加载/执行 | 产物 |
| --- | --- | --- |
| 每轮恢复、设计或实现 | `software-development`、`tdd`；读取本文件、`PROJECT_STATE.md`、相关 PRD/Spec | 一个可独立验收的最小结果 |
| 可复现失败、竞态或崩溃 | `debugging`；最小反例，先判断根因 | 失败样本、根因、修复边界 |
| 任一候选实现完成 | 新上下文只读 `code-review` 子代理 | 反例或关闭结论 |
| 用户可见状态/交互改变 | `product-evaluation` + 隔离 Electron 实测；不冒认真实用户 | 本地可打开证据 |
| 出货级集成 | 打包、签名/启动与回滚检查；保留既有未提交改动 | 可启动安装产物或明确未交付 |

## 第一切片：后台委托由 Runtime 真调度

- **Spec 结果**：`BackgroundDelegateService` 的生产路径实例化并运行 `HarnessRuntime`；队列中的 `research`/`draft` 由 `runtime.run` 单飞派发到受控 host runner；真实 `createBackgroundDelegateRunner` 仍调用授权检索/模型适配器。
- **保留条件**：检查点作为昂贵外部副作用的计费幂等账本；旧 done 迁移、未知阻断、显式 resume、quit/pause/revoke 已知/未知分类、draft 投影、提醒 outbox 与损坏日志保留。
- **红灯证据**：生产依赖/运行时调用断言和真实服务集成测试；旧实现没有 `HarnessRuntime` 生产调用，红灯必须是行为缺口，不是语法或环境失败。
- **后续切片**：故事主链路 → 真实生产 worker/host capability bridge → 桌面可观察状态 → 最终独立验收。

## 轮次恢复与停止

- 每轮只推进一个切片，先测试失败再实现；同一缺陷最多两轮同因返修，仍无法解释则保留失败证据并停在断点。
- 更新活动 Goal；外部模型/账号、真实 OS 沙箱与长时安装验收证据缺失不影响本地受控执行适配器工作，但不得写成产品验收通过。
- 无后台触发器时只承诺当前会话及自动 Goal 续轮；任何退出/暂停前以 `PROJECT_STATE.md`、`acceptance-loop.md`、归档 Change 和当前测试日志恢复。
- 不提交、不推送、不合并、不创建 PR；需要新凭证、付费调用或发布账号时停下并保留缺口。

## 运行检查点

- **切片 1 / H4-R1（2026-12-23）已完成并归档**：后台委托 queued `research → draft` 已由真实 `HarnessRuntime.run` 调度，公开 spy 证明生产路径调用；checkpoint、暂停/撤权/退出、unknown 防重、投影和提醒回归保留。PAI `delegate-runtime-orchestration`，完整 verify 8/8（217 tests：216 pass、1 live skip）。
- **切片 2 / H4-R2（2026-12-23）已完成并归档**：后台 journal 手工写入 API 全部删除；会话创建/恢复走 `recover/createSession`，遗留 running 规范化、显式确认与 done 检查点复用走 `requeueStep/run`；未知不自动重排，显式恢复只重排目标步骤。PAI `delegate-runtime-control`，定向 37/37，完整 verify 8/8（218 tests：217 pass、1 live skip）。
- **切片 3 / H4-R3（2026-12-23）已完成并归档**：故事生产 `storyTools → story-runtime → driveStoryHarness → runtime.run → executeBilingualStory`；业务只做真实检索/模型/校验/计费，runtime 管轮转/恢复/重排/事件/summary。复核“执行前日志失败遗 pending”反例已修并回归；PAI `story-runtime-orchestration`，定向 40/40，完整 verify 8/8（219 tests：218 pass、1 live skip）。
- **切片 4 / H4-R4（2026-12-23）已完成并归档**：核心真实权限 worker 可选 allowlist IPC 宿主能力桥，父进程持凭证/handler；预算、类型化 unknown、取消传播、同步序列化 abort 防启动及 runtime default worker 集成已由真实子进程实测。PAI `harness-host-capability-bridge`，定向35/35，完整verify8/8（224 tests：223 pass、1 live skip）。
- **切片 5 / H4-R5（2026-12-23）已完成并归档**：后台 Electron 生产入口经真实打包 worker 调单次绑定宿主能力；宿主重读委托/账户/prior，只接受宿主结果；关闭 cwd workspace读权限。复核错配/重复/输出篡改/cwd读根反例已修；PAI `delegate-production-worker`，定向65/65，完整verify8/8（230 tests：229 pass、1 live skip）；dist:dir资源内worker与dist同SHA-256，packaged smoke通过。
- **切片 6 / H4-R6（2026-12-23）已完成并归档**：真实 Harness 状态/步骤/attempts/unknown 经委托列表显示在任务页，运行中轮询、损坏日志降级；复核跨账号/乱序覆盖反例已由 active+sequence poller 修复。PAI `harness-observable-status`，定向29/29，完整verify8/8（233 tests：232 pass、1 live skip）。
- **切片 7–16 / 通用聊天与可见控制（2026-12-23）已完成并归档**：路由普通回答及作品/委托/任务/授权资料只读能力、路由共享检查点未知确认与取消、左侧可见停止按钮、原生委托暂停/恢复及等待反馈、AI 按明确主题可逆暂停继续委托、原句明确确认撤权/创建付费委托（含弱措辞下模型恶意提议仍拒绝）均已接入；真实开发 Electron 与最新打包二进制通过受控本地模型端到端，真实供应商、联网和安装版仍外部未验。
- **切片 17 / 原生工具 Agent**：左栏改用原生 tools/tool_calls 多轮协议与真实历史，普通聊天不再强制单次 JSON；结果回填模型、工具轨迹显示、逐轮检查点及付费确认闸门保留。开发与最新打包 Electron 夹具实测通过；真实供应商付费行为未验。
- **当前最新验证**：完整 verify 8/8、265 tests（264 pass、1 既有 live skip）；左栏复用官方 `use-scroll-follow.ts`、`MarkdownText`/代码块/KaTeX、`use-clipboard-copy`/`clipboard` 与 `TextShimmer`；真实开发Electron验证GFM、复制反馈、挂起扫光计时递增/取消，打包候选通过。正式安装版为R6；R7候选未覆盖以保留用户待确认现场。Computer Use与只读正式DB快照发现真实故事尝试数毫秒内转为 STORY_UNKNOWN，原始模型错误未展示，需优先补诊断和真实供应商外验。
- **R8 方向修订**：用户要求停止局部排查与零散自研，尽量整栈采用官方 GitHub MIT 源码。活动变更 `upstream-harness-ui-adoption` 已固定并下载完整所需 DSH client/core/session/context 等源码，计划以官方 Host/UI/agent-loop/上下文压缩作唯一会话执行栈，MediaDesk只保留插件工具适配和宿主安全闸门。当前仅研究下载与设计完成，尚未实现，不可声称完成整栈替换。
- **下一未满足结果**：将故事生产执行迁到专用 worker 能力桥并退役旧夹具；补齐故事原生控制入口；高变更 AI 写动作的确认协议；真实供应商/安装版最终独立验收。
