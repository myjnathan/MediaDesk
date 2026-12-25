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

## 7. 工具中心来源返回与搜索密钥清理（F19）

> 背景：PR #86 的后续注记明确留下三项：`ToolsDrawer` 返回按钮未按来源出栈，`FinderModal` 搜不到「联网检索」，已保存搜索 API Key 没有清除动作。旧路径从设置进入工具中心后固定 `setDrawer("settings")`，从错误恢复或全局查找进入也伪装成设置子页；密钥只能覆盖不能撤销。

```mermaid
flowchart TD
  A["设置 → 工具中心"] --> B["pushDrawer 栈: settings, tools"]
  C["全局搜索输入「联网检索」"] --> D["命中工具中心设置入口"]
  E["错误恢复 CTA → 工具中心"] --> F["抽屉栈: tools"]
  B --> G["返回按钮显示「返回设置」并 popDrawer"]
  G --> H["回到设置；Esc 同样只退一层"]
  D --> I["打开工具中心（全局搜索入口）"]
  F --> I
  I --> J["返回按钮显示「返回工作台」并 popDrawer"]
  J --> K["回到工作台，不伪造设置层"]
  B --> L["deepseek/brave 已保存密钥可见「清除已保存密钥」"]
  L --> M["creator:tools op=clear-search-key 删除 Vault 凭据并 flush"]
  M --> N["hasKey=false、按钮消失；重开仍无密钥，正文/回执不回显明文"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T09 | `pushDrawer("settings") → pushDrawer("tools") → popDrawer()` 回设置；直接/回退入口只退到工作台；全局查找关键词「联网检索」命中工具中心；后端清除动作删除对应 Vault 密钥、`hasKey=false`、重复清除幂等且响应无明文；`flush` 失败时恢复原密钥并保持 `hasKey=true` |
| L2 无头 E2E | E12 | 设置 → 工具中心经界面选择 deepseek、输入并保存密钥 → 点击「清除已保存密钥」toast 与徽标/按钮消失 → 返回设置；⌘K 搜索「联网检索」→ 进入工具中心 → 返回工作台且无残留设置层 |
| L3 视觉终验 | L3-F19 | 核查两种来源下返回按钮文案、已保存状态/清除按钮对齐、toast 不遮挡操作区，清除后重开无「已保存密钥」残留 |

## 8. 联网检索来源相关性过滤（F20）

> 背景：真实维基百科检索会返回与目标话题无关的热门条目，旧实现把 API 前五条直接作为「检索来源」展示，导致模型上下文和来源引用出现离题条目。查不到相关资料时应明确标缺，不用离题结果凑数。

```mermaid
flowchart LR
  A["用户目标经 searchQuery 得到检索主题"] --> B["对应来源 API 返回候选条目"]
  B --> C{"维基百科来源？"}
  C -->|否| D["保留既有来源解析与去重"]
  C -->|是| E["按主题词（英文词/中文双字）给标题与摘要打分"]
  E --> F["过滤零分离题条目并按分数稳定排序"]
  F --> G{"仍有相关条目？"}
  G -->|有| H["只输出相关来源到上下文与引用列表"]
  G -->|无| I["提示未找到相关资料，不生成伪造引用"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T10 | 维基候选同时含离题、标题相关和摘要相关条目时只保留相关项且标题命中优先；全部离题时 `sources=[]` 并给出「未找到相关资料」，正文/通知不含离题片段；短英文词（AI）、单字（猫）、主题词（新闻）与 C++ 保留，Apple/internet 不匹配离题文本中的 a/in，标点/无主题查询不编造来源 |
| L2 无头 E2E | E16 | 隔离 Electron 仅以 `MEDIADESK_E2E=1` 下的回环基址 `MEDIADESK_E2E_WIKI_BASE_URL` 注入固定维基 HTTP 响应，配本地模型桩驱动真实对话生成：相关查询的作品详情只展示相关来源、不出现离题条目；全离题查询不编造来源并显示「未找到相关资料」与资料缺口；同一生成内 A→B(503)→A 复用 A 的缓存，A/B 各只请求一次且 A 的无结果通知不重复；搜索请求只到回环注入地址，非回环/非 E2E/缺失或空基址覆盖被拒绝且零 fetch |
| L3 视觉终验 | L3-F20 | 2026-12-23 已查看 1280×840 隔离 Electron 作品详情滚动到底部截图：相关作品在「引用与追溯」列出“量子计算 · zh.wikipedia.org”“科普文章 · zh.wikipedia.org”，无离题条目且不被固定底栏遮挡；全离题作品显示“暂无外部引用来源。”与单条“维基百科 · 未找到相关资料”，以及另一查询独立的“搜索失败，未核实资料…”提示，无 `[序号]` 残留、无离题标题。仅证明回环固定搜索响应与本地模型样本下的界面，不代表真实公网检索/真实模型质量 |

## 9. 工具中心 MCP 表单滚动锚点（F21）

> 背景：PR #83 后续记录指出，侧抽屉点「添加 MCP」后旧实现只把表单字段 `scrollIntoView({ block: "start" })`，把带 `ChevronUp` 的「收起配置」按钮滚到可视区上方。用户收起配置必须反向滚动；窄窗/短视口更难操作。

```mermaid
flowchart TD
  A["设置 → 工具中心（侧抽屉可滚动）"] --> B["点击「添加 MCP」"]
  B --> C["切换按钮变为「收起配置」并展开表单字段"]
  C --> D["滚动锚点定位到包含切换按钮与字段的 MCP 表单容器"]
  D --> E["「收起配置」按钮保持在抽屉正文可视区内"]
  E --> F["点击「收起配置」后字段消失，按钮仍可再次打开"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | 不适用 | 这是滚动几何与真实抽屉布局，不抽纯函数绕开布局；不把源码字符串检查冒充行为通过 |
| L2 无头 E2E | E13 | 900×560 窗口中打开工具中心，点击添加 MCP，断言展开后「收起配置」按钮的包围盒仍在抽屉正文可视区内且可点击收起 |
| L3 视觉终验 | L3-F21 | 短视口下展开/收起 MCP 表单，按钮与标题/字段不粘连、不遮挡、无页面级跳动 |

## 10. 头像抽屉副标题与已配置模型一致（F22）

> 背景：PR #83 后续记录指出真实模型已配置时，头像抽屉仍固定写“仅本机演示空间”，把真实可配置的本地工作区误述为纯演示。副标题应只依据应用状态 `llmActiveId` 区分演示与已配置模型，不探测模型连通性、不改变权限。

```mermaid
flowchart LR
  A["打开头像抽屉"] --> B{"llmActiveId 有当前配置供应商？"}
  B -->|否| C["当前创作身份 · 仅本机演示空间"]
  B -->|是| D["当前创作身份 · 本机工作区，已配置模型"]
  D --> E["不因副标题变化授予联网、发布或真实模型成功保证"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | 不适用 | 文案依赖真实启动水合状态与配置读写，由无头应用入口覆盖 |
| L2 无头 E2E | E13（扩展） | 默认无模型配置打开头像抽屉显示“仅本机演示空间”；通过隔离 `llm:set-config` 配置本地假端点并重载后显示“已配置模型”，不含“演示空间” |
| L3 视觉终验 | L3-F22 | 长副标题在窄头像抽屉中换行正常，无裁切或与身份名称重叠 |

## 11. 模型配置水合状态（F23）

> 背景：PR #83 后续记录指出，模型配置尚未读取时创作输入区已默认显示「演示模式」；已配置真实模型的用户会在启动阶段看到错误标签，首次读取失败也会被误述为未配置演示。状态文案必须区分读取中、就绪与失败，但不得把本地读取成功写成模型连通性或作品验收通过。

```mermaid
stateDiagram-v2
  [*] --> loading: 渲染器初始状态
  loading --> ready: llm:get-config 成功且未配置
  loading --> ready: llm:get-config 成功且已配置
  loading --> error: 初始 llm:get-config 失败
  error --> ready: 手动刷新/重试成功
  ready --> ready: 刷新成功更新标签
  ready --> ready: 刷新失败保留旧标签并显示错误
  note right of loading
    创作/设置/API: 正在读取模型…
    头像: 正在读取模型配置
    不显示「演示模式」或「仅本机演示空间」
  end note
  note right of error
    创作/设置/API: 模型配置待重试
    头像: 模型配置待确认
  end note
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T11 | `modelStatusText` 与 `identityStatusText` 覆盖 loading/ready/error；启动读取未返回时显示加载文案；成功未配置显示演示、成功已配置显示模型；初始失败进入待重试，随后刷新成功恢复；已有就绪标签遇刷新失败保留旧标签 |
| L2 无头 E2E | E14 | 仅 `MEDIADESK_E2E=1` 时用主进程 gate 文件同步暂停 `llm:get-config`，测试移除文件才释放，不靠固定延时抢时序：挂起时输入区/设置/API 抽屉显示「正在读取模型…」且不含「演示模式」，头像显示读取中副标题；释放后未配置显示演示；保存 `ux-fixture`、重新置 gate 后重载先显示加载态，释放后显示 `ux-fixture` 且头像切已配置；360×640 窄窗核对加载态与就绪态抽屉可见、在正文可视区内、标题/关闭键/账号名/副标题互不相交且无横/纵向裁切；精确断言两条副标题及就绪模型名，分别保存独立截图 |
| L3 视觉终验 | L3-F23（局部已验） | 2026-12-23 已查看独立截图：360×640 加载态抽屉显示“当前创作身份 · 正在读取模型配置”，标题自然折两行、关闭按钮不重叠、副标题与首字完整；360×640 配置后就绪态副标题为“当前创作身份 · 本机工作区，已配置模型”，完整无裁切；1280×840 宽窗就绪态副标题单行、图标/输入不重叠。几何断言核对可见性、盒相交、正文可视区裁切与溢出，并在真实 Electron 对祖级 `opacity:0`、CSS Color 4 透明副标题、`pointer-events:none` 覆盖层、关闭按钮不可命中、抽屉 `clip-path:circle(0px)` 五类变异均拒绝恢复；透明容器+不透明子文字、不可见辅助层两负例通过。仅证明本地模型配置状态 UI；未覆盖任意小块局部遮挡、Shadow DOM、OS 级遮挡或像素级可见性，不代表真实模型调用或输出质量 |

## 12. 作品列表形态图标语义（F24）

> 背景：作品库每一行都显示同一个 `BookOpen`，无法从缩略图区域区分多图卡作品、X 串帖或两者兼有。平台版本与审核状态已有独立徽标和文案，本项只让形态图标依据本地摘要的真实数量显示，不伪装成真实封面图，也不改变排序、搜索或审核状态。

```mermaid
flowchart LR
  A["bilingualList 摘要 + journals"] --> B["describeBilingual"]
  B --> C["describeWorkFormat：读取 xhs.cards 与 x.posts"]
  C -->|cards > 1 且 posts > 1| D["Layers · 图卡+串帖"]
  C -->|cards > 1 且 posts <= 1| E["Images · 多图卡"]
  C -->|cards <= 1 且 posts > 1| F["MessagesSquare · 串帖"]
  C -->|其余| G["Image · 单帖"]
  D --> H["thumb role=img aria-label + title 精确数量"]
  E --> H
  F --> H
  G --> H
  H --> I["点开详情仍进入同一作品，收藏与徽标不变"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T12 | `describeWorkFormat` 对 `cards/posts` 组合返回四种 `kind`、简短可见标签与精确无障碍文案；非有限/负数/小数计数安全归一；`describeBilingual` 保留原标题、状态、排序与搜索字段并附带 `format` |
| L2 无头 E2E | E15 | 在隔离数据目录经正式 `bilingual-save` 保存当前可创建的两类真实作品（四图卡 + X 三条串帖、多图卡 + X 单帖），进入作品页逐行断言 `data-work-format`、对应 SVG 图标、可见短标签、`role=img` 精确 `aria-label`、待审核徽标与收藏初始态；切换混合作品收藏按下态后点开详情确认仍进入同一作品。单图卡/单帖分支由 L1 覆盖；当前保存契约要求小红书恰好四张图卡，不伪造损坏作品充 E2E |
| L3 视觉终验 | L3-F24 | 2026-12-23 已查看 1280×840 与 960×640 隔离窗口作品页截图：`多图卡` 的 Images 与 `图卡+串帖` 的 Layers 居中不溢出，短标签在缩略图内完整显示；窄窗仅副信息自然换行，不与状态徽标/操作按钮重叠。不把本地图标语义当作真实封面生成验收 |

## 14. 故事未知结果显式确认重试（F25）

> 背景：故事后端已对未知计费风险要求 `confirmRetry`，但创作页只显示错误文字，用户再次发送仍被检查点拦住，界面没有可完成确认的入口。未知或失败后应保留本次目标，展示未勾选的用量核对确认与禁用重试按钮；只有用户明确勾选并点击后才带 `confirmRetry:true` 重发同一目标，不重复添加用户消息，不自动重试，也不把确认写成平台已核对。

> 引用归属（F25 收口）：待确认记录必须保存首次失败时参与请求的每条引用 `{id, 原文本}`。确认重试仍只发送原目标与原资料；成功后只消费 `id` 与原文本均匹配的引用，保留用户在等待确认期间新添加或同 ID 已更新文本的引用，若原引用已被移除也不误删后来加入的资料。普通首次生成成功仍消费本次提交的当前引用。

> 撤权失效（F25 安全收口）：撤销文件夹授权与用户手动移除引用不同。撤权后必须从待确认快照中剔除该 `lib:<folderId>/...` 资料及依赖该文件夹的派生 Wiki 引用（`folderIds` 记录依赖；无法判定来源的旧 `wiki:` 引用保守失效）、重算附件文本并取消已勾选确认；仅剩撤权资料时清除待确认分组，并把仍匹配旧错误的错误/助手消息更新为“授权已变更、原待确认已失效，请重新选择资料后再提交”而不留下无入口的重试提示。撤权发生时若有故事请求在途，其返回结果必须按提交快照与撤权文件夹的精确依赖记账：若结果成功但任一提交引用依赖已撤权文件夹（或为无法判定依赖的旧 Wiki，任意撤权），必须丢弃结果、不调用存作品、不显示成功，提示“本次在途结果未保存，请重新选择资料后再提交”；若确认码返回且提交引用受影响，不得建立含撤权资料的待确认快照。撤销与提交引用无关的其他文件夹 MUST NOT 取消仍合法的待确认或丢弃其成功结果，旧无依赖 Wiki 仍按任意撤权保守失效。只保留与撤权文件夹无依赖的其他仍授权引用，不把撤权资料继续发给模型。

> 保存点最终授权复核（F25-R8）：渲染器发出 `bilingual-save` 时如果有提交引用依赖，必须附带 `attachmentScope {folderIds, unscoped?}`；主进程 MUST 在同一资料库文件锁内完成授权复核与作品落盘：任一依赖文件夹已撤销授权、或提交含无法核对来源的旧版 unscoped 引用（后端拒绝保存并要求重新选择资料）时不得写入作品；保存与撤权由同一把锁线性化，保存先获锁可完成，撤权先获锁则保存失败。无附件范围的手动保存保持原行为；既有资料库读写、旧作品不变。

> 出处构造验证（F25-R2 收口）：资料库引用必须由纯构造器生成并经单测验证——文件引用带所属 `folderIds`、截断文本和来源；Wiki 专题引用带全部依据文件夹去重集合、可用依据计数及“概览/要点/我的观点”文本。伪 UI 操作不能替代真实 `useLibrary` 引用的出处字段断言。

```mermaid
flowchart LR
  A["提交创作目标"] --> B{"成功？"}
  B -->|是| C["保存作品 · 清除待确认状态"]
  B -->|否| D["显示错误 · 保留目标与错误"]
  D --> E["显示未勾选用量核对 · 重试按钮禁用"]
  E --> F{"用户勾选已核对模型用量？"}
  F -->|否| E
  F -->|是| G["确认重试可点击"]
  G --> H["点击确认重试"]
  H --> I["同一目标提交 confirmRetry:true · 不新增用户气泡"]
  I --> B
  J["新对话/切换身份"] --> K["清除待确认目标与勾选"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T14 | 未知/完成写失败/崩溃窗口返回确认码，故事失败保留目标、错误、原引用 `{id,原文本,folderIds?}` 快照、拼接文本并显示待确认；期间更换/新增/手动移除当前附件或同 ID 更新文本，确认重试仍发送原目标与原资料；未勾选或未点击时不调用；勾选后只调用一次且 payload 带 `confirmRetry:true`、不重复追加用户消息；成功后只消费 id+原文本均匹配的引用，保留等待期间新加的资料 B、C 或同 ID 新文本，清除待确认与勾选；撤权按文件夹记账：剔除该文件夹直接引用与依赖它的派生 Wiki、无依赖旧 Wiki 保守失效，重算文本并取消确认勾选，保留无关专题；全部撤权时清除分组并更新仍匹配旧错误的错误/助手消息为重新选择资料提示（错误已被其他操作替换则不覆盖）；在途结果返回时若提交引用依赖的文件夹已撤权则丢弃成功结果不保存、确认码不建快照并明示重选；撤销无关文件夹不清合法待确认或成功结果；新对话与身份切换清除待确认状态；已知失败与普通首次生成不进入待确认/不带 `confirmRetry`；真实引用构造器生成文件/Wiki 的 folderIds、文本截断与来源断言通过；成功保存 payload 携带附件依赖范围，主进程保存点同一资料库锁内拒绝已撤权文件夹或旧版 unscoped 来源，撤权先入锁则保存失败、保存先入锁是先完成再撤权的线性顺序 |
| L2 无头 E2E | E16（扩展 `smoke-recovery`） | SIGKILL 重启后普通重发被检查点阻断且模型请求数不变；真实 Electron 显示“确认重试生成”分组、未勾选时按钮禁用、勾选后可点击并触发同一目标带确认重试，成功后保存新作品、确认控件消失且模型请求数增加；无页面/控制台错误 |
| L2 无头 E2E | E17（扩展 `smoke-library`） | 真实 Electron 从由授权文件夹依据派生的 Wiki 专题点击“引用依据”，对话区出现 `.md-ref-chip`；随后在资料库点击“撤销授权”成功，该挂载引用自动消失（不手工移除），且离题专题原文/备注与手写观点保留；无页面/控制台错误 |
| L2 无头 E2E | E18（扩展 `smoke-recovery`） | 在真实 Electron 挂载临时素材并引用文件到对话，模型网络失败后显示待确认分组且复选框未勾选/按钮禁用；随后真实点击撤销该文件夹授权，挂载 chip 自动消失、待确认分组清除、错误/助手文案变为授权已变更并要求重新选择资料；无新增模型请求与页面/控制台错误 |
| L3 视觉终验 | L3-F25（局部已验） | 2026-12-23 已查看隔离 1280×840 三张截图：未知阻断后未勾选且「确认重试」灰显、勾选后按钮可用、确认成功后显示新作品且原作品仍在；缩短为「我已核对模型用量，允许重试原目标与所附资料」后单行清晰、无溢出/重叠。仅证明本机回环样本确认交互，不代表真实模型质量或平台账号回执 |

## 13. 故事生成 Harness 会话与恢复（H3）

> 背景：后台委托已接入 Harness 会话，但故事生成仍只有旧 `StoryCheckpointStore` 的操作级记录，没有可按生成任务重放的生命周期日志。故事生成应复用同一任务指纹、持久的运行标识与 Harness 会话记录步骤开始、成功、已知失败和未知结果，同时保留既有计费幂等检查点、取消语义与无模型调用前的隐私限制。

```mermaid
flowchart TD
  A["提交 story-bilingual"] --> B["既有权限/配置/资料检查"]
  B --> C["beginOperation 读取或生成 checkpoint.runId"]
  C --> D["按 account + key + runId 打开 Harness 会话"]
  D --> E{"会话有阻塞步骤？"}
  E -->|unknown 且未 confirmRetry| F["停止，不调用检索或模型"]
  E -->|已知失败或明确 confirmRetry| G["step.requeued，恢复同一会话"]
  E -->|无阻塞| H["step.started · bilingual"]
  G --> H
  H --> I["检索/小红书生成/英文 X 生成"]
  I -->|全部完成| J["step.completed 持久化 · 清理旧检查点 · session completed"]
  I -->|用户停止/已知格式或上游失败| K["检查点 cancelled/done · step.failed unknown=false"]
  K --> L["下次正常提交自动 requeued 同一会话"]
  I -->|模型在途异常/结果未知| M["检查点 unknown · step.unknown unknown=true"]
  M --> N["自动重试被阻断；confirmRetry 才 requeued"]
  D -->|上次遗留 running| O["规范化为 step.unknown，阻塞且不自动重放"]
  O --> N
  D -->|日志损坏| P["停止于外部调用前，保留损坏字节"]
```

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T13 | `StoryCheckpointStore` 的 `runId` 跨多次操作/重试稳定、成功后清理使下一次生成获得新 `runId`；故事生成经真实 `storyTools` 与 SQLite/Memory 持久化日志写入 `step.started`/`step.completed` 顺序与脱敏结果摘要；已知取消/失败为新提交自动重排；在途异常与遗留 running 记 `step.unknown` 并阻塞自动重试，显式 `confirmRetry` 同会话恢复；损坏 Harness 日志在模型调用前失败且不改写原字节 |
| L2 无头 E2E | 无新增界面 | H3 不改变用户可见版式或 IPC；既有隔离 Electron 故事生成 smoke 在全量 verify 中回归，Harness 状态通过真实存储驱动集成测试核对，不新增纯 UI 假入口 |
| L3 视觉终验 | 不适用 | 本轮不新增可见控件或布局；不把日志状态当作真实模型质量或产品验收 |

## 14. 后台委托在 Harness 完成写失败/崩溃后复用已完成检查点（H2-R1）

> 背景：后台研究检查点已落为 `done`，但 Harness 的 `step.completed` 尚未写入时进程中断，重启会把遗留 running 规范为 unknown/blocked。旧 `done` 已保存昂贵结果，安全恢复应复用该结果而不再调用 runner；但不能把旧 unknown/pending 的自动重试放开。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T14 | 后台委托 `research` 检查点 `done`、Harness 会话仅 `step.started` 时模拟重启：`resumeOnLaunch` 不以模型重跑研究，先安全重排被中断会话并复用完成事件，随后仅调用 `draft` 并带入旧检查点 context，最终委托/会话均 completed；旧 `unknown/pending` 继续阻断自动重放，显式 resume 与暂停/撤权/损坏日志行为保持 |

## 15. 后台委托 draft 恢复回填候选投影（H2-R2）

> 背景：draft 的 Harness `step.completed` 已持久化但委托记录尚未 `applyResult` 时中断，重启会跳过已完成步骤并不再跑 runner，导致委托虽 completed 却丢失候选标题/摘要，提醒退化为主题名；draft 检查点为 `done` 被 `markReused` 时同样只写复用标记。恢复必须幂等回填已保存的候选投影，不改变已完成日志的复用语义。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T15 | Harness research+draft 均 completed 但委托记录无候选字段，重启零 runner 调用后委托 completed 且候选标题/摘要回填；另一路 research/draft 检查点 done + Harness draft 中断 blocked，重启 markReused 后零 runner 调用且从检查点回填标题/摘要；既有恢复/后台 19 项保持通过 |

## 16. 后台候选提醒持久待投递与失败补发（H2-R3）

> 背景：候选完成时会先写 `alertedAt` 再在锁外发送系统通知；通知抛错或发送前崩溃时，记录已标已提醒，重启也不会补发。完成状态与提醒投递须拆开：先持久 `alertPending`，发送成功后才记 `alertedAt`；失败保留待投递，下次启动补发一次，稳定提醒 ID 供适配器去重，不重跑生成。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T16 | `candidateAlerts:true` 完成时首次 `notify` 抛错：委托 completed、候选字段保留、`alertPending=true` 且 `alertedAt` 未写；新服务 `resumeOnLaunch` 零 runner 重跑并仅投递一次 `id=background-delegate:<delegateId>`、正文含候选标题，随后清理 pending/写 alertedAt；再次启动不重复；投递等待期间 `setCandidateAlerts(false)` 提交后最终锁内复验阻止通知；notify 成功但确认保存失败回滚内存/磁盘 pending，重试同 id 由适配器去重（notifyCalls2/delivered1） |

## 17. 通知稳定 ID 仅在实际展示成功后占用（H2-R4）

> 背景：生产通知适配器先记 `shownAlerts.add(id)` 再 `Notification.show()`，若构造/展示同步抛错，稳定 ID 已被占用；服务保留 pending 重试时会被误判已展示并静默成功，候选提醒仍丢失。撤权则先保存 revoked 再二次锁清 pending，返回的对象可能仍带 pending。适配器与撤权各自收口为单次原子状态/副作用。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T17 | 可注入适配器首次 show 同步抛错后同 ID 重试确实展示，后续重复被抑制；不支持通知抛错且不占 ID，禁用测试模式不探测/不展示；revoke completed+pending 返回和持久记录均无 alertPending，重启不补发；既有 outbox 22 项保持通过 |

## 18. 委托完成写盘失败回滚与停止错误（H2-R5）

> 背景：`#complete` 先在内存把 active 改成 completed 并设 pending，再保存；若保存抛错，catch 中 `host.stop` 看到内存 completed 不再改状态却仍更新时间/保存，于是磁盘被静默提交为“已完成待提醒”，本次不投递也不报错。失败必须回滚完成字段，停止路径才能真实保存 stopped+错误，重启经 Harness/检查点安全复用并补发一次，不重跑 runner。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T18 | 包装存储令首次完成状态写盘抛错：首次服务结果 stopped、lastError 含错误、候选保留、无 alertPending、通知0；第二服务启动零 runner重跑、复用完成投影并 completed、同稳定 ID 通知一次；正常完成、ack失败、默认通知回归保持 |

## 19. Harness 真实执行引擎接入 · 第一切片（H4-R1）

> 背景：H2/H3 仅旁路写 Harness 事件，生产 `apps/` 从未实例化 `HarnessRuntime`。H4 将把真实业务调度逐步交给运行时，先迁移后台委托的 queued 步骤：生产服务经 `DelegateHarnessJournal.createRuntime` 注入 host runner，`runtime.run` 持久步骤开始并按单飞调度 `research → draft`；runner 适配器负责现有计费检查点、账户/暂停/撤权/退出分类；完成投影回到委托记录，失败/未知阻塞保持。旧完成检查点迁移和打开阶段规范化暂保留显式对账，下一片再迁。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T19 | 真实 `BackgroundDelegateService` 接收真实 `HarnessRuntime`：`HarnessRuntime.prototype.run` 实际调用一次、id 等于派生会话 id、真实 host runner 依次执行 research/draft 且 draft 收到研究 context；结果与提醒语义保留，既有 24 项后台回归、核心 8+1 项运行时回归通过（含仅自定义 runner 无 workerEntry） |

## 20. Harness 真实执行引擎接入 · 第二切片（H4-R2）

> 背景：H4-R1 只把 queued 派发交给 runtime，打开时会话仍由业务手工创建/规范化/重排，旧 done 迁移手工写 started/completed。H4-R2 删除生产手工日志写入，会话存在与遗留 running 规范化走 `runtime.recover/createSession`，显式确认与已证 done 迁移走 `runtime.requeueStep`，再由 `runtime.run` 正常派发适配器复用，不重新调用 runner。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T20 | 生产后台服务初始化经 `runtime.recover`（缺失时 `createSession`）；未知 draft 重启仍由 recover/blocked 阻断且不调用 requeueStep；显式 `resume` 后实际调用 `requeueStep('draft',confirm:true)` 再 `run` 成功；已 done 且 Harness blocked 的旧检查点经 runtime requeue 复用不调用 runner、投影正确；全部既有后台/核心回归保持 |

## 21. Harness 真实执行引擎接入 · 第三切片（H4-R3）

> 背景：故事工具仍由业务函数手工创建/完成/失败 Harness 步骤。H4-R3 把 `storyTools → runBilingualStory` 改为 `story-runtime → driveStoryHarness`：真实检索/模型/校验留在 `executeBilingualStory`，会话轮转、恢复、显式确认重排、步骤启动/完成/失败/未知全部由 `HarnessRuntime` 持久化；计费检查点仍由业务在真实调用边界管理。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T21 | 真实 `storyTools` 调用经 spy 观测 `HarnessRuntime.recover/createSession/run`，同派生会话 ID，步骤 completed summary `{pages:4,posts:1}` 且 checkpoint 清理；已知/未知失败、重开、确认重试、用户停止、丢弃草稿、撤权、完成持久化失败、历史轮转与既有故事回归全绿 |

## 22. Harness 真实执行引擎接入 · 第四切片（H4-R4）

> 背景：真实 Node 权限 worker 只有单次 stdin/stdout 动作协议，真实检索/模型/凭证还在主进程 adapter。H4-R4 增加可选的受控宿主能力桥 IPC：worker 只能请求显式注册的能力，宿主执行真实能力并回传结果；未注册、超预算、类型化 unknown、取消传播与真实 runtime 集成先由隔离 fixture 实测。生产能力 worker 接线留下一片。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node | T22 | 真实权限子进程经 IPC 调宿主 allowlist：宿主读取父进程密钥并返回结果，worker 环境不含密钥；未注册能力拒绝且处理器0调用；宿主 unknown 错误保留；abort 传播到在处理器的 signal；capability 输入超预算拒收；真实 `HarnessRuntime` default runner 连续两次宿主能力调用并持久化 completed 结果 |

## 23. Harness 真实执行引擎接入 · 第五切片（H4-R5）

> 背景：H4-R4 只完成核心能力桥 fixture。H4-R5 让 Electron 生产 shell 的后台委托注入打包 worker 入口；每步先由真实权限 worker 验证动作并经桥请求宿主执行，宿主重读当前委托、账户与 prior，再调用既有真实研究/模型 runner。worker 只收到步骤名和宿主结果，不持凭证；尚无入口的测试保留直调对照。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node / 生产构建 | T23 | production worker source 经真实权限子进程完成 research→draft，宿主 runner 收到 prior；无效入口零 runner 并 stopped；暂停真实 worker 使宿主模型 signal abort、draft checkpoint cancelled、Harness failed known。构建产出主进程同目录 `harness-production-worker.mjs`，manifest含资源和extraResources；真实 Electron/打包路径待门禁实测 |

## 24. Harness 真实执行引擎接入 · 第六切片（H4-R6）

> `schedule:local` 后台列表响应增加从真实 Harness 会话读取的 `harness` 观测；任务页显示总状态、每步状态与未确认付费，运行中每秒刷新，损坏日志显示不可读而不拖垮任务列表。

| 层级 | 编号 | 验证目标 |
| --- | --- | --- |
| L1 纯 Node / renderer | T24 | 运行中的真实委托显示 Harness running、research running attempts1、draft queued；完成后两步 completed，文案准确；损坏会话显示 HARNESS_CORRUPT_LOG 且原字节保留。 |

## 25. Harness 真实执行引擎接入 · 第七切片（H4-R7）

> 后台委托撤权终止在途真实 worker 与宿主调用并结算检查点后，对未完成会话调用 `runtime.cancel` 落终态 `cancelled`；已完成结果不被改写，继续恢复仍保持 revoked。

## 26. Harness 真实执行引擎接入 · 第八切片（H4-R8）

> 故事生成执行期间，`studio:works` 的 `story-status` 从活动 runId 对应真实 HarnessSession 读取状态/步骤；渲染器在 busy 期间轮询并更新可见状态文案，退出 busy/stale 后停止更新。
