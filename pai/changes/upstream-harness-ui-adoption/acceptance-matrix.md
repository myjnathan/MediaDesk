# G1 验收矩阵（待负责人批准，不是通过回执）

证据代码：`L1` 纯 Node/确定性模型；`L2` 隔离进程或存储；`L3` 真实 Electron / Computer Use；`EXT` 真实供应商或真实平台，不冒充本地通过。R20 起此矩阵作为首切片工程执行基线；总迁移仍待实现、验收，不表示负责人已签署最终验收回执。

**当前证据索引（2026-12-23 R14）**：A1 已有官方 *headless* 隔离切面：回环确定性桩流式回复经官方循环输出、退出 0；两轮独立进程经 `--session-id` 恢复，模型请求含首轮 assistant 历史，终态 completed、无 tool_call/tool_result。证据见 [隔离实验](../../../docs/factory/runs/dsh-bundling-spike-20261223.md)。A1 的 MediaDesk Electron/左栏、真实模型以及其余 A2–C1 仍未完成；矩阵尚未获负责人正式批准。

**R15 补证（W2 前片）**：A2 已在隔离官方 headless 中用自研试验插件注册 `works_list`（模型可见工具从23到24）。模型桩调用后官方 `tool_call→tool_result(completed)→text→final`，合成账号仅获自己两部作品，另一账号标题未进入结果或后续模型请求；越界 `limit:99` 返回官方 `tool_result(error)`。证据见 [工具插件实验](../../../docs/factory/runs/dsh-plugin-tools-spike-20261223.md)。A2 的生产作品服务、宿主身份/权限来源、真实模型选择及产品界面仍未完成；A3/A4/A5/B1/B2/C1 未关闭。

**R16 补证（宿主 guard 前片）**：临时写入试验工具的主体仅在 guard 放行后向合成 sentinel 追加。无宿主授权但模型自称 confirmed：官方 `tool_result(error)`、`HOST_CONFIRMATION_REQUIRED`、sentinel空；宿主精确授权001时模型传false仍执行且一条sentinel；宿主只授权001而模型改目标到另一作品：error且sentinel空。证据见 [guard 实验](../../../docs/factory/runs/dsh-guard-write-spike-20261223.md)。这证明模型自述不具授权力；A4 的原始用户句精确核验、一次性宿主授权通道、付费未知及撤权仍未实现与验收。

**R17 取消部分证据（含反例）**：官方 headless 在途工具收到 SIGINT 后 sentinel `started→aborted` 无 finished、模型桩仅一次请求、事件无 final/成功答复、退出130；同时 stderr 有会话 `flush on a closed handle` 警告。见 [取消实验](../../../docs/factory/runs/dsh-cancel-spike-20261223.md)。只支持 caller abort 传播，不支持把 OS SIGINT 当优雅取消交付；A5 的程序化可等待取消、落盘、业务在途取消与 UI 状态仍未验。桥职责与一次性账本另见 [契约草案](../host-bridge-contract.md)。

**R18 整套运行时关闭前片**：官方 SDK stdio JSON-RPC 实测在途工具 `started` 后 `shutdown` 返回`{}`、sentinel `aborted` 无 finished、仅一次模型请求、进程退出0/stderr空、日志15876字节；第二独立 SDK 进程 `session/resume` 成功并退出0。见 [SDK关闭恢复实验](../../../docs/factory/runs/dsh-sdk-graceful-shutdown-20261223.md)。只支持运行时停服/退出路径；SDK协议当前没有逐轮cancel，A5 用户单次停止、unknown计费、业务在途补偿及 UI 仍未验。

**R19 逐轮取消前片**：官方 `Agent.cancel({kind:'user'},{keepInbox:true})+whenIdle()` 由隔离工具测试定时器触发：sentinel started→tool-aborted→idle，终态aborted(user)，仅一次模型请求、stderr空、文件10327字节；新官方进程同session继续消息退出0/completed并携带取消轮user/assistant/tool历史。见 [Agent取消实验](../../../docs/factory/runs/dsh-programmatic-cancel-20261223.md)。测试定时器不是生产宿主控制通道；官方session-controller外部接线、keepInbox队列、真实付费/撤权unknown、子进程树回收和UI未验，A5未关闭。

**R20 生产切片**：`HostGrantLedger` 7项单测覆盖精确绑定的一次消费、并发二选一、跨账号/动作/目标/摘要不可消费、重放拒绝、过期边界、非法签发与账号切换全撤销；账号 IPC 新增1项验证创建/选择触发撤权而只读/失败不触发。仅宿主授权账本，未接官方运行时或真实写服务；A4 仍未关闭。

**R21 生产监督器**：`DshRuntimeSupervisor` 7项单测覆盖脱敏隔离/协议/超时/异常/关闭降级；显式官方集成通过真实握手、提示等待、事件通知、graceful退出、落盘、第二实例resume。仅核心库，Electron主进程/IPC/左栏、正式打包/许可与真实模型未验，不关闭A1。

**R22 主进程聊天服务与工具收口**：实测官方默认31个编码代理工具，经 `mediadesk-policy.patch.yml` 后模型工具声明0。`DshChatService` 真实官方集成完成 user/assistant 投影、running/ready、空白拒绝、graceful退出；默认无原生工具，不含MediaDesk业务工具。未接Electron IPC/preload/左栏/打包，A1/A2仍不关闭。

**R23 IPC/preload 管道**：`dsh:chat` 仅status/send，3项红绿测试拒绝畸形/空白/超长/忙/不可用与特权op；preload `on`仅两个命名事件且可退订。主进程注册时注入null，运行时配置/广播/渲染器未接，不可作为产品聊天完成证据。

**R24 A1 工程纵向前片（L3隔离）**：真实Electron自有左栏+活跃BYOK配置+显式隔离官方Node/DSH，发送中文并显示真实官方回复/换行；模型请求tools=0、Bearer仅临时回环key、私有patch无key、退出无残留。见 [Electron走查](../../../docs/factory/runs/dsh-chat-electron-slice-20261223.md)。仅openai-completions回环、未随包/安装/真实供应商，业务工具/停止和多会话未达，不将A1整体判通过。

**R25 A2 真实Electron只读工具前片**：自研 `mediadesk-business.mjs` 经官方加载；真实Electron模型工具声明仅 `works_list_recent`，模型自主调用后官方执行插件并经随机bearer桥读取隔离当前账号真实作品库（空列表），第二请求含assistant/tool结果并生成最终回复。桥2项红绿认证/边界测试。仅一个只读工具、空库、隔离/tmp运行时，写/确认/其他接口/正式安装未验，A2不整体通过。

**R27 双只读工具调用**：同一隔离真实Electron会话模型自主分别调用 `works_list_recent` 与 `delegates_list`；4次模型HTTP请求，最终请求含两条官方tool结果（均真实空账号投影）并生成最终回复。仅空库与确定性模型，不关闭A2非空/跨账号/真实模型/正式打包。

**R28 非空账号/动态隔离只读工具**：真实隔离Electron经产品IPC创建甲/乙账号，各自保存真实合法四页作品并创建本地委托。活跃乙时模型调用两工具，官方tool结果含乙标题/委托draftId且不含甲；同一DSH会话经真实账号select切回甲，再调用作品仅返回甲且不含乙。6次回环模型请求；无renderer错误/残留；桥limit投影单测通过。仅两个只读工具、隔离/tmp、确定性模型，不关闭A2其余接口与真实模型/正式安装证据。

**R29 随包运行时/未签名目录包**：固定官方DSH0.3.0-rc.4+Node24.22.3由锁文件脚本安装，进入独立 `release-dsh-bundle-smoke/mac-arm64/MediaDesk.app/Contents/Resources/dsh/runtime`。真打包可执行在无官方运行时env、无/tmp路径下通过非空甲乙作品/委托与切换隔离全链路；新捆绑目录通过监督器/服务官方集成2/2，解析单测与Lint边界通过。仅单机arm64、未签名/公证、非DMG/ZIP/正式安装，真实模型/写接口/完整验收未达，不标记目标完成。

**R30 首条受控写入delegate.pause**：模型只可提暂停申请；协调器核对当前账号/active目标/摘要/到期且不签发授权。真实开发及打包Electron由左栏按钮确认后，HostGrantLedger精确签发并立即一次性消费，真实委托从active变paused，旧委托不变；同actionId重放冲突且无二次写；模型随后真实读到paused。协调器3项与IPC1项红绿通过。仅pause一条写动作、隔离确定性模型，发布/恢复撤销/取消重排/真实模型/CUA未验。

**R31 受控pause/resume/revoke**：三动作独立kind、状态策略与影响说明；恢复仅paused/stopped且提示可能继续模型用量，撤销提示不可恢复。协调器4项通过。真实开发+未签名打包Electron模型申请pause/revoke，各经左栏按钮确认、一次性授权消费实际状态active→paused→revoked、重放冲突、模型再读；恢复只单测及接线，未真实点击启动旧runner，不关闭A其余写/接口/真实模型/签名发布。

**R32 受控task.cancel/排期只读**：协调器第5项红绿确认申请不删、once grant确认才remove、已删除/已完成不适用。真实开发及重建未签名打包Electron从产品IPC创建的真实非空排期读取→模型申请→左栏“确认取消任务排期”→真实条目移除且关联作品保留→重放冲突→模型再读空排期。仅本地排期，不包含平台远端任务、显式排行重排、后台runner迁移、真实模型或签名发布。

**R35 生产后台真实完成（开发/打包Electron）**：第二进程通过真实IPC创建R30/R34。R30到达官方DSH草稿并保持，受控暂停/撤销真实改变官方会话与状态；R34经旧research/worker外壳进入官方draft，桩返回assistant文本后委托记录真实completed且candidateSummary写回DSH-ELECTRON-DRAFT-R34。后台官方请求2、交互27回合仍通过；旧worker壳/research未迁，不代表全部目标完成。

**R34 后台draft官方DSH第一阶段**：真实捆绑官方Node/入口集成通过1/1，Electron后台草稿请求计数0，不声称完整后台完成，旧worker/research/回退直调仍在。

**R33 受控work.reorder/卡片只读**：协调器6项通过。真实开发（连续两次）及未签名打包Electron以work_cards_list发现非空卡片，申请将第2页上移1位；确认前文档不变，确认后真实保存交换前两卡、xhs revision 1→2、逐卡文案与approval不变、重放冲突、模型再读新序。修复旧runner迟到stop覆盖pause及错状态仍报成功的真实缺陷。未验改期重排/真实恢复/故事生成/平台发布/真实模型/CUA/签名。

| 编号 | 用户入口与行为 | 通过的可观察证据 | 拒绝/恢复/反例 | 层级 |
|---|---|---|---|---|
| A1 | 左栏普通问候与连续追问，不触发业务动作 | 官方内核管理上下文与回复；两轮请求第二轮回传第一轮；本地夹具断言业务工具调用为零、作品和委托数不变 | 模型不可用时明确不可用，不产生“演示回答”、故事或保存；停止后无在途请求 | L1/L2/L3 |
| A2 | 用户询问已有作品或排期，模型自行选择只读工具 | 官方 tools/tool_calls 往返：选 `works.list` 或 `tasks.list`，宿主返回当前账号真实只读摘要，再形成最终答复 | 跨账号数据不返回；参数缺漏/未知工具可解释且不写盘；工具失败不伪称空或成功 | L1/L2/L3 |
| A3 | 用户要求制作图文，官方循环调用故事工具 | 实际业务服务生成并保存同一作品；普通聊天不自动创建；进度从真实运行态来 | 缺授权资料、撤权、未知计费、重复确认与真实写入失败不得保存假成品；显式停止才显示已停止 | L1/L2/L3 |
| A4 | 模型请求创建/撤权委托或其它付费副作用 | 宿主从本轮原始用户句核验对象与确认；满足时才调用既有服务，返回真实标识 | 模型自行添加确认、错误平台、跨账号、歧义对象、待确认未知均拒绝执行且未启动付费 | L1/L2/L3 |
| A5 | 用户暂停、恢复、取消、显式确认重排后台步骤 | 经随包 DSH 内核任务可区分 queued/running/blocked/completed/cancelled；实际宿主工作被暂停/继续/取消，未知不自动重放且确认后才重排 | 暂停不谎称取消在途请求；取消传播或失败可核对；恢复仍要求活跃账号与授权 | L1/L2/L3 |
| B1 | 随 MediaDesk 分发启动 | 安装包内含固定官方内核与许可；不依赖用户另装 DSH；只监听随机回环并带启动凭据，数据在隔离 MediaDesk 目录，退出回收子进程 | 内核缺失/不兼容显示 Agent 不可用，产品编辑/保存/资料仍可用；不泄漏密钥，不写公网 | L2/L3 |
| B2 | Agent 迁移清理完成 | 生产源码、构建、依赖和测试不再包含自研 HarnessRuntime、旧故事/委托日志桥、worker、旧聊天路由及零散 DSH UI 副本 | 不能为保旧测试保留双循环；纯业务检查点/outbox/存储保留且有回归 | L1/L2 |
| C1 | 真实供应商多轮/工具/取消 | 真实模型质量、延迟、错误与计费边界证据；真实任务成品 | 本地回环样本不填充此列；未知费用不自动重试 | EXT |

## 验收顺序与停点

1. 先证明 B1 的最小隔离运行时，再做一个 A1 自由聊天切片；不先改故事或删除后台委托。
2. 一个只读 A2 业务工具闭环成功后才迁移写工具与 A3/A4；宿主强制确认先有失败测试。
3. A5 至少覆盖真实取消和未知不重放，再让旧调度退出生产。
4. B2 的文件删除和构建清单由独立只读方核对；工程绿灯只支持 `local_artifact` 范围，C1 单列。

**R36 后台真实暂停/恢复/第二草稿完成**：修复pause只写状态不abort导致恢复等待旧run。新增controller abort红绿。开发及重建未签名打包Electron R35首次官方草稿保持→确认暂停实际paused→确认恢复active→第二官方draft DSH-RESUMED-R35→completed写回摘要；后台官方请求4、交互35，重放冲突。真实模型/逐轮取消/全外围迁移/签名CUA未达。

**R37 官方后台直执行**：directExecution标记+不存在旧worker路径测试证明绕过；开发/未签名打包Electron重跑R34/R35及交互9工具全通过；外部旧调度壳/research仍存，未声称核心全部完成。

**R38 Agent创建故事委托**：新增delegate_create_request仅提议，确认后一次性delegate.create授权调用生产create并启动官方DSH；协调器第7项红绿。开发/重建打包Electron模型提议R38→点击前不存在→确认→官方后台completed/candidateSummary→重放冲突仅一条→模型再读completed。四读六申请，仍确定性模型/旧外围未迁。

**R39 逐轮停止→新官方会话继续**：主进程cancel shutdown中止in-flight，轮换sessionId、回ready不伪造回复；左栏按钮与IPC窄操作。开发/重建打包Electron真实挂起请求socket关闭，随后新官方会话完成works工具与专用回复；立即停止不保留跨重启官方上下文，未验真实模型/费用回滚/签名CUA。

**R40 受控作品批准/CUA阻塞**：协调器8项红绿；开发/打包Electron模型读真实r2→确认批准→approved而内容/revise不变、重放冲突、模型再读。CUA getCapabilities实测sessionLocked=true，按规则未执行UI/截图，非验收通过；旧外围/真实模型/签名未达。

**R41 受控故事改稿**：work_edit_body_request/work.edit，只读加正文title/tags；确认前展示全文、digest含edition/revision/text/expectedRevision。协调器9项；开发/打包Electron真实r2 approved→确认改body→r3 unapproved/title/tags/cards不变→重放冲突→模型再读新正文。初测缺edition修复重跑。CUA仍sessionLocked，无人工截图。

**R42 受控标题改稿**：work_edit_title_request复用work.edit；主机edit-title注入field deckTitle，摘要精确标题/修订。开发/打包Electron真实r3→确认→r4 unapproved新标题、其余不变、重放拒绝、模型再读；十三工具。初跑主机缺field修复；CUA仍sessionLocked。

**R43 受控标签改稿**：work_edit_tags_request复用work.edit，路由固定field tags；确认精确数组显式、保存r5未批准保留标题/正文/卡片，防重放与模型再读；14工具，开发/打包Electron通过。CUA仍sessionLocked无UI。

**R44 后台候选受控导入**：work_import_delegate_request，已完成候选原文/修订/delegateId摘要绑定，超180非空白拒绝不截断；开发/打包Electron发现R38→确认→body精确候选r6未批准其他不变→重放拒绝→再读。15工具，仍旧外围/模型/CUA锁定。

**R45 候选导入红绿补验**：新增第10项发现delegateDraft允许普通文本clean导致非法ID落not_applicable，修为ID校验且确认真实绑定sourceSummary。CUA仍只读sessionLocked。

**R46 单卡文案受控改稿**：work_edit_card_caption_request/caption字段，真实读取卡片ID/文案/r6；开发与打包Electron确认后r7仅目标卡改、其余全部不变、重放拒绝、再读；16工具，CUA仍锁定。

**R47 单卡红绿补验**：协调器第11项通过，验证bad cardId invalid、caption/cardId/expected一次绑定、重放无效；verify268项264 pass/4 skip/0 fail；CUA sessionLocked。

**R48 单卡标题受控改稿**：work_edit_card_title_request，开发与打包Electron确认后r8仅指定卡标题变更其余不变、重放拒绝、再读；17工具，CUA仍锁定。

**R57 单卡标题红绿补验**：协调器第12项通过，bad cardId拒绝、cardTitle精确绑定、确认只写一次、重放无效；verify269项265 pass/4 skip/0 fail。

**R61 原生 Computer Use 实机验收解锁**：getCapabilities sessionLocked=false；临时隔离未签名打包应用，CUA原生点击/typeText/Return发送CUA_NATIVE_TEST，截图见证据。左栏正常显示用户消息和官方DSH模型回复works_seen=true/works_account=A；模型本轮自主调用MediaDesk作品读工具，右侧真实打开隔离作品。Playwright仅启动夹具/预置，不执行CUA输入。临时进程/HOME已清理。仅普通聊天+读工具，写入视觉/真实模型/旧外围/正式签名未达。

**R67 原生 Computer Use 受控写入实机**：sessionLocked false并app.show onScreen true；原生键入CREATE_DELEGATE_R38→真实左栏确认卡、点击前宿主0条；窗口定向点击未触发，系统指针审批超时未发，改用原生Tab焦点环＋Return成功；界面回执启动后台、宿主completed候选DSH-AGENT-CREATED-R38；原生再发CREATE_OBSERVE_R38模型调delegates_list回completed。截图存证，隔离进程/HOME已清理；确定性桩，不代表真实模型/所有写入视觉已验。

**R70 本机安装交付**：用户授权后重签候选通过deep strict/Identifier com.nathan.mediadesk；安装后0.1.122 arm64严格验签和asar 7c9c…719cd一致，以安装后二进制隔离smoke全链通过；旧app备份删除，正式用户数据birth/mtime/size不变；保留真实模型/旧外围/ad-hoc非正式分发边界。
