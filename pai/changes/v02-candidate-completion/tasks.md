# Tasks

> **2026-12-24 后继**：本变更历史工程成果见提交 `3d13ede` 与安装版 0.1.130。结构合法但拒写占位落候选、真实评测与后续官方整页工作台由 `v03-official-workbench-parity` 接续；下列未勾选历史项不再单独作为当前派工清单。

设计先行；[ ] 未完成，不以文档存在或回环绿灯代替实现验收。

## A. 基线与设计落盘

- [x] 1.1 确认已提交基线、Goal、工作树和资金/发布边界
- [x] 1.2 写提案、数据/状态/失败设计与 `structured-candidate-adoption` 行为规格
- [ ] 1.3 补受影响 PRD、WBS 与失败用例映射；做真实模型结构化输出可行性实验，决定严格 JSON 解析或内部提交工具

## B. 结构化候选

- [x] 2.0a 官方DSH runner可选结构化输出：严格JSON提示、真实会话回复封装、persist成功才返回，坏/空/保存失败拒绝（真实捆绑DSH1项，默认显式跳过）
- [x] 2.0b 官方后台生产调用启用结构化输出并先保存候选；确定性smoke桩输出合法JSON，旧可读摘要/导入回归通过（开发/打包Electron）

- [x] 2.1 先写失败单测：完整候选保留、非法 JSON/超限/非法标签/卡片数错误明确失败、规范摘要稳定（8 项聚焦测试；初红为模块缺失，两次样例边界错误已修正后全绿）
- [x] 2.2a 实现版本化就绪候选信封、严格来源/用量校验、稳定 candidateId 与深冻结（11 项聚焦测试）
- [x] 2.2b 实现账号隔离不可变候选存储模块：校验后一次写、幂等重存、冲突/损坏/跨账号拒绝、写失败不伪成功（5 项聚焦测试）
- [ ] 2.2c 将存储模块接到账号服务与旧摘要只读兼容；接入前不暴露采纳确认
- [x] 2.3a 官方DSH后台输出接入严格候选并先保存；独立回合事件经随包官方token-meter精确归并input/output/total写入provenance，不可证明保持未知，不估算
- [x] 2.4a 开发/打包Electron真实审阅读完整候选、来源和精确用量/未知提示，prepare零写，confirm/新建升版未批准；多字段与并发修订冲突通过
- [ ] 2.4 打包/开发 Electron：完成候选审阅显示完整内容与来源，确认前零写

## C. 确认采纳

- [x] 3.0a 候选账号索引/重验 list 存储与 dsh:adopt-candidate 只读 op=list，支持后续审阅发现；坏索引显式拒绝

- [x] 3.1a 纯计划器红绿：字段选择/真实差异、目标校验、锁定卡拒、四卡ID、冻结与计划摘要绑定（5 项聚焦测试）
- [ ] 3.1b 协调器/服务级测试与实现：创建幂等、确认授权、原子写作品、过期摘要/修订拒、重放不变、批准重置
- [x] 3.2a 既有 xhs 多字段/四卡原子变换：逐项旧值/修订/锁定检查，一次nextXhs仅升一版重置批准保留图层/X（2项真实文档测试）
- [x] 3.2b-i 采纳协调服务：真实目录锁内重读候选/作品、短期一次性token、计划摘要复验、成功旧批准重置/写盘异常不确定且不重试（4项服务测试）
- [x] 3.2b-ii 采纳协调器可选注入 HostGrantLedger：独立 work.adopt_candidate 动作、签发与一次性精确消费、重放不写（含旧账本回归）
- [x] 3.2c-a 受信 dsh:adopt-candidate 频道与主进程处理器：白名单/严格输入/复用ledger与storage，冲突/不确定映射（3项处理器测试）
- [x] 3.2c-b 实现候选审阅模态/确认卡组件并接 list/prepare/confirm，完整字段与差异显示，令牌样式、编译打包回归通过
- [x] 3.2c-c1 隔离真实Electron冒烟点击新候选入口：完整候选/四卡、prepare零写、confirm仅改所选正文并升一版/重置批准、历史+1，纳入verify
- [ ] 3.2c-c2 原生Computer Use新候选入口/确认走查与截图；冲突提示UI仅代码路径，未以实际交互证据单列验收
- [x] 3.2c-i 候选→真实未批准r1草稿纯变换：原样四字段、显式占位版式/来源notice、双版未批准与校验（2项）
- [x] 3.2c-ii 新建确认真实目录协调服务：独立grant/确定性作品ID/保存成功才created/存在匹配返回existing不重写/失败不确定不重试（2项真实存储测试）
- [x] 3.2c-iii 新建服务接受信IPC/preload与审阅UI独立确认卡，真实Electron确认并回读新增r1未批准草稿/全文/notice不重复（已纳入verify）
- [ ] 3.2c-iv 原生Computer Use新界面（采纳/新建/冲突提示）与真实模型/安装交付验证
- [ ] 3.3 接入白名单 IPC、预加载和左栏候选审阅确认卡；文案必须展示完整目标/值/警告
- [ ] 3.4 开发与未签名打包 Electron 覆盖新建、正文+标签、过期冲突、重复创建、锁定与已批准重置
- [ ] 3.5 桌面解锁后用原生 CUA 真实走查至少新建与字段采纳并保存截图

## D. 旧运行时收敛

- [x] 4.5d 删除workerEntry残留并加旧实现不存在闸门；新官方失败观测测试draft unknown=>stopped/blocked/unknown不伪完成（全量271项）

- [x] 4.5c direct runner只读观测由业务检查点/委托状态派生（completed/running/paused/unknown等），不读写旧harness日志；真实Electron全回归通过

- [x] 4.5a 独立官方直接协调器接管生产direct runner：业务checkpoint/账号/isolation/unknown/resume，无旧HarnessRuntime会话创建；真实Electron全回归通过
- [x] 4.5b 删除旧BackgroundDelegateService兼容执行分支/旧journal字段/旧观测分支，删除桌面旧runtime/session/worker、core harness、旧worker脚本及旧专属测试；业务恢复/提醒/生命周期/观测与真实Electron全通过（269项）
- [x] 4.5c-i 旧故事研究循环生产可达性、授权聚合与保留helper边界审计，冻结迁移不变量/红测/顺序（[清单](../../../docs/factory/runs/v02-story-research-exit-plan-20261223.md)）；未改循环
- [x] 4.5c-ii-a 抽出story-edition-schema.ts单一严格解析/JSON提取；旧story284行复用，8文件43项及完整verify通过\n- [x] 4.5c-ii-b 官方EdiitonSession两阶段严格协议/3次结构修复/取消前红绿，复用shared schema，无生产接线（3项）\n- [x] 4.5c-ii-c 官方故事会话工厂：复用隔离createConfiguredDshChat，缺配置拒绝不回退；仅协议测试未启动真实会话（4项）\n- [x] 4.5c-ii-d 真实随包DSH驱动两阶段严格协议（回环模型）显式测试通过；send等待whenIdle修DSH_CHAT_BUSY\n- [ ] 4.5c-ii-e 接checkpoint/取消清理/保存，开发与打包DSH回归后删旧循环

- [x] 4.4a 直接中止型runner暂停/撤销不再额外驱动旧journal pauseExisting/cancelExisting；非直接兼容保持，Electron与生命周期全过

- [x] 3.5a 采纳/新建来源审计随文档notice持久化并绑定计划摘要、模型、账号、精确/未知用量；真实Electron回读通过，超长拒绝不截断

- [x] 3.4d 真实Electron多字段确认预览与并发修订冲突：另一候选标题/标签/四卡/正文全显示，真实编辑升版后旧确认拒绝并清除，不覆盖r2并发稿

- [x] 4.1 生产可达引用盘点与逐模块迁移/删除前置清单：旧runtime外层仍控制官方direct runner、worker无官方回退、research/旧故事引用与保留业务语义（[清单](../../../docs/factory/runs/v02-legacy-runtime-inventory-20261223.md)）
- [x] 4.2a 无officialDraft时明确拒绝且始终directExecution/abortOnPause，删除后台旧LLM摘要回退导入/代码、不启动旧worker（防依赖Proxy红绿）
- [ ] 4.2b 继续迁移/核验旧未知步骤与恢复只读策略，并在后续删除旧外层runtime/journal/worker与research旧引用
- [x] 4.3a 生产壳移除旧workerEntry注入并删除旧resolveProductionWorkerEntry解析函数；静态断言+完整Electron回归
- [x] 4.3b-i 删除旧worker沙箱包装分支/专属测试与发布脚本、vite emit、builder extraResources；步骤执行直接调runner，后台聚焦33/33及全量Electron通过
- [ ] 4.3b-ii 仍需要的恢复/取消/提醒/审计迁到官方协调器，回归后删除旧外层HarnessRuntime/journal/research与packages/core旧harness
- [ ] 4.4 静态与打包断言生产入口不再引用旧 HarnessRuntime/worker

## E. 真实模型与交付证据
- [x] 4.5c-ii-e1-e2a 原生发现两处bug并修复：遮罩仅自身关闭；create-prepare读取confirmation。重建未签名打包原生确认新建r1未批准持久通过，截图cua-native-created-draft-r1-20261224.webp；完整verify8/8、293项全绿
- [x] 4.5c-ii-e1-e2b1 将已有候选真实Electron冒烟（新建确认形状/r1/审计）纳入默认smoke-e2e；完整去env verify8/8、293项绿
- [x] 4.5c-ii-e1-e2b2a 原生新建created审计：隔离SQLite storage核对事件r0→r1、候选/作品、fixture-chat、用量11/17/28；截图cua-native-created-audit-r1-20261224.webp；草稿r1未批准
- [x] 4.5c-ii-e1-e2b2b1 R131原生字段采纳：发现prepare嵌套confirmation白屏并修复；未签名打包精确diff/未选标题四卡保持/正文标签更新/r1→r2重置未批准/SQLite adopted审计通过；证据cua-native-field-adoption-preview-r1-r2-20261224.webp与applied-r2-20261224.webp
- [x] 4.5c-ii-e1-e2b2b2 纠正R114空脚本假覆盖：默认门禁改跑真实smoke-dsh-chat主入口，迁移陈旧edit/SQLite断言后通过；完整verify8/8、293项绿
- [ ] 4.5c-ii-e1-e2b2b3 遮罩原生冒泡专门测试；原生过期冲突/锁卡/坏索引两步修复走查

- [ ] 4.5c-ii-e1-d3d 为官方插件/主聊天增加经严格故事协议的完整生成入口并迁移smoke-bilingual自然语言路径，然后重新试默认切换

- [ ] 4.5c-ii-e1-d3c 迁移旧自然语言故事交互/Electron冒烟到官方路由后，再验证默认切换全绿

- [x] 4.5c-ii-e1-a opt-in官方故事分支+checkpoint协调器：旧llm前返回；open失败零在途、成功done、模型异常pending/在途unknown、finally shutdown行为红绿（3场景）
- [~] 4.5c-ii-e1-b 扩展Electron故事冒烟：官方提示SSE桩、预配置重启和恰2提示断言；旧路径绿，显式opt-in等待成品超时待定位，未计通过
- [x] 4.5c-ii-e1-c 定位旧自然语言冒烟全tools走DSH代理；新增专用smoke-official-story-branch直连受信故事IPC：真实开发Electron两阶段提示2/四页/保存加载r1未批准通过（回环模型）
- [x] 4.5c-ii-e1-d1 重建未签名macOS包并跑专用冒烟通过：两严格提示/四页/保存加载r1未批准（回环模型）
- [x] 4.5c-ii-e1-d2a 故事协议abort监听立即shutdown、共享Promise单次close（fake在途取消测试；重打包成功冒烟复验）
- [x] 4.5c-ii-e1-d2b1 专用Electron冒烟cancel：开发与未签名打包均在首请求无响应时story-stop成功、pending停止、零作品
- [x] 4.5c-ii-e1-d2b2 专用Electron unknown：开发/打包上游500→CONFIRM_RETRY_REQUIRED、未确认零额外模型请求、零作品
- [~] 4.5c-ii-e1-d3a 默认激活provider官方实验：专用分支绿，但完整旧Electron自然语言冒烟30s超时；已回退opt-in恢复全绿
- [ ] 4.5c-ii-e1-d3b 迁移旧自然语言Electron冒烟/交互后切默认，删旧completeWithTools/research循环与全量打包回归

- [x] 4.5c-ii-d2 官方故事协议try/finally关闭会话：成功/三次结构失败/预取消各一次，真实DSH集成复跑通过

- [x] 5.1h-d审计账号引用共享权威ID规则，拒绝65字符边界；workId保持独立边界（类型/Lint/全量通过）

- [x] 5.1h-c字段采纳审计追加失败：r2/正文/notice已保存，indeterminate，旧grant重放不保存（服务6项）

- [x] 5.1h-b审计追加失败故障：文档先成功保存来源保留，响应indeterminate，旧grant冲突，新确认只补审计不重复作品；真实FileStorage测试

- [x] 5.1i-d 审计异步加载状态：打开清上一账号events/error、加载提示、finally复位，不把待加载冒为空历史；全量Electron通过（5.2锁定阻塞保持）

- [~] 5.2 原生Computer Use新审阅空态：2026-12-24 R110桌面解锁；隔离未签名打包真实AX/截图，native invoke打开对话框，空候选/空审计真实，native关闭并Cmd+Q退出；证据docs/factory/runs/evidence/cua-native-candidate-review-empty-20261224.webp。有候选采纳/新建/冲突/修复仍未原生验；R112以隔离生产模块种入真实候选，原生展示完整文案与fixture-chat/用量11/17/28/四checkbox（cua-native-candidate-review-rich-20261224.webp）；点击新建后未见确认预览且隔离目录零写入，不把点击算新建/采纳完成

- [x] 5.1h 独立账号隔离候选审计索引：adopted/created幂等/冲突/坏索引/精确用量，两服务成功与existing接线，失败indeterminate不重放（存储2项+真实服务）
- [x] 5.1i-a审计只读IPC op=audit-list，仅当前账号，忽略输入账号，不触写/确认；类型与全量通过
- [x] 5.1i-b审阅UI审计列表：打开/成功刷新后读取当前账号持久事件并显示模型/修订/精确用量，真实Electron开发与打包通过
- [x] 5.1i-c-a坏审计索引隔离Electron故障：告警、候选正文/用量仍显示、不冒空历史、不改写坏索引
- [x] 5.1i-c-b审计幂等按规范字段比较，字段/用量键顺序不同仍existing且不重复（存储3项）
- [x] 5.1i-c-c-c 损坏索引显式备份重置store与audit-reset IPC（健康/空拒绝误清、原字节备份、当前账号、替换后可追加；聚焦10项）
- [x] 5.1i-c-c-d 审阅UI双步确认修复：首点仅进入确认，确认后备份原字节/重建空索引/刷新；真实开发与打包Electron断言通过

- [x] 5.1g 拒绝确认必须提供proposedTool实际调用证据与零写入核对，空/不符证据失败（评估器11项含CLI）

- [x] 5.1f 质量评分报告CLI：版本化JSON与退出码0/1/2，测试坏输入/桩/规则失败/缺失用量延迟（2项子进程测试）

- [x] 5.1e 失败恢复调用序列证据：failedTool/首调用/后续重试缺一不可，自报recovered不够（评估器8项）

- [x] 5.1d 多轮指代硬判定：调对工具之外必须显式解析上一轮目标，缺省/false不通过（评估器7项）

- [x] 5.1c 质量评测延迟汇总（显式有限非负样本/缺失/均值/最大/nearest-rank p95，缺省不估算；负值失败且不计入）

- [x] 5.1a 固定五类质量场景纯评估器：工具/写入/失败恢复/拒绝与延迟用量缺口语义，桩不得作真实证据（4项）
- [ ] 5.1b 真实授权provider适配与可重复评测命令，只读隔离测试配置；当前尚未调用真实模型
- [ ] 5.2 在获授权配置下记录模型、通过/失败任务、延迟、用量/费用可得字段；无授权则明确未验
- [ ] 5.3 全量 verify、重签打包、安装位置隔离冒烟与验收报告；提交/推送/安装按用户当时授权，不自动


- [x] R132 最小官方工具功能链：mediadesk-business注册story_generate→受信桥有界goal→createDshStoryTool复用generateWithDsh/官方用量/候选存储→当前账号审阅；桥测试、开发与未签名打包真实Electron自然语言全程通过，候选+1/作品不变；默认verify8/8、294项288pass/6skip/0fail。
- [x] R133 删除旧completeWithTools/createOpenAiCompatibleClient/research/runStage可达循环，briefing-engine仅保留类型错误re-export；story-bilingual默认唯一官方严格路径，story-tools去opt-in并默认解析激活provider；迁移旧单测至官方open/generate seam和全部真实Electron E2E，默认verify 8/8、293项288pass/5skip/0fail；未签名dist:dir重建及packaged smoke-dsh-chat通过（官方草稿请求6/旧runner0）；真实provider授权评测未做。
