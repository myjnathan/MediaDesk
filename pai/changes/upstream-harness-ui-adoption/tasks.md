# Tasks
- [x] 0.1 固定上游 MIT 提交并下载客户端、窗口、上下文、会话、压缩与核心循环源码到项目外参考目录。
- [x] 0.2 核对 LobsterAI 3.0 公开实现与用户确认：保留自有产品层，捆绑完整 DSH 内核，不以 DSH 为主体重做 MediaDesk。
- [x] 0.3 把已确认路线、边界、删除清单与验收写入 MediaDesk 上下文和本规格并完整备份旧工作树。
- [ ] 1.1 在新边界内建立固定版本 `vendor/dsh-runtime` 构建/升级/补丁脚本，官方宿主隔离启动与确定性循环验证。
- [ ] 1.2 实现 MediaDesk Cordis bundle 与宿主控制的业务工具，迁移账号、授权和付费闸门，验证真实工具往返。
- [ ] 2.1 保留 MediaDesk Electron/React 产品壳，将左栏切到官方捆绑运行结果，普通自由聊天与上下文跟进真实 Electron 验收。
- [ ] 2.2 删除所有旧自研 Harness、原生工具循环、旧包装、局部抄来的重复 UI 和专属测试；跑全量及打包烟雾。
- [ ] 3.1 更新上下文、许可证、运行/升级说明与限制；不提交、不推送。

当前仅记录确认边界、备份和开始删除；整栈迁移未完成，不得把设计或删除部分旧文件当作可发布产品。

2026-12-23 R10 按新 PAI 门禁复跑：`pai-state-check` STATE_OK 仅结构通过；G1–G3 未齐，暂停任何进一步的 MediaDesk 产品代码写改/删除。下一步先产出待负责人批准的验收矩阵、固定运行时/插件契约 WBS 和隔离验证，再由用户恢复暂停 Goal；不把方向确认或 PAI/Atlas 自测通过当成迁移就绪。

2026-12-23 R10-R12 进展：用户已从宿主恢复 Goal（active/armed，Round 10）。已起草 `acceptance-matrix.md`（A1–A5/B1–B2/C1 的可观察通过/拒绝/恢复与层级）及 `wbs.md`（W0–W6、依赖/回滚），均为待负责人确认的工程草稿。W0 隔离实验在临时目录确认官方 npm 版本/MIT/CLI 帮助，Node24.22.3 正常安装仍卡 `koffi` arm64，`--ignore-scripts` 的 514MB 残缺安装不能启动/不能出货。G1–G3 仍未全关闭；Goal 已激活故可继续下一实验，但不能代填负责人验收或跳过门禁。

2026-12-23 R13（Round11）G2 首批运行证据：纠正实验自身 `--omit=optional` 错误后，Node24.22.3 正常安装官方 DSH 737包/约749MB（koffi3.1.1 用 darwin-arm64 可选包）；隔离 HOME/DSH_HOME 的官方 web 运行时只绑定 127.0.0.1 随机端口。实测无令牌401、启动令牌Cookie后200/约51KB HTML/标题DeepSeek Harness，SIGTERM退出0且端口释放，不打开浏览器；令牌仅在临时内存且结果脱敏。G2仅完成安装+认证页面+退出基片，模型/上下文、插件工具、宿主桥、Electron/打包未验；不提升验收等级、不改产品生产代码。

2026-12-23 R14（Round12）A1 隔离官方内核普通聊天：`headless --patch` 将自定义 `fixture-local/openai-completions/fixture-chat` 指向回环模型桩，禁用临时 profile 遥测/标题LLM并剥离真实凭据。官方实际流式请求携带23个工具声明与用户标记；单轮输出固定夹具回复并退出0。两轮独立进程经 `--session-id` 恢复，第二轮模型请求真实出现首轮 assistant 历史（5消息，assistant_history_count=1），两轮 completed，无 tool_call/tool_result。仅 A1 官方 headless 工程切面；模型是确定性桩，不是真实模型质量，缺插件业务工具、宿主授权、左栏 Electron/打包；未改产品代码或接受矩阵尚未批准的状态。

2026-12-23 R15（Round13）W2 工具协议前片：临时自研只读插件经官方 `--patch insert` 加载，只从合成账号夹具读取；官方模型声明24工具，模型桩发出 `works_list(limit:2)`，官方事件 `tool_call→tool_result(completed)→text→final`，仅返回当前账号两部作品；第二模型请求含 assistant/tool 消息及真实工具结果，最终回复由结果驱动；夹具SHA-256前后相同。越界 `limit:99` 得 `tool_result(error): limit is outside the allowed range`，没有数据泄漏。仅临时隔离原型，不是生产 MediaDesk 服务/插件、真实模型行为或授权确认；未改产品代码，G1矩阵/WBS仍待负责人确认。

2026-12-23 R16（Round14）宿主 guard 拒绝前片：临时自研有副作用试验插件用官方 `ctx.tools.guard`，主体只写合成 sentinel。三场景：①模型自称用户确认但无宿主授权→官方error `HOST_CONFIRMATION_REQUIRED`，sentinel空；②宿主闭包精确授权001、模型claim=false→实际主体执行，一条sentinel，官方completed；③宿主只授权001、模型改目标另一作品且claim=true→error，sentinel空。仅证明官方前置单调拒绝及模型自述不授权；一次性原文确认宿主通道、真实写工具、付费未知/撤权、防提示注入与UI未验，不提升验收等级。

2026-12-23 R17（Round15）宿主桥契约草案与取消：新增 `host-bridge-contract.md`（待负责人审阅）：主进程持有凭证/账号/一次性消费授权账本/付费检查点，插件薄转发，guard仅作早拒绝。隔离 `fixture_wait_for_cancel` 工具收到真实SIGINT后 sentinel `started→aborted`、无finished，官方事件 session/status/tool_call/error无final，模型桩仅一次请求，退出130；stderr出现 `flush on a closed handle`，故只算取消传播部分证据，不能算优雅退出/持久化或A5通过。下一步查官方可等待程序化取消/关闭并纳入桥测试。

2026-12-23 R18（Round16）官方 SDK 优雅关闭与恢复：查实现确认 CLI SIGINT 强制路径；改用官方 `dsh --profile sdk --patch` stdio JSON-RPC。initialize成功、prompt消息入队、在途自研工具started后发送 `shutdown`→响应`{}`、工具aborted、模型仅一次请求、进程退出0、stderr空、session.v4.jsonl.zstd 15876字节。第二独立SDK进程initialize后 `session/resume` 回`{}`、再次shutdown退出0/stderr空。桥契约候选优先SDK stdio并记录限制：SDK协议无逐轮cancel，shutdown只证明整套停服/退出；单次停止、unknown计费、真实服务与Electron待验。未改产品代码。

2026-12-23 R19（Round17）逐轮取消与控制面：确认官方 `dsh-agent`公开cancel/whenIdle，`dsh-api-session-controller.cancel`调用`agent.cancel({kind:'user'},{keepInbox:true})`；SDK stdio无逐轮cancel。隔离工具内受控定时器调用同一Agent API：工具aborted、终态aborted(user)、whenIdle→idle、仅一次模型请求、stderr空、日志10327字节；新官方进程同session继续消息退出0/completed，带首轮user/assistant/tool历史。定时器仅测试触发，不是生产外部宿主通道；官方Web控制接线、真实服务授权/付费unknown/Electron未验。不改产品代码。

2026-12-23 R20（Round18）首个生产代码切片：完成G1/G3首切片复审，新增 `packages/core/src/agent-host/grant-ledger.ts`（Electron-free），先写7项契约测试见红后实现转绿；主进程实例化并接入停服/成功创建或选择账号撤权，不向渲染器/模型签发。另1项账号IPC回归14项聚焦全绿；typecheck/lint/knip通过。仅一次性宿主授权账本，不接真实写/付费、不作为官方运行时或UI完成证据；继续下一片SDK监督器与真实只读服务。

2026-12-23 R20 验证收尾：旧文档一致性测试仍要求已迁出归档的长历史句，改为验证精简权威状态、归档链接、当前迁移与外部边界；完整 verify 最终8/8、235项（234 pass、1既有live skip、0 fail），真实Electron回归通过，未提交/推送/安装。

2026-12-23 R21（Round19）官方SDK生产监督器：新增 `packages/core/src/agent-host/dsh-runtime-supervisor.ts`。先红后绿7项单测（环境剥离/隔离、JSON-RPC通知、单请求超时、异常退出拒绝待办、shutdown卡死升级、非零退出不报优雅、审批无宿主处理器默认拒绝）。显式环境启用真实官方包测试通过：握手、普通提示+wait、回环夹具流式回复、通知、graceful退出code0/stderr空、隔离日志非空、第二实例session/resume再次优雅退出。仅核心模块，尚未由Electron主进程/渲染器调用或打包；默认全量显式跳过该外部依赖测试。未改正式安装/未提交/未推送。

2026-12-23 R21 验证：默认完整 verify 8/8，243项（241 pass、2显式skip、0 fail），新监督器7项单测默认通过，真实官方集成另行启用8/8；未将模块接入误写成产品左栏完成。

2026-12-23 R22（Round20）主进程聊天服务与原生工具收口：实测官方sdk默认31个模型工具（含文件/shell/web/子代理/插件自改等），新增自有 `apps/desktop/resources/dsh/mediadesk-policy.patch.yml` 禁用相关生产者，真实官方下一请求tools=0。新增 `apps/desktop/src/main/dsh-chat-service.ts` 窄门面；先红后绿真实官方集成验证普通消息→running→真实回环回复投影→ready→优雅关闭，空白输入拒绝。尚未接 Electron IPC/preload/左栏或打包；默认官方依赖测试显式跳过。不改旧路由，不提交/推送。

2026-12-23 R22 验证：默认完整 verify 8/8，244项（241 pass、3显式skip、0 fail）；显式启用官方隔离安装时监督器与服务集成2/2通过。Lint/typecheck/knip均通过，不把未见用户入口写成完成。

2026-12-23 R23（Round21）窄IPC/preload：新增shared/dsh-chat类型与bridge-events白名单、main/handlers-dsh-chat.ts，仅dsh:chat status/send并映射忙/不可用/畸形载荷；preload on仅注册命名事件可退订；通道与错误码加入合同，主进程受信sender表已注册但显式注入null，不伪报可用。3项红绿测试通过。尚无实际运行时配置、webContents快照广播、渲染器hook/左栏或打包；旧路径不动，未提交/推送。

2026-12-23 R23 验证：完整 verify 8/8、247项（244 pass、3显式skip、0 fail）；本切片仅IPC管道与失败封闭，未宣称产品左栏可用。

2026-12-23 R24（Round22）自有左栏实机普通聊天：新增dsh-chat-runtime配置工厂（活跃BYOK→不落钥补丁+子进程环境、固定打包路径校验）、主进程服务实例/快照广播/关闭，preload事件；新增自有useDshChat与DshConversationPane沿用产品样式，运行时可用接管、不可用保留旧路径。`scripts/smoke-dsh-chat.mjs`真实隔离Electron两进程（先配置再启用官方路径）验证中文多行回复、tools=0、临时Bearer、patch无key、无页错误/残留进程。仍依赖显式/tmp官方运行时，未随包/真实模型/业务工具/逐轮停止/CUA最终观感，不删旧路由，不提交/推送。

2026-12-23 R24 验证：完整verify 8/8、250项（247 pass、3显式skip、0 fail），配置工厂3项红绿与既有Electron烟雾通过；专项真实Electron DSH走查通过，仍不提升产品验收等级至product。

2026-12-23 R25（Round23）第一支真实只读业务工具：新增DshHostBridge（loopback随机端口、每次随机256位bearer常量比较、固定/v1/works/recent、限长限limit、白名单投影），真实操作调用listBilingualDocuments当前账号；新增随包资源mediadesk-business.mjs，用官方defineTool仅注册works_list_recent；运行时注册插件/桥env并在shutdown关闭桥。真实Electron走查：唯一模型工具works_list_recent，模型自主调用→官方执行→桥读取隔离新账号真实空作品库→第二模型请求assistant/tool→最终中文回复显示；无残留进程。仍仅隔离/tmp运行时、单一只读工具空库，未写/确认/付费/打包/真实模型验收，不改旧路由、不提交/推送。

2026-12-23 R25 验证：完整verify 8/8，252项（249 pass、3显式skip、0 fail）；宿主桥2项红绿测试与真实Electron业务工具走查通过。

2026-12-23 R26（Round24）委托只读工具：宿主桥新增固定 `/v1/delegates/list`，Electron装配绑定既有 `BackgroundDelegateService.list()`，仅投影 id/platform/status/updatedAt及可选候选标题摘要；自研插件新增官方 `delegates_list(limit)`。真实Electron复跑见模型声明精确两个工具且作品工具自主调用链保持通过。委托工具尚未由模型单独调用，新隔离账号数据为空；仍只读无写/付费/确认包/正式随包，不提交推送。

2026-12-23 R27（Round25）双只读工具自主调用实证：扩展隔离真实Electron走查同一会话两轮，模型先选 works_list_recent 后选 delegates_list；4次模型请求均Bearer临时key、tools两项，最终请求含两条真实tool结果 `{"works":[]}`/`{"delegates":[]}` 并生成 delegates_seen=true 回复。仅空隔离账号，不证明非空展示、跨账号拒绝、真实模型稳定性；无产品代码改动，未提交推送。

2026-12-23 R28（Round26）非空内容与动态账号隔离：委托安全投影补用户自己的draftId，避免新委托无标题不可识别；桥委托路由单测增补。真实隔离Electron经产品IPC创建甲乙账号，各保存合法四页作品、创建本地委托；活跃乙时模型自主调用两工具，最新官方tool结果只含乙标题/委托且不含甲、回复标记B；同会话真实切回甲后模型再调用作品工具，最新结果只含甲标题且不含乙、回复标记A。首次种子因X字段误含中文被真实作品校验拒绝，改合法英文夹具后通过。6次回环请求、tools两项、无renderer错误/残留；仍只读、确定性模型、显式/tmp运行时，不代表写入/全部接口/随包完成；未提交推送。

2026-12-23 R28 验证：聚焦桥/配置/IPC测试8/8，完整verify 8/8、252项（249 pass、3显式skip、0 fail），Lint/typecheck/knip/build与既有Electron烟雾通过；专项非空跨账号走查通过，不提升产品验收等级。

2026-12-23 R29（Round27）固定运行时真正随包：新增bundle:dsh脚本、锁定官方DSH0.3.0-rc.4/Node24.22.3的package/lock输入、manifest/platform架构校验、二进制版本实跑；修正Node安装脚本误忽略、lint排除忽略运行时；electron-builder映射runtime/策略/插件；打包路径解析更新并新增单测。独立release-dsh-bundle-smoke未签名macOS arm64.app约1.4GB真内置运行时；新运行时通过官方集成2/2；真打包可执行无/tmp运行时env通过非空双工具/甲乙隔离走查。仅本机arm64目录包，无签名公证/DMG/其它平台/正式安装，真实模型/写接口未验；生成目录和包git忽略，不提交推送。

2026-12-23 R29 验证：完整verify 8/8、253项（250 pass、3显式skip、0 fail）；新随包目录真实官方集成2/2；真打包装应用专项非空甲乙走查通过；未做发布签署或正式安装。

2026-12-23 R30（Round28）第一条受控业务写入：新增DshActionCoordinator待确认提案/精确HostGrantLedger签发并同步消费/撤销与过期；插件新增delegate_pause_request只提申请；宿主桥固定/v1/delegates/pause；主进程接线账号切换/停服撤销；dsh:chat窄增confirm/dismiss，左栏确认卡与回执。3项协调器红绿+IPC确认测试。真实Electron以随包固定运行时通过模型发现委托→申请、点击前仍active、左栏确认→实际paused且旧委托不变、重放冲突、确认不额外调模型、再读模型见paused；重建未签名.app无/tmp env复跑通过。仅pause一条写动作，不含其他写/任务取消重排/真实模型，未签名发布；不提交推送。

2026-12-23 R30 验证：完整verify 8/8、257项（254 pass、3显式skip、0 fail），聚焦协调器/IPC/桥/配置12项通过；真打包应用受控暂停专项通过，仍不把单条写入当成整个目标验收。

2026-12-23 R31（Round29）受控恢复/撤销：泛化DshActionCoordinator三动作kind与策略；插件新增delegate_resume_request/delegate_revoke_request，宿主桥/resume/revoke路由与主进程绑定真实delegates.resume/revoke；左栏按kind显示确认恢复/撤销。协调器新增状态/计费/不可恢复测试共4项。真实Electron开发+打包验证pause后revoke：两次确认实际active→paused→revoked、点击前不变、各授权只消费一次、重放冲突且无额外模型请求、模型再读实际状态。恢复只单测/接线，有意未真实点击以避开未迁旧后台runner；非完整目标，不提交推送。

2026-12-23 R31 验证：完整verify 8/8、258项（255 pass、3显式skip、0 fail），协调器4项、桥/运行时/IPC聚焦通过；开发与打包Electron暂停+撤销专项通过。恢复仅单元级证据，不据此声称真实恢复成功。

2026-12-23 R32（Round30）受控取消任务排期：DshActionCoordinator扩task.cancel策略/真实排期查找；宿主桥新增限长schedule_list安全投影与task.cancel申请；Electron绑定ScheduleStore.list/remove当前账号；插件新增schedule_list与task_cancel_request、UI label确认取消任务排期；协调器新增第5项红绿。真实Electron开发+打包验证真实非空排期：确认前仍在、确认后移除且作品保留、重放冲突、无额外模型请求、模型再读空排期。仅本地排期取消，不含远端平台/显式重排/真实恢复；未签名发布，不提交推送。

2026-12-23 R32 验证：完整verify 8/8、259项（256 pass、3显式skip、0 fail）；协调器5项通过；开发与未签名打包Electron完整21次回环请求专项通过。仅新增本地任务取消，不将整体目标标为完成。

2026-12-23 R33（Round31）显式卡片重排+状态一致性：read-only work_cards_list与work_reorder_request，宿主桥/插件/UI/主进程绑定真实loadBilingualDocument、reorderEditionCard、save under doc lock；授权新work.reorder并绑定edition/cardId/delta/expectedRevision；复跑暴露旧runner迟到stop抢锁及泛化后错状态仍成功，修pause意图与严格resultStatus，新增第6项回归。真实开发连续2次+打包Electron完整9工具业务链（27次官方回环请求，旧runner请求隔离挂起）含确认前不变、确认后真实交换页序/revision+1/文案批准不变/重放拒绝/模型再读。未验改期重排/恢复/故事生成/真实模型/签名CUA。

2026-12-23 R35（Round33）真实生产后台完成：在隔离Electron显式等待生产create后官方Draft请求到达；R30挂起保持→暂停/撤销；R34由桩返回官方assistant完成并轮询真实delegate-list断言completed及候选摘要。开发与已含接线打包应用通过，后台请求2交互仍27；仅确定性模型。

2026-12-23 R34（Round32）后台draft改官方DSH第一阶段：dsh-story-runner独立runtimeKey真实会话、提示/assistant映射/中止关闭；runner有效配置draft走官方，真实固定捆绑集成通过1/1，Electron交互回归通过但后台请求0，仍非完整后台迁移。

2026-12-23 R33 验证：完整verify 8/8、260项（257 pass、3显式skip、0 fail）；协调器6项通过；模型桩拆出scripts/smoke-dsh-model.mjs满足400行门禁，开发与打包走查复跑通过。未把显式重排接入当成完整目标验收。

2026-12-23 R34 验证：显式官方env下tests/dsh-story-runner-official.test.ts通过1/1；完整verify 8/8、261项（257 pass、4显式skip、0 fail）；开发/重建未签名打包Electron交互九工具回归通过。Electron后台草稿请求计数0，后台完整链与核心迁仍未完成。

2026-12-23 R35 验证：开发及已含接线的未签名打包Electron通过真实IPC后台R30保持→暂停/撤销与R34 research→官方draft→completed；轮询delegate-list断言candidateSummary含官方返回DSH-ELECTRON-DRAFT-R34，后台官方请求2、交互27回合不变；完整verify 8/8、261项257 pass/4 skip/0 fail。仅确定性回环模型，旧worker/research未迁。

2026-12-23 R36（Round34）真实暂停恢复：修复BackgroundDelegateService.pause未abort活动controller；新增delegate-runtime-orchestration第3项红绿。真实开发/未签名打包Electron R35 pause→resume→官方第二草稿完成写回DSH-RESUMED-R35，请求4后台/35交互。旧worker/research保留，仅确定性模型。

2026-12-23 R36 验证：新增暂停恢复红绿与四项既有runner回归共32项通过；完整verify 8/8、262项（258 pass、4显式skip、0 fail）；开发与重建未签名打包Electron R35真实暂停→恢复→第二官方草稿completed通过；后台官方请求4、交互35、旧后台请求0。仅确定性模型，核心外围未迁。

2026-12-23 R37（Round35）官方后台直执行：runner开启官方时标abortOnPause+directExecution，executeDelegateStep绕过旧worker包装；聚焦10项、开发/重建打包Electron全链通过。旧journal/checkpoint/research/回退保留。

2026-12-23 R38（Round36）Agent创建并生成：delegate_create_request、协调器策略、桥/插件/UI/主进程create；第7项协调器红绿；开发与打包Electron确认启动真实官方DSH后台完成DSH-AGENT-CREATED-R38，十工具/请求5后台39交互；旧外围/真实模型未迁。

2026-12-23 R38 验证：协调器7项红绿通过；完整verify 8/8、263项（259 pass、4显式skip、0 fail）；开发及重建未签名打包Electron Agent创建→确认→官方后台completed、后台官方请求5、交互39、旧后台0；拆出smoke-dsh-create-flow保持预算。仅确定性模型/旧外围未迁。

2026-12-23 R39（Round37）逐轮停止：DshChatService.cancel中止官方supervisor并轮换sessionId，IPC cancel，左栏可点停止；IPC第5项测试。开发/重建打包Electron HOLD请求socket真实关闭、ready、无假回复，AFTER_CANCEL新运行时完成工具/回复。停止不保留跨重启官方上下文；未提交推送。

2026-12-23 R39 验证：IPC 5项通过；完整verify 8/8、264项（260 pass、4显式skip、0 fail）；开发与重建未签名打包Electron真实停止HOLD连接、socket关闭、ready无假回复、新官方会话继续聊天及十工具既有链均通过。

2026-12-23 R40（Round38）受控批准：work_approve_request、work.approve账本/策略、桥/插件/UI/主进程approveEdition；协调器第8项。开发/打包Electron批准真实r2且内容/revision不变、重放拒绝、再读approved。Cua能力查询sessionLocked=true，未操作UI。

2026-12-23 R40 验证：协调器8项通过；完整verify 8/8、265项（261 pass、4显式skip、0 fail）；开发及重建未签名打包Electron批准r2不变内容/revision、重放冲突、模型再读approved，最终交互48/后台5/旧0。CUA getCapabilities sessionLocked=true，无UI产物。

2026-12-23 R41（Round39）真实改稿：受控work.edit正文替换，补edition精确授权缺陷；协调器第9项；开发/打包Electron改稿r3/unapproved其余不变重放拒绝。CUA getCapabilities仍锁定。

2026-12-23 R41 验证：协调器9项、完整verify8/8、266项（262 pass、4显式skip、0 fail）；开发及重建打包Electron精确改稿→r3/unapproved其余字段不变/重放拒绝/模型再读通过；CUA sessionLocked=true未UI。

2026-12-23 R42（Round40）标题改稿：插件13工具、固定主机field、协调器复用work.edit；开发/打包Electron标题r4未批准其余不变防重放；CUA仍锁定。

2026-12-23 R42 验证：类型/Lint/协调器9项通过；完整verify8/8、266项（262 pass、4显式skip、0 fail）；开发及重建打包Electron十三工具、标题改稿r4其余不变重放拒绝及全链通过；CUA sessionLocked未操作。

2026-12-23 R43（Round41）受控标签改稿：14工具、主机field tags、确认数组/r5/unapproved保留其他字段、重放拒绝；开发/打包Electron通过，CUA仍锁定。

2026-12-23 R43 验证：类型/Lint/构建通过；完整verify8/8、266项（262 pass、4显式skip、0 fail）；开发及重建打包Electron十四工具、标签改稿r5未批准其余不变、重放拒绝及全链通过；CUA sessionLocked未UI。

2026-12-23 R44（Round42）候选导入：15工具、digestText sourceSummary exact绑定、完成态/摘要变化/超限不写；开发与打包Electron实际候选导入r6其余不变重放拒绝。CUA仍sessionLocked。

2026-12-23 R44 验证：类型/Lint/构建通过；完整verify8/8、266项（262 pass、4显式skip、0 fail）；开发与打包Electron模型发现R38候选→确认原样导入正文r6/unapproved其余字段不变→重放拒绝→再读，69交互/15工具后台5旧0；未新增导入单测，CUA仍sessionLocked。

2026-12-23 R45（Round43）补候选导入协调器第10项红绿：发现非法委托ID误放行并修复；CUA只读仍锁定。

2026-12-23 R45 结果：非法delegateId修复后协调器10/10；重建打包Electron冒烟通过；完整verify8/8、267项（263 pass、4 skip、0 fail）；CUA仍sessionLocked。

2026-12-23 R46（Round44）单卡文案：16工具；开发与打包Electron确认后r7/unapproved只改指定卡、其余不变/重放拒绝；完整verify8/8、267项263 pass/4 skip/0 fail；CUA sessionLocked。

2026-12-23 R47（Round45）单卡协调器第11项红绿补齐；verify8/8、268项264 pass/4 skip/0 fail；CUA只读锁定未UI。

2026-12-23 R48（Round54）单卡标题：17工具，开发/打包Electron确认r8其他不变重放拒绝；verify8/8、268项264 pass/4 skip/0 fail；CUA sessionLocked。

2026-12-23 R57（Round58）单卡标题协调器第12项红绿；verify8/8、269项265 pass/4 skip/0 fail。

2026-12-23 R61（用户复测）原生CUA实机成功：sessionLocked=false，隔离打包MediaDesk经window click/typeText/app.pressKey(Return)完成普通聊天；截图证据保存，临时进程/HOME清理。此前locked阻塞解除。

2026-12-23 R67（Round67）Computer Use实机受控写入：原生键入模型提议、确认前0条、Tab焦点确认创建成功、宿主completed/候选、原生再读completed；四图存证，临时夹具清理。真实模型/完整写视觉仍缺。

2026-12-23 R69（Round69）原生CUA批准视觉尝试未通过：click未聚焦、USER_ACTIVE后经Tab焦点输入APPROVE_R40截图可见并发送，但确定性模型桩返回普通ELECTRON-R25且宿主仍unapproved/r1，未取得批准确认卡；第二次Tab命中fixture-chat打开只读API设置抽屉，未改配置，未执行业务批准。隔离夹具清理，失败保留为后续诊断。

2026-12-23 R70（Round70）安装：候选ad-hoc深度重签修复严格验证；重签后打包smoke与安装后/Applications二进制隔离smoke均通过，旧备份清理，正式用户数据前后相同；交付ad-hoc本地0.1.122 arm64并标Goal完成（真实模型/旧外围/正式认公证保留）。
