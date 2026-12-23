---
created: 2026-12-23
updated: 2026-12-23
status: active
---

# MediaDesk · 持续验收 Loop 检查点

> 当前事实仍以根目录 `PROJECT_STATE.md` 为准；本页只保留本轮 Loop 的范围、分工、在途项与下一步。

## 本轮范围与角色

- 授权：按 PAI 流程持续开发 MediaDesk，优先提前 Harness 基础，再处理首版缺口与验收；不提交、不推送、不合并、不安装替换应用、不接触真实平台账号。
- 调度与实现：当前主会话 `lead`。
- 独立只读复核：隔离的只读子会话（实现者不放行自己的版本）；正式产品轴与真实账号/模型证据仍保留给外部验收。
- 写入隔离：当前为单执行器串行 `pai-change` 批次；不并行改共享文件。

## 在途任务

| 顺序 | 工作 | 状态 | 记录 |
| --- | --- | --- | --- |
| 1 | Agent Harness core：事件日志、恢复、沙箱策略、受控 worker | 完成本地验收并归档（`local_artifact` 核心能力；未接 UI） | `pai/specs/agent-harness/spec.md` |
| 2 | 将 Harness 会话/检查点接到实际自主执行路径并保持现有后台委托回归 | 完成本地验收并归档（`local_artifact`，后台委托执行路径已写 Harness 会话） | `pai/specs/agent-harness/spec.md` |
| 3 | 作品列表通用图标语义（当前可达 mixed/gallery；四形态模型与无障碍文案） | 完成本地验收并归档（`local_artifact`，窄窗仅 F24 截图） | `pai/specs/works-library-formats/spec.md`、`docs/prd/flows.md` F24 |
| 4 | 阶段文案收敛（Build）：README、文档地图、工厂入口、WBS、产品入口与 Loop 检查点 | 完成本地验收并归档（`local_artifact` 文档范围） | `pai/specs/project-baseline/spec.md`、`tests/docs-stage-consistency.test.ts` |
| 5 | F20 隔离搜索 HTTP 证据（相关性过滤、资料缺口、同任务同查询缓存、fail-closed 回环注入） | 完成本地验收并归档（`local_artifact`，回环固定响应 + 本地模型样本；不代表真实公网/模型） | `pai/specs/creator-search-relevance/spec.md`、`docs/prd/flows.md` F20 |
| 6 | 故事生成 Harness 会话/检查点接入（H3：runId、单步日志、已知/未知失败、显式恢复） | 完成本地验收并归档（`local_artifact`，真实 storyTools/SQLite，无 worker/OS 沙箱） | `pai/specs/story-harness-recovery/spec.md`、`docs/prd/flows.md` H3 |
| 7 | F23 窄窗 360×640 加载态/就绪态独立截图、gate 同步与可见性/重叠/裁切断言 | 完成本地验收并归档（`local_artifact`，仅本地配置 UI；不代表真实模型） | `pai/specs/model-hydration-narrow-layout/spec.md`、`docs/prd/flows.md` F23 |
| 8 | F23 遮挡/透明度变异守卫（祖先 opacity、CSS4 透明、pointer-events:none 覆盖、不可点关闭、clip-path 裁剪与负例） | 完成本地验收并归档（`local_artifact`，仅局部计算样式/五点采样） | `pai/specs/model-hydration-occlusion-guard/spec.md`、`docs/prd/flows.md` F23 |
| 9 | Harness 跨层恢复一致性：完成先落盘、completed 未清理轮换、后台公开显式恢复结算旧检查点 | 完成本地验收并归档（`local_artifact`，含真实 SQLite 写失败注入） | `pai/specs/harness-recovery-consistency/spec.md`、`docs/architecture/harness.md` |
| 10 | 故事未知结果显式确认重试（F25：结构化确认码、原目标/附件快照、禁用→勾选→确认、真实 Electron SIGKILL 恢复） | 完成本地验收并归档（`local_artifact`，回环模型样本；不代表真实模型/账号） | `pai/specs/story-confirm-retry-entry/spec.md`、`docs/prd/flows.md` F25 |
| 11 | 真实模型质量、真实平台账号、安装版长时间恢复与真人采用证据 | 外部待验（Round 9–11 连续非侵入复核：`MEDIADESK_DEEPSEEK_YAML` 未设置、live 用例显式跳过；缺安装版长时恢复/真实回执/真人样本；Round 11 曾 blocked，用户继续开发后恢复 active；不计为本地待领取，不自动重试或冒充通过） | `PROJECT_STATE.md` 未验证与缺口、`tests/deepseek-integration.test.ts` live 门禁 |
| 12 | F25 引用归属收口：确认重试只消费提交时 `{id,原文本}` 匹配引用，保留新增 B/C 或同 ID 更新文本 | 完成本地验收并归档（`local_artifact`，状态单测 + build/Electron smoke；不代表真实模型） | `pai/specs/story-retry-ref-scope/spec.md`、`docs/prd/flows.md` F25 |
| 13 | F25 撤权失效：待确认/在途快照剔除直接引用、派生 Wiki 与无依赖旧 Wiki，重算文本并取消确认 | 完成本地验收并归档（`local_artifact`，状态单测 + 独立复核；不代表真实账号撤权回执） | `pai/specs/story-retry-revoked-refs/spec.md`、`docs/prd/flows.md` F25 |
| 14 | F25 引用出处构造验证：纯文件/Wiki builder 固化文本、来源、依赖 folderIds，真实 hooks 接线 | 完成本地验收并归档（`local_artifact`，纯构造器单测 + 独立复核；无 React Hook 点击测试） | `pai/specs/attached-ref-provenance-builders/spec.md`、`docs/prd/flows.md` F25 |
| 15 | F25 全量撤权提示收口：清空快照/勾选，同步 error 与尾部 assistant 为重新选择资料提示，不覆盖新错误 | 完成本地验收并归档（`local_artifact`，状态单测 + 独立复核；不代表真实账号撤权回执） | `pai/specs/story-revoke-clear-message/spec.md`、`docs/prd/flows.md` F25 |
| 16 | F25 真实撤权 E2E：真实点击引用依据产生派生 Wiki chip，再点击撤销授权，断言自动移除并保留既有专题/文件断言 | 完成本地验收并归档（`local_artifact`，隔离 Electron + 本地资料库；不代表真实账号撤权回执） | `pai/specs/wiki-revoke-ui-evidence/spec.md`、`docs/prd/flows.md` F25 E17 |
| 17 | F25 精确撤权与待确认撤权 E2E：按文件夹账本丢弃受影响在途成功、保留无关 pending；真实 Electron 待确认后撤权清 chip/面板/提示 | 完成本地验收并归档（`local_artifact`，状态单测 + 真实 Electron smoke；保存 IPC 已发后的竞态与真实账号回执不在覆盖） | `pai/specs/story-revocation-scope/spec.md`、`pai/specs/pending-revoke-ui-evidence/spec.md`、flows F25 E18 |
| 18 | F25 保存点授权复核：bilingual-save 携带附件范围，主进程在资料库共享锁内校验活动授权后才落盘 | 完成本地验收并归档（`local_artifact`，主进程真实 composer/store/lock 测试；直接 IPC 省略 scope 的本地兼容边界不在实际 renderer 路径） | `pai/specs/final-save-source-authorization/spec.md`、`docs/prd/flows.md` F25 |
| 19 | H2-R1 后台 Harness 检查点恢复：done 已保存但 Harness complete 未写时，重启安全 requeue 并复用，不重跑 research | 完成本地验收并归档（`local_artifact`，真实服务/Harness/checkpoint 集成测试；不代表跨进程日志锁或 OS 沙箱） | `pai/specs/delegate-recovery-reused-checkpoint/spec.md`、`docs/prd/flows.md` H2-R1 |
| 20 | H2-R2 draft 候选投影恢复：Harness draft 已完成或 done 检查点被复用时，零 runner 重跑并幂等回填标题/摘要 | 完成本地验收并归档（`local_artifact`，真实服务/日志/checkpoint 集成测试；不含真实模型/提醒平台投递） | `pai/specs/delegate-draft-projection-recovery/spec.md`、`docs/prd/flows.md` H2-R2 |
| 21 | H2-R3 候选提醒待投递：失败保留并在启动补偿一次；静音/撤权与投递线性化；ack保存失败回滚字段、稳定id适配器去重 | 完成本地验收并归档（`local_artifact`，真实服务/存储/锁集成＋通知适配器接线；不代表真实OS送达或跨重启exactly-once） | `pai/specs/delegate-alert-outbox/spec.md`、`docs/prd/flows.md` H2-R3 |
| 22 | H2-R4 通知ID展示成功后占用；撤权原子清pending并保持返回/存储一致 | 完成本地验收并归档（`local_artifact`，可注入适配器单测+真实服务集成；不代表真实系统通知送达） | `pai/specs/alert-id-post-show/spec.md`、`docs/prd/flows.md` H2-R4 |
| 23 | H2-R5 完成写盘失败回滚，stop如实保存错误，重启复用投影并提醒一次 | 完成本地验收并归档（`local_artifact`，包装存储异常注入+真实服务恢复；不代表真实磁盘故障或平台通知） | `pai/specs/delegate-completion-rollback/spec.md`、`docs/prd/flows.md` H2-R5 |
| 24 | H4-R1 Harness 真实执行第一切片：后台 queued research/draft 实际由 HarnessRuntime.run 调度，checkpoint/恢复/提醒语义保留 | 完成本地验收并归档（`local_artifact`，真实服务与核心 runtime 集成、拦截真实 run 验证；模型/检索仍 host adapter，worker/故事/旧控面迁移未完成） | `pai/specs/delegate-runtime-orchestration/spec.md`、`docs/prd/flows.md` H4-R1 |
| 25 | H4-R2 后台控制面：recover/createSession、遗留 running、显式 requeue 与旧 done 复用全部由 HarnessRuntime 管理 | 完成本地验收并归档（`local_artifact`，真实服务/核心控制 API spy、原始事件崩溃夹具；无跨进程锁、真实worker/故事/桌面状态） | `pai/specs/delegate-runtime-control/spec.md`、`docs/prd/flows.md` H4-R2 |
| 26 | H4-R3 故事工具由真实 HarnessRuntime 调度生成；确认重试/计费/取消/轮转保持，修复执行前 Harness 错误遗留 pending | 完成本地验收并归档（`local_artifact`，生产 storyTools spy+既有真实模型fixture回归；仍主进程 adapter，无真实供应商/worker/桌面状态） | `pai/specs/story-runtime-orchestration/spec.md`、`docs/prd/flows.md` H4-R3 |
| 27 | H4-R4 核心 worker 宿主能力桥：真实权限子进程经 allowlist IPC 调宿主能力，凭证不泄漏，预算/unknown/取消及runtime集成实测 | 完成本地验收并归档（`local_artifact`，真实子进程IPC与fixture；生产能力runner尚未注册，不代表网络隔离/桌面状态） | `pai/specs/harness-host-capability-bridge/spec.md`、`docs/prd/flows.md` H4-R4 |
| 28 | H4-R5 后台生产 worker 接线：单次绑定宿主能力、宿主可信结果、allowWorkspaceRead=false 最小权限、真实暂停取消与资源打包 | 完成本地验收并归档（`local_artifact`，真实子进程/恶意worker/构建清单与Electron smoke；故事仍host runner、桌面状态和打包后台实测未完成） | `pai/specs/delegate-production-worker/spec.md`、`docs/prd/flows.md` H4-R5 |
| 29 | H4-R6 任务页读取真实 Harness 状态、步骤与 unknown，安全降级损坏日志并防账号/乱序轮询覆盖 | 完成本地验收并归档（`local_artifact`，真实服务running/completed与poller延迟响应回归；只读观察，无直接控制/故事面板） | `pai/specs/harness-observable-status/spec.md`、`docs/prd/flows.md` H4-R6 |
| 30 | H4-R7 撤权终止真实 worker/能力并结算检查点，所有退出路径将未完成 Harness 落 cancelled，completed不改写 | 完成本地验收并归档（`local_artifact`，生产worker运行中与启动恢复竞态撤权回归；不等于完整直接控制UI） | `pai/specs/revoke-harness-terminal/spec.md`、`docs/prd/flows.md` H4-R7 |
| 31 | H4-R8 故事执行状态可观察：故事工具返回真实 HarnessSession 状态，渲染轮询防旧响应覆盖 | 完成本地验收并归档（`local_artifact`，storyTools/poller 单测与 Electron 回归；不代表可直接暂停或控制故事） | `pai/specs/story-observable-status/spec.md` |
| 32 | 通用聊天路由：左侧普通问答直答、受控动作选择与来源错误类型化，不回落伪故事 | 完成本地验收并归档（`local_artifact`，注入依赖单测、Electron 与打包烟雾；真实模型未验） | `pai/specs/assistant-chat-routing/spec.md` |
| 33 | AI 只读列表：作品、后台委托、任务排期摘要仅返回受控条数/标题/状态 | 完成本地验收并归档（`local_artifact`，宿主回调单测与真实 Electron 只读查询） | `pai/specs/assistant-works-list/spec.md`、`pai/specs/assistant-delegates-list/spec.md`、`pai/specs/assistant-tasks-list/spec.md` |
| 34 | 路由自身费用保护：共享检查点、未知确认、原生取消传播与可见停止按钮 | 完成本地验收并归档（`local_artifact`，确定性路由/检查点测试与 Electron 挂起请求取消；真实供应商未验） | `pai/specs/assistant-router-checkpoint/spec.md`、`pai/specs/assistant-router-cancel/spec.md`、`pai/specs/assistant-stop-control/spec.md` |
| 35 | AI 授权资料召回：模型选 library.recall，宿主按当前账号读真实授权摘录并标不可信 | 完成本地验收并归档（`local_artifact`，单测、真实 Electron/打包本地资料命中；公开联网/真实模型未验） | `pai/specs/assistant-library-recall/spec.md` |
| 36 | 委托原生暂停/恢复：不中止在途步骤，结算已付费结果，恢复不重放，竞态与等待反馈 | 完成本地验收并归档（`local_artifact`，真实生产 worker 门控及打包烟雾；界面点击暂停专项未验） | `pai/specs/delegate-native-pause/spec.md`、`pai/specs/delegate-pause-feedback/spec.md` |
| 37 | AI 可逆委托控制：按明确主题匹配当前账号，聊天暂停/恢复真实委托并保存候选 | 完成本地验收并归档（`local_artifact`，单测、开发 Electron 与最新打包二进制端到端；真实模型/安装版未验） | `pai/specs/assistant-delegate-control/spec.md` |
| 38 | AI 撤权原句确认：模型提出撤权前必须核验用户原始整句，宿主唯一匹配并保持已完成原生历史 | 完成本地验收并归档（`local_artifact`，路由18/18与真实Electron/打包二进制原句撤权；真实模型/安装版未验） | `pai/specs/assistant-delegate-revoke-confirm/spec.md` |
| 39 | AI 创建付费后台委托原句确认：标题、平台与提醒开关须完整原句，真实委托创建后进入既有原生控制链 | 完成本地验收并归档（`local_artifact`，路由19/19、真实开发与打包Electron聊天创建→暂停→继续→撤权；真实模型/安装版未验） | `pai/specs/assistant-delegate-create-confirm/spec.md` |
| 40 | 左栏原生工具调用多轮 Agent：自由聊天携带历史，确有需要才调用 tools/tool_calls，保留付费确认与逐轮计费边界 | 完成本地验收并归档（`local_artifact`，新Agent单测、开发与最新打包Electron真实协议夹具；真实供应商付费行为未验） | `pai/specs/assistant-native-tool-agent/spec.md` |

## 停止与恢复条件

- 每个批次须有先写的 L1 测试或反例、独立复核、`.scripts/verify.sh` 完整结果与 PAI 状态更新，才可勾销。
- 真实模型/真实平台账号/安装版长时间恢复/真人采用无法由本地合成样本代替；遇到这些项保留为外部阻塞，不冒充产品通过。
- 无安全可做项、权限/费用新增、用户暂停或达到本轮预算时保留当前检查点并停止新派工。
