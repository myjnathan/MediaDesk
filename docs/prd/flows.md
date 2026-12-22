---
created: 2026-12-22
updated: 2026-12-22
---

# 端到端动线与断点审计（Phase 1）

> 基线：分支 `feat/flow-continuity-headless`，HEAD `2976c6b`。审计对象为 `apps/desktop/src/renderer-react/` 的状态层、工作区、抽屉与资料组件。
> 行号约定：除非另写完整路径，文中 `file:line` 相对 `apps/desktop/src/renderer-react/`。本文只记录源码可复核的断点，不修改实现。

## 1. 端到端流程图（Mermaid）

### J1 模型配置与状态同步

```mermaid
flowchart TD
  A["空态工作台"] --> E["对话栏模型标签（演示模式）"]
  A --> B["设置图标 ⌘,"]
  B --> C["设置抽屉"]
  C --> D["模型 API 接入 / API 与密钥"]
  E --> D
  D --> F["新增或编辑供应商"]
  F --> G["保存配置 / 设为当前 / 删除"]
  G --> H["refreshLlmLabel 同步 store"]
  H --> I["返回设置 / 关闭抽屉"]
  I --> A
  H -.->|"配置读取失败仍 toast 成功 F01"| J["对话栏标签滞留旧模型"]
  D -.->|"返回固定回设置，无来源或工作台直达 F02"| C
```

### J2 资料接入与引用闭环

```mermaid
flowchart LR
  A["对话栏 + 引用资料"] --> B["资料库"]
  B --> C["接入文件夹"]
  B --> D["全部资料搜索"]
  B --> E["文件夹浏览"]
  B --> F["专题 Wiki"]
  C --> G["LibraryRail 接入弹层"]
  G -.->|"取消被当作错误提示 F03"| G
  D --> H["FileSheet / WikiSheet"]
  E --> H
  F --> I["WikiSheet 引用来源"]
  H --> J["引用到对话 citeFile / citeTopic"]
  I --> J
  J --> K["setArea home + attachedRefs chip"]
  K --> L["发送 generateBilingual"]
  L --> M{"成功?"}
  M -->|"是"| N["消费并清空 attachedRefs"]
  M -->|"否"| O["保留 refs 与失败消息"]
  B -.->|"切页后浏览/搜索/选中丢失 F04"| C
  P["来源与授权 AccessSheet：查看 / 打开"] --> Q["openFile 已设置 file"]
  Q -.->|"mode 仍为 access，renderSheet 仍返回 AccessSheet F05"| P
  R["撤销授权文件夹"] -.->|"attachedRefs 未清理，后续生成仍携带 F06"| L
```

### J3 双语创作、跨视图编辑、预览与短片

```mermaid
flowchart TD
  G["输入目标 generateBilingual"] --> S["bilingual-save 得到 doc"]
  S --> T["viewTab = xhs 小红书"]
  T --> U["标签：小红书 / X 英文 / 代码短片 / 本地分发"]
  U --> V["Mode A 创作 / B 专注编辑 / C 发布前预览"]
  T --> W["编辑卡片 / 文案 → bilingual-edit 新版本"]
  W --> X["所有视图读同一 doc"]
  U --> Y["X 英文 TextReadingStage"]
  U --> Z["代码短片 VideoStage renderVideo"]
  U --> AA["本地分发 DeliveryStage"]
  AA -.->|"未做审核/登录 gate，与分发弹窗不一致 F09"| AB["deliverBatch"]
  S -.->|"未重置 mode，继承上次 B/C F07"| V
  U -.->|"video/delivery 下编辑与审核隐式作用于 xhs F08"| W
  U --> AC["历史版本 HistoryDrawer"]
  AC --> AD["restoreRevision 生成新版本"]
  AD --> W
```

### J4 审核、分发、平台登录返回栈与头像待处理

```mermaid
flowchart TD
  A["创作页或作品详情 点分发"] --> B["DeliveryModal 多平台分发"]
  B --> C{"当前版本已审核?"}
  C -->|"否"| D["审核 → approveEdition → reloadDelivery"]
  C -->|"是"| E{"平台已登录?"}
  D --> B
  E -->|"否"| F["去登录 → setDrawer accounts"]
  F --> G["AccountsDrawer 打开登录 / 刷新会话"]
  G -.->|"只能返回设置，无法回到分发弹窗 F11"| H["SettingsDrawer"]
  E -->|"是"| I["勾选目标 → dispatch"]
  I --> J["pending → 回执核实 done / rejected"]
  K["头像"] --> L["AvatarDrawer 待我处理"]
  L --> M["X 英文版 去审核"]
  M --> N["openWorkDetail(workId) 丢弃 label 与 edition"]
  N --> O["WorkDetailDrawer 顶部默认展示小红书块"]
  O --> P["进入创作编辑 openBilingual"]
  P -.->|"强制 viewTab = xhs，未落到 X 英文 tab F10"| Q["CreationWorkspace 小红书"]
```

### J5 作品库、详情抽屉、创作编辑与多平台分发往返

```mermaid
flowchart TD
  A["作品页 WorksWorkspace"] --> B["refreshBilingualList + 读取 journals"]
  B --> C["行列表 describeBilingual"]
  C --> D["点行或审核与分发 → openDetail"]
  D --> E["WorkDetailDrawer 读取 doc + journal"]
  E --> F["审核当前版本 → refreshBilingualList"]
  F --> C
  E --> G["进入创作编辑 → openBilingual"]
  G --> H["home / xhs tab（见 F10）"]
  E --> I["多平台分发 → loadWorkForDelivery → drawer = delivery"]
  I --> J["DeliveryModal 审核 / 分发"]
  J -.->|"不刷新 bilingualList / journals，返回列表徽标陈旧 F12"| C
  J --> K["关闭 → setDrawer null"]
  K -.->|"详情抽屉丢失仅回列表，activeWorkId 仍高亮 F13"| C
  B -.->|"IPC 失败仅写 store.error，列表显示空态 F14"| L["空列表且无错误提示"]
```

### J6 任务页、⌘K 查找器、身份切换、Esc 与 Toast 隔离

```mermaid
flowchart TD
  N["顶部导航 / ⌘K / 头像 / 键盘"] --> A{"入口"}
  A -->|"点击导航"| B["setArea 切页"]
  B -.->|"toast 全局未清理，旧提示滞留新页 F16"| T["md-toast 继续显示"]
  A -->|"⌘K"| C["setDrawer finder 覆盖原 drawer"]
  C --> D["选择结果：作品 / 资料 / 任务 / 设置"]
  D --> E["setDrawer workDetail 等 或 setArea"]
  A -->|"Escape"| F{"当前层"}
  F -->|"drawer != null"| G["setDrawer null，整层全关且无栈"]
  F -->|"fullscreen"| H["退出全屏"]
  F -->|"area != home"| I["setArea home"]
  F -.->|"工作区模态框是局部 state，Esc 不处理 F15"| J["CardEdit / Copy / X / Approve 仍开"]
  A -->|"头像"| K["AvatarDrawer 切换身份"]
  K --> L["switchCreatorAccount"]
  L -.->|"未检查 store.busy，飞行中生成或编辑回写旧身份内容 F17"| M["新身份 doc / chat 被污染"]
  A -->|"任务"| P["TasksWorkspace"]
  P --> Q["本地提醒完成 / 委托暂停继续撤权"]
```

## 2. 动线断点清单

| ID | 旅程 | 位置 | 当前断流表现 | 严重度 | 分类 | 目标行为（可复测） | 验证层 |
|---|---|---|---|---|---|---|---|
| F01 | J1 | `state/app-store.ts:162-176`、`ui/drawers/ApiConfigDrawer.tsx:141-142,157-158,178-179` | `refreshLlmLabel` 吞掉 `llm:get-config` 失败并返回 `undefined`，保存/切换/删除仍弹成功 toast；对话栏标签保持旧值 | P2 | 实现缺陷 | 同步失败时不得弹成功 toast，并保留可重试错误；成功时对话栏与设置抽屉标签同步更新 | L1+L2 |
| F02 | J1 | `ui/drawers/ApiConfigDrawer.tsx:232-235`、`ui/ConversationPane.tsx:156-159`、`ui/drawers/SettingsDrawer.tsx:35-49` | 从对话栏模型标签可直达 API 抽屉，但“返回设置”固定回设置；没有来源感知或“返回工作台”出口 | P2 | G1 规格缺口 | 明确返回语义：从对话栏进入时回到来源工作台；设置收尾提供明确返回工作台出口 | L2 |
| F03 | J2 | `ui/sources/LibraryRail.tsx:40-50`、`ui/sources/useLibrary.ts:180-186` | `libraryApi.attach` 返回 `{ canceled: true }` 时返回“未选择文件夹。”，接入弹层以红色错误态显示用户主动取消 | P2 | 实现缺陷 | 用户取消系统选择器时静默关闭弹层，不产生错误文案或红色告警 | L2 |
| F04 | J2 | `ui/AppShell.tsx:208-211`、`ui/sources/useLibrary.ts:27-45,324,343` | `SourcesWorkspace` 与 `useLibrary` 随切页卸载，浏览目录、搜索词、已选文件/专题全部重置；引用后返回再进资料页需重走路径 | P2 | G1 规格缺口 | 定义并保持会话内资料页状态（或从引用来源能回到原条目与位置） | L2 |
| F05 | J2 | `ui/SourcesWorkspace.tsx:25-39`、`ui/sources/useLibrary.ts:134-147`、`ui/sources/AccessSheet.tsx:99-106,125-130`、`ui/sources/WikiSheet.tsx:99` | `mode === "access"` 时 `renderSheet` 永远先返回 `AccessSheet`；点击提醒“查看”或说明“打开”后 `openFile` 已设 `file`，界面仍停在 AccessSheet，按钮形同无效；Wiki 内打开来源时左栏仍高亮专题 | P1 | 实现缺陷 | 从 AccessSheet 打开文件后切到文件详情（并同步模式/高亮）；Wiki 内打开引用来源时左侧模式与面包屑一致 | L2 |
| F06 | J2 | `ui/sources/useLibrary.ts:195-212,315-325`、`ui/sources/AccessSheet.tsx:42-44`、`state/app-store.ts:106-112,216,228` | 撤销文件夹只清本地 `browse` / `file` / `selectedAccessId`，已引用到对话的 `attachedRefs` 保留，下一次 `generateBilingual` 仍把该目录文本作为 `attachment.localText` 发出 | P1 | 实现缺陷 | 撤销后同步移除该文件夹来源的引用 chip，并阻止其文本进入后续生成请求 | L1+L2 |
| F07 | J3 | `state/app-store.ts:257-267,200-204`、对照 `:68,126` | `generateBilingual` 成功与 `openBilingual` 均未重置 `mode`；上次停留在 B/C 时新作品或重开作品直接进入专注编辑/发布预览 | P2 | 实现缺陷 | 新生成或打开作品后默认回到 Mode A，或按作品持久化明确模式并可见 | L1 |
| F08 | J3 | `ui/CreationWorkspace.tsx:66,75-82,132-147`、`ui/HistoryDrawer.tsx:18` | 在代码短片/本地分发 tab 下，“编辑卡片”“审核”隐式作用于小红书版本；点击编辑还会隐式切到 xhs；历史版本也只按小红书展示，界面未标明作用域 | P2 | G1 规格缺口 | 明确各 tab 下编辑/审核/历史的目标版本与标签；video/delivery 操作作用域可见且可预测 | L2+L3 |
| F09 | J3 | `ui/DeliveryStage.tsx:25-28,71-82`、`ui/drawers/DeliveryModal.tsx:150-152,186-199`、`apps/desktop/src/main/bilingual-handoff.ts:243-249` | 本地分发 tab 两个目标默认勾选且无审核/登录门禁，可提交未审核或未登录目标，随后才收到后端拒绝；多平台分发弹窗则严格按已审核且已登录才可勾选 | P2 | 实现缺陷 | 两个分发入口共用同一资格判定与说明，未审核或未登录时禁止勾选并解释原因 | L2 |
| F10 | J4 | `ui/drawers/AvatarDrawer.tsx:9-13,15-35,143-146,275`、`ui/WorkDetailDrawer.tsx:222-225`、`state/app-store.ts:200-204` | 待我处理列表丢弃 `label`（小红书/X）语义，去审核统一打开默认停在顶部小红书块的详情；“进入创作编辑”调用 `openBilingual` 又固定 `viewTab: "xhs"` | P1 | 实现缺陷 | 点“X 英文版 去审核”定位到 X 版本（详情聚焦 X 或创作页 `viewTab: "x"`），不得回落到小红书 | L1+L2 |
| F11 | J4 | `ui/drawers/DeliveryModal.tsx:286-289,328-331`、`ui/drawers/AccountsDrawer.tsx:46-78,82-85,126-134`、`state/app-store.ts:102` | 分发弹窗“去登录/管理平台账号”用 `setDrawer("accounts")` 替换当前抽屉；账号抽屉只能“返回设置”，无法返回刚才的分发弹窗；登录状态也需手动刷新 | P1 | 实现缺陷 | 账号抽屉提供返回分发弹窗的路径并保留弹窗选择/结果状态；登录窗口返回后刷新会话状态 | L2 |
| F12 | J5 | `ui/WorksWorkspace.tsx:35-69,71-77`、`state/app-store.ts:49-64,311-336`、`ui/drawers/DeliveryModal.tsx:169-199`、对照 `ui/WorkDetailDrawer.tsx:129` | 在分发弹窗内审核或提交分发后不刷新 `bilingualList` / `journals`，关闭弹窗回到作品列表时状态徽标仍是旧值；只有从详情抽屉审核才刷新 | P1 | 实现缺陷 | 分发弹窗审核或分发后让列表与 journals 失效重取，返回列表立即显示最新审核/交接状态 | L1+L2 |
| F13 | J5 | `ui/WorkDetailDrawer.tsx:213-221`、`state/app-actions.ts:6-20`、`ui/drawers/DeliveryModal.tsx:332`、`ui/WorksWorkspace.tsx:79-82,107` | 详情抽屉点“多平台分发”后抽屉被替换，关闭分发弹窗直接回到作品列表，不回到详情；`activeWorkId` 保留导致列表行仍高亮 | P2 | 实现缺陷 | 关闭分发视图返回作品详情抽屉（保留来源层）；或在往返后清除非当前详情的高亮状态 | L2 |
| F14 | J5 | `ui/WorksWorkspace.tsx:23-33,99-102`、`state/app-store.ts:178-185`、`ui/CreationWorkspace.tsx:110` | `refreshBilingualList` 失败只写全局 `error`；作品页不渲染该错误，列表落到“还没有匹配的作品”空态，失败与空数据不可区分 | P2 | 实现缺陷 | 列表读取失败显示错误与重试入口，不展示为“没有作品” | L2 |
| F15 | J6 | `ui/AppShell.tsx:61-64,73-88`、`ui/CreationWorkspace.tsx:32,153`、`ui/WorkspaceModals.tsx:20-27`、`ui/Dialog.tsx:12-34`、`state/app-store.ts:102` | Esc 遇到 drawer 直接 `setDrawer(null)` 无逐层返回；⌘K 覆盖原 drawer 后无栈恢复；工作区编辑/审核弹窗为局部 state，Dialog 无 Esc 处理，Esc 对模态框无效且 1/2/3 仍可在模态框后切 mode | P1 | 实现缺陷 | Esc 按“模态框 → 子抽屉 → 抽屉 → 全屏 → 非创作区回创作”逐层关闭；⌘K 关闭后恢复原抽屉；模态框打开时屏蔽底层快捷键 | L2 |
| F16 | J6 | `state/app-store.ts:90,133-137,119-132`、`ui/AppShell.tsx:164,260` | `toast` 为全局状态且有 2700ms 定时器，`setArea` / 导航切页 / `startNewChat` 均不清理，旧 toast 会跨页滞留遮挡 | P2 | 实现缺陷 | 切页或新对话时清空 toast 并取消旧定时器，旧提示不得出现在新页面 | L1+L2 |
| F17 | J6 | `state/app-actions.ts:22-41`、`ui/drawers/AvatarDrawer.tsx:110-125,232,249`、`state/app-store.ts:49-64,213-279` | `switchCreatorAccount` 不检查 store `busy`；切换前已发出的生成/编辑响应落地时仍写入新身份的 `doc` / `chatMessages`，可把旧身份私有内容写入新身份 | P0 | 实现缺陷 | 身份切换与飞行中请求互斥：忙时拒绝或等待；异步响应带身份键并丢弃过期结果，切换后同时清理 toast/旧状态 | L1+L2 |

## 3. L1 纯 Node 无头测试矩阵

对应后续 `tests/flow-continuity-headless.test.ts`。用 `window.creatorhub.invoke`  stub（或抽出的纯状态函数）在 Node 中驱动，不启动 Electron；先保留失败对照，再在修复后转绿。

| ID | 对应断点 | 前置 | 动作序列 | 断言目标（基线应失败） |
|---|---|---|---|---|
| T01 | F01 | stub `llm:get-config` 返回 rejected；store `llmLabel` 为旧模型 | 调用 `refreshLlmLabel()`；再走保存/切换/删除包装逻辑 | `refreshLlmLabel` 明确回报失败（抛错或返回 false），失败时不得触发成功 toast/成功状态；成功场景 `llmLabel` 与 `llmActiveId` 同步更新 |
| T02 | F06 | store 持有 `attachedRefs` 含 `lib:folder/rel`；`creator:library` stub 可撤销并保留记录 | 调用资料撤销动作；随后 `generateBilingual` 捕获请求载荷 | 撤销后该 folder 的 attachedRefs 被移除；`attachment.localText` 不包含被撤销文本；再次引用需重新授权 |
| T03 | F07 | stub `studio:works` 生成与保存成功；store `mode: "C"` | 调用 `generateBilingual("目标")`；另测 `openBilingual(id)` 前设 `mode: "B"` | 两次打开成功后 `state.mode === "A"`（或按文档化的作品模式恢复），不得继承上一次 B/C |
| T04 | F10 | `bilingualList` 含 X 未审核项；stub `studio:works bilingual-load` 返回文档 | 以 X 版 PendingApproval 触发审核入口；调用扩展后的打开动作 | 目标态 `viewTab === "x"` 或详情定位字段为 `x`；不得固定为 `"xhs"` |
| T05 | F12 | stub `studio:works bilingual-approve` 与 `bilingual-deliver` 成功；记录 invoke 调用序列 | 调用 `approveEdition("x", rev)` 与 `deliverBatch(["x-en"])` | 动作完成后触发 `worker` 列表刷新（调用 `bilingual-list`）并更新列表失效令牌/journals 输入；列表行状态可重新计算 |
| T06 | F16 | store 中 `toast` 为空；可注入假定时器 | `showToast("旧提示")` → `setArea("sources")`；再测 `startNewChat()` | 切页后 `toast === ""` 且旧定时器被清除；新对话后同样不残留 |
| T07 | F17 | stub `studio:works story-bilingual` 延迟 promise；stub `creator:accounts select` 立即返回新身份 | 开始 `generateBilingual`；在生成未完成时调用 `switchCreatorAccount(select)`；随后 resolve 延迟响应 | 切换后新身份的 `doc` / `chatMessages` 不被旧响应写入；或选中的是“忙时拒绝切换”契约；失败对照为旧响应写入新身份 |

## 4. L2 无头 Electron 连续剧 E2E 清单

对应后续 `scripts/smoke-continuity.mjs`（复用 `scripts/smoke-app.mjs` 的隔离 home 与 `invoke` 辅助，Playwright 驱动 Electron）。每条按连续点击/快捷键执行并在跨页往返后断言，优先复现第 2 节失败对照。

| ID | 剧本（连续动作） | 跨页往返断言 | 对应断点 |
|---|---|---|---|
| E01 | 启动空态 → 打开设置 → API 与密钥 → 新增供应商并保存 → 关闭抽屉；再打开标签点“设为当前”、删除并确认 | 对话栏模型标签与设置抽屉当前模型一致；删除后回到“演示模式”；stub 配置读取失败时不出现成功 toast | F01、F02 |
| E02 | 对话栏点模型标签进入 API 抽屉 → 返回设置 → Esc 逐层关闭；再从设置进入 API 后验证返回落点 | API 从对话栏直达时返回来源工作台；设置子页面包屑/返回栈符合定义；Esc 只关一层 | F02、F15 |
| E03 | 资料 → 接入文件夹弹层点取消（stub canceled）→ 重新接入成功 → 浏览/搜索 → 打开文件 → “引用到对话” → 输入框回车发送 | 取消不显示红色错误；引用后自动回创作页且 chip 可见；发送成功后 chip 清空且生成请求带引用文本；失败时 chip 保留 | F03、F04 |
| E04 | 资料 → 来源与授权 → 点提醒“查看”或说明“打开” → 断言文件详情出现；Wiki 引用来源打开后核对左栏；先引用文件再撤销文件夹；切到创作再返回资料 | 不再停留在 AccessSheet；左栏高亮与右侧一致；撤销后引用 chip 移除且下一次生成不含该文本；资料页返回保留（或提示已重置） | F05、F06、F04 |
| E05 | 生成一份双语作品 → 按 1/2/3 切 Mode A/B/C → 依次切小红书/X 英文/代码短片/本地分发 → 编辑卡片与 X 文案 → 历史版本恢复 → 生成短视频并重开标签；再在未审核/未登录状态尝试本地分发 | 新生成/重开默认回 Mode A；video/delivery 下编辑与审核的作用域标注清晰可复测；本地分发 tab 与弹窗门禁一致；视频重载可播放 | F07、F08、F09 |
| E06 | 构造 X 未审核作品 → 点头像 → 待我处理 → 点“X 英文版 去审核” → 进入创作编辑 → 在 X tab 审核；返回作品页核对头像 dot | 去审核定位到 X 版本而非默认小红书；进入创作后 `aria-selected` 在“X 英文”；两端均审核后头像 dot 消失 | F10 |
| E07 | 分发弹窗对未审核端点审核 → 对未登录端点“去登录” → 账号抽屉登录/刷新 → 返回分发弹窗 → 勾选已审核已登录端提交 → 处理 pending/unknown 与仅查询 | 从账号抽屉可返回原分发弹窗且选择/结果状态保留；返回后会话刷新；unknown 仅查询不自动重发，确认后才可重试 | F11 |
| E08 | 作品列表 → 开详情 → 审核一端 → 关闭详情核对列表徽标；再开详情 → 多平台分发 → 在弹窗审核/分发 → 关闭弹窗核对列表；核对是否回到详情 | 每次审核/分发后列表徽标实时刷新（不陈旧）；分发弹窗关闭回到详情（或有明确来源返回）；高亮一致 | F12、F13 |
| E09 | 任务页创建完成提醒与委托暂停/继续/撤权；⌘K 搜索作品/资料/任务/设置并用 Enter 选择；在抽屉上开 ⌘K 后 Esc；在编辑/审核模态框按 Esc 与 1/2/3；切页观察 toast；生成中切换身份 | 查找器可作为层叠加并恢复原抽屉；Esc 逐层关闭且模态框可关；模态框后快捷键不穿透；切页 toast 清空；生成中切换身份不污染新身份 | F15、F16、F17 |
| E10 | stub `studio:works bilingual-list` 失败进入作品页；再恢复后重试 | 作品页显示错误与重试入口，不显示“还没有匹配的作品”；重试后恢复列表 | F14 |

## 5. L3 Computer Use 视觉与手感终验检查单

仅在 L1 + L2 全绿后执行；以下为自动化难以判定的视觉、动效与手感项，逐项记录截图/录屏证据，不得以脚本断言替代。

- [ ] **层级与焦点**：设置子抽屉、分发/登录往返、作品详情/分发往返的滑入方向与层级符合来源关系；关闭后焦点回到触发按钮，输入框不丢焦点。
- [ ] **Esc/遮罩手感**：逐层关闭（模态框 → 子抽屉 → 抽屉 → 全屏 → 创作）无闪屏、无整页重挂载跳动；遮罩点击与 Esc 行为一致。
- [ ] **Toast 视觉隔离**：切页或新对话后不出现旧 toast；toast 不遮挡底部主 CTA 或弹窗操作区；2.7 秒消失节奏稳定、无重叠。
- [ ] **状态高亮一致**：左侧资料栏、文件夹面包屑、右侧文件/Wiki/AccessSheet 高亮同步；Works 行高亮仅在当前详情存在时出现；无双重高亮。
- [ ] **跨视图文案与归属**：小红书/X 英文/代码短片/本地分发 tab 下按钮文案清晰标明作用的版本与账号；审核弹窗标题、内容与当前 tab 不矛盾。
- [ ] **空态、错误态与取消**：接入文件夹取消无红色错误；作品列表加载失败呈现错误与重试，不与空列表混淆；生成失败保留输入与引用 chip 的视觉提示清晰。
- [ ] **排版与留白**：工具栏按钮（历史版本/编辑卡片/保存/审核/分发作品）在长模型标签、长作品标题、窄窗口下不换行错位；弹窗/抽屉边距、分隔线与卡片层级符合 Craft Floor，无嵌套卡片与 emoji 图标。
- [ ] **多身份切换观感**：切换身份后画布清空、标签与 chip 同步消失、头像/名称立即一致；切换过程无旧内容闪现或短暂残留。
- [ ] **动效与可访问性**：抽屉/模态框出现收起不抢滚动；键盘 Tab 顺序与 `aria-label`、`aria-pressed`、`role=tab` 选中态在视觉上可辨；对比度符合设计 token。
- [ ] **短视频与分发预览**：视频控制条、静音/平台遮罩切换、本地分发状态行与回执结果在真实窗口尺寸下对齐、无溢出，状态徽标（已审核/待审核/待核实/已回读）颜色与文案一致。

## 6. 联网检索配置与阻断恢复（F18）

> 背景：本机升级后若 `creator/extensions-v1.json` 残留 `searchMode: "off"`，后端 `story-bilingual` 会按零出网契约拒绝调用模型与检索，但新版 `ToolsDrawer` 缺少 `searchMode` / `searchProvider` / 搜索密钥设置入口，报错文案仍指向旧名称「扩展设置」，且空态报错无直达恢复按钮。

```mermaid
flowchart TD
  A["creator/extensions-v1.json: searchMode=off"] --> B["用户在对话栏提交创作目标"]
  B --> C["story-tools 零出网拦截并提示设置路径"]
  C --> D["空态错误区显示 alert + 前往开启联网检索 CTA"]
  D --> E["打开 ToolsDrawer（设置 → 工具中心）"]
  E --> F["联网检索分区：模式(auto/on/off) · 来源(wiki/deepseek/brave) · 搜索 Key"]
  F -->|"来源为 deepseek/brave"| G["显示搜索 API Key 密码框与已保存状态"]
  F -->|"点击保存检索设置"| H["creator:tools op=settings 持久化并弹出 toast"]
  H --> I["关闭并重开 ToolsDrawer 校验持久化"]
  I --> J["回到创作页重新发起，恢复正常检索与生成"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T08 | `getErrorRecoveryAction` 正确将联网检索/搜索密钥错误映射到 `tools`、模型/API 密钥错误映射到 `api`、普通错误返回 `null`，且 `pushDrawer` 保持返回栈 |
| L2 无头 E2E | E11 | 置 `searchMode: "off"` 后发送消息 → 空态报错出现 `前往开启联网检索` → 点击打开 `ToolsDrawer` → 切换 `deepseek`/`brave`/`wiki` 校验密钥输入框显隐 → 切回 `auto` + `wiki` 保存并提示 toast → 关开抽屉确认持久化 |
| L3 视觉终验 | L3-F18 | 核查报错恢复按钮、设置抽屉文案、`ToolsDrawer` `联网检索` 三态（`off` / `deepseek` / `auto` 已保存）布局、对齐、可读性与 toast 零遮挡 |
