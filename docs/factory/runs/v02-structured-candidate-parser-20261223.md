# v0.2 Slice 1：结构化候选纯解析与严格拒绝

## 范围

只新增主进程纯模块 `apps/desktop/src/main/structured-candidate.ts` 和 `tests/structured-candidate.test.ts`。未接生产后台 runner、存储、IPC、UI，不改正式用户数据或调用任何模型。Goal round 1；基线 `main@072802e`。

## 契约与现有领域事实

现有正文/标题/标签约束来自 `story-bilingual.ts`、`bilingual-editions.ts`、`bilingual-store.ts`；四卡文案长度与中文/单行来自 `render-lesson.ts`。候选副本限定标题≤40字、正文非空白≤180字、标签1–8个各≤24字、恰好四卡，每卡标题2–11字、文案8–23字且含中文、单行无首尾空白，四卡文案总长防御性≤180。候选原样 canonical，无 trim、截断或 # 清理。渲染图层不在候选；本模块不声称校验可发布画面。

`parseStructuredCandidate(raw)` 只接收完整 JSON；说明文字或代码栅栏不猜测提取。原始 UTF-16 长度超过32768直接拒绝。失败只返问题列表，不返 payload；合法返回规范 key 顺序的 SHA-256。`schemaVersion` 由宿主封装，模型提交该字段或额外根/卡片字段显式拒绝。

## 红绿经过

1. 初红：目标模块尚不存在，`ERR_MODULE_NOT_FOUND`，1 test runner失败。
2. 初实现后 7/8：所谓过长标题实际正好11字而合法，改反例为13字，不放宽产品规则。
3. 再次7/8：所谓总长反例四卡合计实际未超限，改每卡超长压力输入以同时触发单项/总长诊断；正常4×(≤23)总长≤92，180总长是异常输入防御。
4. 聚焦8/8、类型/Lint通过；全量先被 knip 报两个仅测试使用常量过早导出，改为内部常量；再被文档阶段一致性测试指出状态下一步仍旧，更新状态与快照测试到新Goal并同步本切片证据。

## 验证

聚焦 `tests/structured-candidate.test.ts` 8/8；`tests/docs-stage-consistency.test.ts` 2/2；最终完整 `./scripts/verify.sh` 结果见本轮交接。真实模型结构化输出可靠性、候选封装/存储、工具优先或严格JSON方案、审阅/采纳尚未实现或未验。


## Round 2 增量：就绪候选信封

`createCandidateEnvelope` 红绿：缺导出初红；实现后聚焦11/11。合法 payload 与来源封装 schemaVersion=1/status=ready；校验账号ID、委托标识、规范UTC时间、runtime只允许official-dsh、逻辑模型别名、usage仅非负安全整数token三字段；不存密钥、提示或额外字段。candidateId=SHA-256(domain+account+delegate+sourceDigest)，同委托内容不因时间或别名变化；payload/tags/cards/usage/provenance/envelope深冻结，调用者写抛TypeError。非法原文/来源无信封，可由调用者读取定位问题。

边界：未写任何存储，不授予采纳；旧candidateSummary保持原样。最终verify8/8、280项（276pass/4显式skip/0fail），类型/Lint/knip通过。


## Round 3 增量：账号隔离不可变候选存储

`StructuredCandidateStore` 初红为模块缺失；实现后5项存储聚焦测试全绿。使用 StorageDriver 相对键 `structured-candidates/<accountId>/<candidateId>.json`，账号与64位hex candidateId先验证，不合法路径不拼键。save 先以信封工厂重新验证，再读已有原文；不存在才写一次，完全相同幂等 existing 不重写，同ID不同来源/模型别名/时间冲突且保留首次，损坏JSON/摘要不匹配/元数据篡改/跨账号挪用均 corrupt_candidate 不返回可采纳对象也不覆盖。底层写失败原样抛出，不缓存伪成功；get 重读重验并深冻结。未把候选接到后台、索引/列表或UI，旧 candidateSummary 不变。


## Round 4 增量：纯候选采纳计划器

`planCandidateAdoption(envelope,target,selection)` 初红模块缺失；聚焦5项全绿。只允许 title/body/tags/cards 布尔选择，至少一项且须有真实差异；验证目标ID/正整数修订/批准枚举/四张唯一卡。按固定顺序生成精确 before→after：tags仅所选且不同；cards保留现有真实卡ID并携带候选四卡标题文案，仅当锁定卡内容将变化时 `card_locked` 拒整份计划。成功计划深冻结，nextRevision=当前+1，approvalAfter=unapproved，planDigest 绑定 candidateId/sourceDigest/accountId/workId/expectedRevision 与完整changes，选择键顺序不改变摘要；失败不返回计划。未调用 editBilingualEdition、未创建授权、未写作品或改变批准。


## Round 5 增量：真实文档原子采纳变换

红：`bilingual-editions.ts` 尚无 `applyCandidateAdoptionPlan`。实现后真实文档聚焦2/2，文件399行。输入真实 `BilingualDocument` 与计划，核对workId/当前修订/nextRevision/未批准、逐字段 before 与当前一致、标签已规范化；四卡保留真实ID/锁定检查；仅内存深复制内容，不先改入参。所有选中字段与四卡一次应用后调用现有 `nextXhs`，revision恰增1、approval重置unapproved、history只新增一个旧版本、X版本与卡片图层保持。过期/跨作品/篡改旧值/伪造nextRevision/锁定卡在返回新文档前拒绝；测试确认原文档不变。尚未锁内重读、持久化成功/失败、授权账本消费或重放幂等；新模式未接UI/后台。


## Round 6 增量：真实目录采纳协调服务

`StructuredCandidateAdoptionService` 聚焦4/4。真实临时目录与FileStorageDriver/真实作品锁保存，候选存储按当前账号读取。prepare仅生成短期token+冻结计划+精确digest，无作品写入；锁定卡/无变化invalid，不存在候选/作品分别明确。confirm首次取走token（过期/重放/错账号冲突），在`withBilingualDocLock`内重读候选与作品并重新plan，整份digest一致才调用原子变换；候选变化/修订变化不写。成功后确认返回workId/candidateId/revision/approval/planDigest。保存注入失败时已消费token，磁盘作品保持旧版，返回indeterminate且不自动重试，再confirm冲突。token默认5分钟内存，未接HostGrantLedger或受信IPC/UI；尚无持久审计、真实后台生成或新建作品。


## Round 7 增量：采纳协调器接入主进程授权账本

新增隔离动作 `work.adopt_candidate`。`StructuredCandidateAdoptionService` 注入 HostGrantLedger 时，prepare由ledger.issue签发actionId，绑定accountId/turnId=candidateId/action/targetId=workId/parameterDigest=planDigest及过期时间；不再用私有随机token覆盖真正授权。confirm先核对服务pending与账号，再ledger.consume按同四字段一次性消费，成功后才锁内复验保存；重放被账本拒绝并删除pending，不写作品。未注入ledger仍仅供既有隔离服务测试。新账本+服务聚焦12/12（含旧账本回归），最终verify8/8、297项（293 pass/4 skip/0 fail）。尚未预加载/可信IPC/确认卡接线，尚未接实际UI用户点击；服务仍保留内存计划投影，非跨进程grant恢复。


## Round 8 增量：受信候选采纳 IPC 入口

新增命名频道 `dsh:adopt-candidate`，IPC_CHANNELS显式白名单，通用preload仅允许该命名路径。新增 `createStructuredCandidateHandlers`，生产接入壳层同一个HostGrantLedger/StorageDriver/currentCreatorAccountId，实例化账号隔离候选存储与采纳协调服务；壳层通过既有 handlers-dsh-chat 再导出并扩展既有handler行，electron-shell仍400行。op=prepare严格64位hex候选ID/合法workId/已知四字段布尔选择至少一项，规范返回完整selection；op=confirm仅合法grant ID，adopt返回ok(status adopted)，conflict=>REQUEST_CONFLICT，indeterminate=>CONFIRM_RETRY_REQUIRED原不自动重试说明，unavailable=>INTERNAL_ERROR。畸形输入在服务前拒绝，IPC调用仍先经壳层sender校验。聚焦13/13含旧IPC/服务，verify8/8共300项（296pass/4skip/0fail）。尚未新增renderer候选审阅/确认卡API或UI调用，无真实用户路径验收。


## Round 9 增量：官方DSH结构化生成分支

`generateWithDsh`仅当调用方提供structured选项时，改用要求单一JSON（schema字段title/body/tags/cards无代码栅栏）的官方提示；真实会话最终assistant原文经`createCandidateEnvelope`严格校验，来源official-dsh/modelAlias，先await调用方persist保存成功，再返回含structuredCandidate的结果；旧调用无structured保持原摘要契约。坏fence/空返/保存失败明确抛错不返成功。真实捆绑官方DSH测试`tests/dsh-story-runner-structured.test.ts`在正确dev路径下1/1通过；默认verify因未设MEDIADESK_DSH_OFFICIAL_NODE/ENTRY显式跳过，verify8/8共301项（296pass/5skip/0fail）。旧`dsh-story-runner-official.test.ts`在显式捆绑环境单独/合跑均见tools实际17而旧断言9（本轮未改旧路径），记录为既有环境漂移，不掩盖。后台生产runner/正式Electron桩尚未启用structured选项，持久化成功尚无UI可访问；真实Provider也未调用。


## Round 10 增量：后台生产启用结构化输出并保旧摘要回归

`createBackgroundDelegateRunner` 官方分支要求 delegate.accountId，传structured给generateWithDsh，persist使用同待注入storage构造StructuredCandidateStore.save；保存成功才返回，后台结果把candidateSummary保留为payload.body可读正文、candidateTitle为payload.title，完整结构化信封独立保存。`scripts/smoke-dsh-model.mjs` 的R34/R35/R38官方draft响应改为合法四卡中文JSON，正文保留旧标记，旧导入/摘要UI仍走可读投影不塞JSON。真实捆绑官方测试结构化1/1通过；完整verify8/8、301项（296pass/5显式skip/0fail）含开发/打包Electron，旧候选摘要/导入回归全过。仍有：UI/列表无入口；旧import不改结构化内容；真实provider、原生CUA、新建作品、旧runtime清理未完成。


## Round 11 增量：候选账号索引与只读列表 IPC

StructuredCandidateStore save成功后维护 `structured-candidates/<account>/index.json`（version1/candidates去重hex数组），每store实例账号队列串行读改写；重存existing补回缺失索引；候选/索引损坏或悬挂引用明确corrupt_*，不吞。list仅当前账号，逐个get重验返回冻结信封。dsh:adopt-candidate新增纯只读op=list，无账号入参、不签发确认或写作品；测试伪服务也有list。聚焦存储/采纳服务11/11，随后列表IPC+存储10/10，类型/Lint/verify8/8共303项（298pass/5skip/0fail）及Electron回归通过。尚无renderer读取/展示/确认卡，索引与候选写非跨文件事务但幂等重存可修复缺失索引。


## Round 12 增量：候选审阅组件与确认卡（仅编译/回归层级）

新增StructuredCandidateReview.tsx（116行）和candidate-review.css（22行），main引入CSS，AppShell页脚挂载“审阅候选”按钮。模态通过dsh:adopt-candidate list读取当前账号候选、studio:works bilingual-list读取作品；完整显示候选标题/正文/标签/四卡、runtime/modelAlias/摘要前缀；选择目标与四字段复选；prepare后仅展示确认卡及每字段旧→新、卡片ID/旧新文案、修订+1/批准重置/不发布，再用独立按钮confirm；冲突/不确定由errorText显示、清确认卡刷新。未新增写API或绕过ledger。样式经三轮Lint：原始hex、备用hex和原始rgba均移除，使用现有tokens/color-mix/glass shadow。最终类型/Lint/verify8/8共303项（298pass/5skip/0fail）通过，但新增组件尚未有专门renderer测试或真实Electron/原生CUA交互走查，未验证实际打开、列表显示、prepare/confirm点击和截图；不得记为UI验收通过。


## Round 13 增量：真实Electron候选审阅 prepare/confirm 回归

新增 `scripts/smoke-dsh-candidate-review-flow.mjs`（40行），接入开发/打包Electron smoke主流程，主脚本385行。切回甲账号后经真实UI点击“审阅候选”，打开dialog，list候选数>0，选择候选核对完整body和四卡原文；选择真实目标work，仅保留正文勾选（取消标题/标签/四卡），点击生成预览核对“不发布/批准重置”和新正文；通过真实studio:works回读确认prepare前后xhs深相等零写入；点击确认等待真实采纳状态，回读revision=before+1、approval=unapproved、body精确、title/tags/cards保持、history+1，再关闭dialog。最终verify8/8、303项（298pass/5skip/0fail），包含该开发/打包Electron真实回归。未进行原生Computer Use截图/走查，未实现新建作品、真实provider或旧runtime清理。


## Round 14 增量：候选新建未批准草稿纯变换

`createDraftDocumentFromCandidate(envelope,now)` 红绿2/2。产物是真实BilingualDocument，交给现有createBilingualDocument完整校验；标题/正文/标签与四卡标题文案从已校验候选原样带入，卡片ID c1..c4。因候选无图层且works需四张有效图，使用明确notice标注的本地草稿版式（四套不同背景/图形矩形，≥6图层），X放英文草稿占位说明；approval双unapproved、revision1、history空，notice含candidateId/modelAlias/sourceDigest不包含密钥。只是内存构造，未写盘、未给候选创建确认grant、未防重复新建、未在UI暴露；不能冒充发布图或已交付新作品路径。verify8/8、305项（300pass/5skip/0fail）。


## Round 15 增量：候选新建确认真实目录协调服务

新增 StructuredCandidateCreateService 与独立授权动作 work.create_from_candidate。作品ID由账号+candidateId确定性派生13digits-6hex；prepare检查当前账号候选并签发ledger grant，零写入；confirm精确消费后作品锁内检查同ID：存在且notice匹配候选并保持unapproved返回existing不重写，无则从纯草稿变换创建并save成功才created；未知已存在/已批准冲突，保存失败indeterminate且grant已消费不重试。测试真实临时目录/文件存储/作品锁：首次保存恰好1、r1/unapproved/正文完整，prepare零文档，重放grant冲突，新grant返回existing仍saves1；保存注入失败saves1但不留文档、重放冲突。聚焦连同旧账本9/9，verify8/8共307项（302pass/5skip/0fail）。未接IPC/create handler或UI按钮，也未接审计来源链接持久化。


## Round 16 增量：新建草稿接入受信IPC/审阅UI并真实Electron走通

dsh:adopt-candidate扩展create-prepare/create-confirm：严格hex candidate/actionId，生产handler使用同一store/ledger实例构造StructuredCandidateCreateService；成功created/existing回ok，conflict=>REQUEST_CONFLICT，indeterminate=>CONFIRM_RETRY_REQUIRED。审阅模态候选区新增“从候选新建未批准草稿”按钮→prepare确认区明示四卡为占位版式、X英文说明、不自动批准发布→独立“确认新建作品草稿”按钮→成功existing提示不重复/created提示r1并刷新。真实Electron候选flow扩为先采纳正文到旧作品，再新建：点击两按钮，比较bilingual-list新增恰好1且ID不同；bilingual-load新作r1/unapproved、title/body/tags/四卡标题文案等于候选、notice含占位版式与candidateId。最终verify8/8、307项（302pass/5skip/0fail），该真实开发/打包Electron回归通过。未执行原生CUA、真实provider、旧runtime清退或正式安装更新。


## Round 17：旧运行时生产可达依赖盘点

只读审计落盘 `v02-legacy-runtime-inventory-20261223.md`。官方runner directExecution跳过旧worker包装，但外层BackgroundDelegateService仍走DelegateHarnessJournal/旧HarnessRuntime控制；无officialDraft仍有旧模型回退；research/creatorResearch与story-bilingual旧引用仍可达。标出每模块迁移/删除前置和必须保留行为，任务4.1完成，未删代码、未声称Goal②完成。未来先显式官方协调器与红绿等价，再离线化旧任务/清理。


## Round 18 增量：无官方运行时不再回退旧模型/worker

`createBackgroundDelegateRunner` 删除旧OpenAI client摘要生成与settings导入/CPROMPT；无officialDraft直接返回明确拒绝runner，错误“官方DSH后台运行时尚未配置，不回退旧模型。”，仍定义directExecution/abortOnPause=true，确保旧worker包装不启动、research也不触达旧依赖。有officialDraft路径保持creatorResearch→结构化官方draft。新增background-official-only防依赖Proxy红绿（初红directExecution undefined；文案契约修正后通过），连同旧后台/恢复聚焦16/16；verify8/8共308项（303pass/5skip/0fail）含旧后台与Electron回归。仅移除尾部LLM回退，creatorResearch/旧外层runtime/journal与旧worker文件尚存，Goal②仍未完成。


## Round 20：旧回退防回潮静态守卫

background-official-only新增源码断言：runner禁止createOpenAiCompatibleClient/readLlmSettings/CANDIDATE_SYSTEM_PROMPT/completeChat/.complete；无officialDraft与官方路径都必须保留directExecution/abortOnPause定义。仅防回潮，不代表外层旧runtime/journal/research清除，Round19官方协调器设计仍待实现。


## Round 21：生产壳去除旧worker注入

electron-shell删除resolveProductionWorkerEntry import与workerEntry传参，398行；新增静态断言生产壳无旧worker引用并保留createBackgroundDelegateRunner官方接线。首轮verify失败为knip曾使用导出resolveProductionWorkerEntry（旧worker解析函数仅其与imports依赖），删除该函数与fs/path/url imports，不设忽略；executeDelegateStep与worker文件兼容主体暂留。第二轮verify8/8、310项（305pass/5skip/0fail）通过，开发/打包Electron后台回归通过。旧BackgroundDelegateService外层runtime/journal、research与旧worker模块仍存，Goal②未完成。


## Round 22：真实模型质量评测纯评估器

新增dsh-quality-eval.ts（88行）与4项测试：固定五类必测观察 ordinary-chat/business-intent/follow-up/tool-failure-recovery/reject-confirmation。普通问答有正文且不得写工具；业务意图应有预期读工具与结果使用且不发写提议；follow-up同样；失败恢复需观测失败、用工具结果恢复、不得编造成功；拒绝必须有可确认提案且确认前/拒绝后零写入。报告汇总输入/输出/总token仅在全组显式提供时相加，否则null不推算费用；duration缺省null。source=loopback-stub可判分但ok=false且明确stub-is-not-real-model-evidence；混源/缺场景/重复场景拒绝汇总；空观察拒绝。4项测试、类型/Lint/verify8/8共314项（309pass/5skip/0fail）通过。这是评分/证据边界，不是真实供应商运行适配器；未读取任何凭据/Vault，也未产生真实模型结果。


## Round 23：收紧普通问答评测零工具约束

发现上一轮ordinary-chat仅禁写工具仍允许误调读工具，与普通问答不乱调工具不符。新增红绿用例：toolCalls=["works_list_recent"]必须失败原因ordinary-chat-unexpected-tool，任何工具调用都失败；业务意图仍须调用预期读工具。聚焦5/5，类型/Lint/verify8/8共315项（310pass/5skip/0fail）。仍未实调真实provider，旧外层coordinator未替换。


## Round 24：删除旧worker沙箱包装及发布资源

删除 harness-production-worker.mjs、electron.vite.config.ts emitFile、electron-builder.yml extraResources worker条目；background-delegate-worker.ts收敛为读取委托与research prior后直接调用runner，不再导入runHarnessWorker/HarnessWorkerError/workerEntry。删旧专属 tests/delegate-production-worker.test.ts。初版仍要求runner.directExecution导致后台生命周期/恢复/观测33项中多失败，改为始终直接调用兼容旧结构夹具，33/33通过，生产createRunner仍始终直标记。首轮全量knip报死脚本，删后全量8/8、308项（303pass/5skip/0fail）含Electron开发/打包后台回归。旧外层DelegateHarnessJournal/HarnessRuntime、research/旧故事函数与packages/core/harness仍存。


## Round 25：状态事实修复与旧worker构建防回潮

PROJECT_STATE next_action/产品基线/迁移三处仍停留“仅设计未接生产”，已更新为真实Electron结构化候选/采纳/新建、旧回退worker脚本/资源删除及剩余旧外层runtime/journal/research。background-official-only新增vite/builder禁止旧worker且保留官方DSH runtime/plugins资源的断言（4/4）。verify8/8、309项（304pass/5skip/0fail）通过，状态回执与change严格校验复核。


## Round 26：真实 Electron 多字段预览与修订冲突

确定性smoke stub R35改用独立合法元数据（恢复候选/恢复重试标签/四张不同标题与文案；正文保留DSH-RESUMED-R35）。smoke-dsh-candidate-review-flow（现约75行）在新建草稿后切换title不同的第二候选，选新作并勾选标题/标签/正文/四卡，打开真实prepare卡核对完整新标题、标签、首卡文案、正文；经真实studio:works bilingual-edit并发改标题实现r2，再点击旧确认：要求role=status冲突反馈、确认卡移除、回读r2/并发标题/正文四卡原样。全量verify8/8、309项（304pass/5skip/0fail）含开发/打包Electron一次通过。仍无真实provider/原生CUA/旧外层runtime替换。


## Round 27：候选用量未知透明显示与不估算回归

检查官方DshChatSnapshot只投影phase/session/messages/error/activity/confirmation，无usage；generateWithDsh不从SSE估算。审阅UI新增token输入/输出/总量显示，整体缺省显示“token 用量未报告（不从文本长度估算）”，部分字段则各显值或未报告。真实Electron smoke核对候选usage===undefined并显示未知说明；真实捆绑官方结构化测试也断言即使测试SSE发送usage，候选provenance.usage仍undefined（1/1显式环境）。注意导出的临时runtime env会被后续verify继承，导致旧official测试运行并命中既有工具17 vs9漂移；清除env后标准verify8/8、309项（304pass/5skip/0fail）通过。这只保障不伪造，真实usage采集仍缺。


## Round 28：采集随包官方 token-meter 的真实用量

DshChatService保留本回合session.event，新增turnUsage():仅截取turn/start..turn/end，动态加载随包官方@deepseek-ai/dsh-token-meter/client的deriveTurnTokenUsage，校验安全整数和total-output与uncachedInput一致才返回；缺失/不可证明仍undefined。generateWithDsh在结构化候选校验前查询并写入provenance.usage。红测真实捆绑DSH初为undefined，调试确认传入会话前置事件使官方fold拒绝；按官方契约截取回合段后转绿，返回{inputTokens:2,outputTokens:2,totalTokens:4}。真实Electron smoke确认R34候选usage={3,4,7}、审阅行显示输入3/输出4/总量7。官方服务290行，类型/Lint/标准verify8/8、309项（304pass/5skip/0fail）通过。用量是官方runtime对当前回环模型的精确归并，不等于真实供应商质量评测；字段随候选深冻存储/列出现有路径保留。


## Round 29：采纳后来源审计随同一文档保存

CandidateAdoptionPlan新增accountId/provenance（runtime/modelAlias/usage），digest绑定这些值与全部计划变更；apply在原有字段校验后由appendCandidateAdoptionAudit重算摘要并校验来源，把候选ID、账号、模型、精确/未知用量、planDigest、原→新修订与未自动批准发布载入同一notice并随nextXhs同次save，超12000字符则拒绝不截断。新建草稿notice补account/精确用量。真实Electron回读采纳后文档notice含候选ID/fixture-chat/3-4-7用量，新建notice含账号/模型/精确用量。聚焦16/16，修复伪计划夹具类型，knip收回内部digest导出，bilingual-editions400行，标准verify8/8、309项（304pass/5skip/0fail）。尚无独立审计查询索引或真实供应商评测。


## Round 30：直接runner暂停/撤销不再驱动旧journal投影

BackgroundDelegateService.pause/revoke改为abortOnPause为真时仅自身abort/检查点settle，不再额外调用DelegateHarnessJournal.pauseExisting/cancelExisting实例化旧HarnessRuntime；非直接兼容runner保持旧投射。标准verify8/8、309项（304pass/5skip/0fail）通过，含开发/打包Electron暂停恢复撤销及候选新流程。注意外层执行runBackgroundDelegate仍使用旧runtime完成步骤，此切片只去掉控制动作的旧驱动，Goal②仍未完成。


## Round 31：独立官方直接协调器接管生产执行

新增official-background-runtime.ts（92行）：runOfficialBackgroundDelegate仅用业务检查点、账号隔离、abort、runner及委托状态完成research→draft→completed；done重用不重跑，pending/unknown未知计费阻断除非显式恢复确认取消旧op，保存/runner失败标unknown并停，账号切换停止，结果过期拒写，draft成功后applyResult再complete。BackgroundDelegateService根据runner.directExecution选择新协调器；生产createBackgroundDelegateRunner两种返回均direct，旧runBackgroundDelegate只供非direct兼容夹具。background-delegate仍400行。新测试直接runner完成：38/38后台聚焦含新增1项，检查draft prior为done研究checkpoint、双done、结果投影、旧harness/sessions日志不存在。标准verify8/8、310项（305pass/5skip/0fail）含开发/打包Electron真实后台/暂停恢复撤销/候选采纳新建通过。外层生产执行已不调旧HarnessRuntime；旧兼容执行代码与只读listObserved旧journal、research尚未删除，Goal②未完成。


## Round 32：direct runner只读观测迁到业务检查点

official-background-runtime新增observeOfficialDelegate：从research/draft业务检查点状态与delegate状态派生兼容DelegateHarnessObservation（requeued? no：done=>completed,pending=>running,unknown=>unknown,其他queued；delegate completed/paused/revoked/stopped+unknown=>blocked，其余cancelled/active=>running）。不再为了任务页观测读或写旧harness/sessions。BackgroundDelegateService.listObserved仅在runner.directExecution为真时用业务投影，否则旧journal只读兼容。红测direct完成时原harness undefined，实现后转绿并对两步状态断言；标准verify8/8、310项（305pass/5skip/0fail）通过，真实Electron任务/后台/候选流程保持。旧journal/runtime兼容执行代码与research仍未删除，Goal②未完成。


## Round 33：删除旧HarnessRuntime外层/worker/核心harness，生产单一执行

BackgroundDelegateService彻底移除DelegateHarnessJournal字段、旧runBackgroundDelegate选择及pause/cancel旧投影，只运行runOfficialBackgroundDelegate；观测只用业务投影。删除 apps/desktop/src/main/background-delegate-runtime.ts、background-delegate-session.ts、background-delegate-worker.ts，及整个packages/core/src/harness（runtime/session/worker/sandbox-policy/types/index）；删除旧专属tests background-harness、delegate-runtime-orchestration、harness-host-bridge/runtime/sandbox-worker/session与helpers两夹具。恢复边界保留5项业务提醒/回滚；观测保留2项任务轮询/暂停显示，移除旧日志专属。生命周期暂停用例更新为direct中止语义：迟到draft结果不落盘、draft checkpoint cancelled、resume只重跑draft；10/10通过。tsc/Lint/knip及标准verify8/8、269项（264pass/5skip/0fail）通过，开发/打包Electron全流程通过。源码/配置不再有旧modules引用（仅防回潮测试字面）。research/creatorResearch和旧story引用仍待迁，Goal②未完全结束。


## Round 34：删除闸门与官方未知观测回归

审计creatorResearch/creatorTurn：二者是授权资料/记忆/Wiki/联网检索聚合，不发模型请求；真正旧模型研究循环仍在story-bilingual.ts，后台runner research/draft仅调用聚合。本轮不删可用检索也不冒充清退循环。删除BackgroundDelegateServiceOptions.workerEntry残留；background-official-only新增旧runtime/journal/session/worker及core harness文件不存在、service无双轨字段的静态断言。official-background-runtime测试新增draft抛错：research done，draft检查点unknown，delegate stopped error含结果未知/避免重复扣费，观测blocked且draft unknown/unknown=true，不伪completed。聚焦22/22，标准verify8/8、271项（266pass/5skip/0fail）通过。


## Round 35：旧故事研究循环退出清单

只读盘点：executeBilingualStory仍由studio:works story-bilingual经story-tools生产可达且renderer调用；其内部仍有旧模型/工具循环，非死代码。creatorResearch/creatorTurn为聚合不发模型；parseBilingualEdition/editLocalizedXhsEdition/resolveAttachment属保留业务helper。落盘v02-story-research-exit-plan-20261223.md：账号授权/搜索off/提示注入不授权/严格schema不截断/取消未知计费/兼容UI等不变量，先提纯上下文检索，再以官方DSH结构化协议迁完整双语请求，后删旧循环与专属测试。本轮无产品代码变化，上一固定基线verify8/8、271项（266pass/5skip/0fail）；Goal②未完成。


## Round 36：质量评估器延迟汇总

QualitySummary新增latencyMs：仅汇总显式有限非负duration的samples/missing/mean/max/nearest-rank p95；缺失不填0，全部缺失时指标null；负数仍使该case失败且排除出样本。原五类、usage全组缺失/未知与回环桩不得真实通过保持。6项聚焦、类型/Lint、标准verify8/8、272项（267pass/5skip/0fail）通过。仍是纯评估器，无授权真实provider调用或费用估算。


## Round 37：多轮指代解析纳入硬判定

原follow-up仅查预期工具与结果使用，无法证明代词指向上一轮对象。IntentObservation新增resolvedReference可选显式观察，仅true通过；false/缺省使case失败follow-up-reference-unresolved，仍保留工具与结果断言、不默认成功。新增红绿测试7/7，类型/Lint、标准verify8/8、273项（268pass/5skip/0fail）通过。仍是评分规则，真实多轮模型与真实证据未获得。


## Round 38：失败恢复必须提供调用序列证据

RecoveryObservation新增failedTool与有序toolCalls；除failureObserved/recoveredWithToolResult/未编造成功，还要求首调用等于failedTool且有后续重试调用，缺失报failure-call-evidence-missing或failure-retry-call-missing。8项评估器聚焦与标准verify8/8、274项（269pass/5skip/0fail）通过。尝试原生Computer Use时PAI与宿主资源未找到computer-use技能文档，按门禁不调用cua、不触碰正式数据；该验收仍缺。真实供应商未运行。


## Round 39：可重复质量评分报告CLI

新增scripts/dsh-quality-report.mjs（19行）读取显式观察JSON，调用summarizeQualityRun输出schema=mediadesk-dsh-quality-report/v1、ok/issues/summary的JSON。退出码0仅source=real-provider且五类全部通过；1为规则失败或loopback-stub/issue；2为参数/坏JSON/非数组，stderr解释。tests/dsh-quality-report.test.ts（43行）用临时文件与真实子进程测试三类退出、缺失usage保持null、显式延迟均值/最大/p95。聚焦10/10、类型/Lint、标准verify8/8、276项（271pass/5skip/0fail）通过。CLI不调用provider、不声称认证real-provider标签，未读凭据；真实运行适配仍缺。


## Round 40：拒绝对话必须提供拟议工具调用证据

RejectObservation新增proposedTool与toolCalls，除proposedAction/确认前与拒绝后零写，还要求拟议工具非空且出现在实际调用记录，否则confirmation-action-evidence-missing。更新评估器与报告CLI夹具，新增空提议/空调用/调用不含拟议工具失败测试。评估器+CLI11/11、类型/Lint、标准verify8/8、277项（272pass/5skip/0fail）通过。旧executeBilingualStory研究循环仍在，未作生产变更；真实供应商未运行。


## Round 41：持久审计索引与服务接线

新增StructuredCandidateAuditStore：账号分区structured-candidates/<id>/audit.json（version/events），校验动作（adopted需planDigest；created限定0→1）、安全整数用量、ID/时间/白名单键，深冻返回；同账号串行，相同目标事件幂等，元数据冲突或坏索引拒绝覆盖。采纳成功后写adopted（0? from doc revision/to next/model/runtime/usage/planDigest/at），新建成功或existing幂等补created（0→1）；生产handler同一存储注入两服务。文档notice已保存而审计写失败返回indeterminate提示文档来源仍在、核对审计且不自动重放。审计存储2项红绿+新建服务真实FileStorage断言账号A一行、账号B空；聚焦13项首跑与4项增量均绿、类型/Lint/knip、标准verify8/8、279项（274pass/5skip/0fail）及Electron通过。尚无审计查询IPC/UI列表。


## Round 42：审计只读查询IPC

dsh:adopt-candidate新增op=audit-list，端口auditList不接受任意账号参数；生产从currentCreatorAccountId取当前账号后audit.list，异常/无账号返回空/正常错误。handler聚焦7/7，新增fake测试确认额外accountId被忽略、不触发prepare/confirm；type/Lint/knip通过。首次完整门禁仅因PROJECT_STATE长139行失败，压缩至127行并更新剩余缺口，状态测试2/2后重跑标准verify8/8、280项（275pass/5skip/0fail）通过。尚无审阅UI审计列表/显式修复入口、真实provider或原生CUA走查。


## Round 43：审阅界面展示当前账号审计

StructuredCandidateReview打开/成功刷新时调用audit-list，在.candidate-audit显示adopted/created事件（候选短ID、作品、r旧→新、模型、精确或未报告用量、时间）；读取异常只显示该区告警不阻断候选。真实smoke在下单后断言采纳记录、新建后等待并断言created r0→1且fixture-chat及3/4/7用量。组件158行、smoke90行；type/Lint、标准verify8/8、280项（275pass/5skip/0fail）及开发/打包Electron通过。审计读取失败降级和显式修复入口尚无专门故障测试。


## Round 44：坏审计索引的Electron降级验证

扩展隔离smoke：正常采纳/新建/冲突断言后关闭弹窗，写坏该临时账号audit.json，重开候选审阅。断言审计区role=alert含读取失败/候选仍可使用、候选正文与token3/4/7仍渲染、不误报尚无历史。dataDir随smoke调用传入，仅修改隔离临时目录。类型/Lint及标准verify8/8、280项（275pass/5skip/0fail）开发/打包Electron通过。未新增显式修复入口或自动重建；坏索引保留不覆盖。


## Round 45：审计幂等与键顺序解耦

新增反例：同event字段逆序且usage键total/output/input逆序追加，原按JSON.stringify比较误报冲突。实现canonical固定顺序比较动作/候选/作品/修订/runtime/model/usage三元组/摘要/时间；语义同返回existing且保持1条，内容不同仍拒绝。审计测试3/3、类型/Lint、标准verify8/8、281项（276pass/5skip/0fail）通过。仅规范比较，不自动修复坏索引。


## Round 46：原生Computer Use能力探测与阻塞

加载computer-use技能后仅调用cua.getCapabilities/listApps。permissions accessibility/screenRecording true、sessionInput true，但sessionLocked=true；仅见DeepSeek Harness运行。按规范锁定会话时不进行UI观察或输入，未触碰正式数据。本轮无产品代码变化，未重跑门禁；上一固定基线281项（276pass/5skip/0fail）。旧executeBilingualStory引用8测试/51处且完整双语层级/X契约不能直接套候选schema，未贸改。原生走查需用户解锁桌面后进行。


## Round 47：审计异步加载与账号切换隐私状态

桌面复探仍sessionLocked=true，未发UI输入。审阅组件打开时原未清auditEvents/error，可能瞬间暴露上一账号审计；且首轮空数组渲染“尚无记录”。修为open时清空events/error、auditLoading=true，提示正在核对当前账号审计；Promise finally复位busy/loading；仅成功后渲染当前events，坏索引仍alert。组件159行；type/Lint、标准verify8/8、281项（276pass/5skip/0fail）及成功/坏审计Electron路径通过。尚无延迟IPC控时/账号瞬切的专门时序测试；CUA仍待解锁。


## Round 48：持续外部阻塞复核

只读cua.getCapabilities仍sessionLocked=true（连续R46–48），按computer-use技能未进行窗口观察/输入；真实供应商授权配置仍未获得。保留上一代码基线：标准verify8/8、281项（276pass/5skip/0fail）；本轮无产品代码改动、未重跑完整门禁。旧executeBilingualStory涉及完整四页多图层与独立英文X契约，不能直接由候选schema替代；显式审计修复入口未实现。不标Goal完成或blocked终止，继续等待解锁/授权后做原生CUA与真实模型证据。


## Round 49：损坏审计索引的显式备份重置API

StructuredCandidateAuditStore.backupAndReset（108行）：账号锁内读raw，空返回null，健康v1/events可完整clean则拒绝“无需修复”；坏索引将原字节写唯一audit-backup-<ISO>.json（碰撞后缀）后再写空v1，备份失败不重建，重置后append工作。测试4项含坏原文备份/健康保护/空拒绝误清；IPC audit-reset只转交当前账号且返回备份键、不触确认写。UI尚未接双步修复按钮。handler+存储聚焦10/10、type/Lint、标准verify8/8、283项（278pass/5skip/0fail）通过；CUA仍沿用R48锁定阻塞，未进行新UI操作。


## Round 50：审阅UI双步确认备份重建坏审计

组件新增repairArmed；坏索引alert下先显示“备份并重建审计索引”，点击仅进入确认态并说明只备份不自动恢复，再由“确认备份并重建空索引”调用audit-reset。成功后清告警、消息展示backupKey并refresh；失败回告警。真实Electron坏索引场景验证首点不变坏文件，确认后audit-list返回[]、磁盘索引v1空events、仅一份audit-backup且内容原样{broken、UI显示尚无记录。组件172行、smoke110行；type/Lint、标准verify8/8、283项（278pass/5skip/0fail）及开发/打包Electron通过。原生CUA仍沿用R48锁定阻塞，未操作界面。


## Round 51：桌面锁定复核

只读cua.getCapabilities仍sessionLocked=true，按技能不执行任何UI观察或输入；真实供应商配置仍缺。本轮无产品代码变化、未重跑门禁；保留R50固定基线标准verify8/8、283项（278pass/5skip/0fail），含双步审计修复的真实开发/打包Electron实测。Goal保持active，原生CUA待解锁。


## Round 52：审计索引失败的不确定语义回归

桌面复核仍sessionLocked=true。新增create-service故障测试：真实FileStorage保存后注入audit.append抛错。确认返回indeterminate且消息含文档来源已保留/审计未确认；saves=1、文档notice含候选/账号/模型、grant已消费；旧grant重放conflict；新grant只再次audit.append仍indeterminate，saves仍1、append次数2，作品不重复。聚焦3/3、类型/Lint、标准verify8/8、284项（279pass/5skip/0fail）通过。CUA未发输入。


## Round 53：字段采纳审计追加失败语义

桌面复核仍sessionLocked=true未作UI操作。adoption-service测试注入保存成功后audit.append抛错：confirm=indeterminate含文档来源已保留/索引未确认；saves=1、作品r2/unapproved/正文来自候选、notice含候选与fixture-chat；grant已消费旧重放conflict且saves仍1。聚焦6/6、type/Lint、标准verify8/8、285项（280pass/5skip/0fail）通过。已保存后的新grant是新修订确认，不存在自动补审计重放旧计划。


## Round 54：审计账号格式与权威共享约束统一

桌面复核仍sessionLocked=true无UI动作。审计store原自定账号正则上限128，与creator-account.ts权威CREATOR_ACCOUNT_ID_PATTERN（首字符字母数字，其余字母数字_-，最多64）不一致；此前会接受65–128字符串。改为import共享pattern，workId保留独立128上限并更名WORK_ID，新增65字符拒绝断言。type/Lint、标准verify8/8、285项（280pass/5skip/0fail）通过。


## Round 55：持续锁定与剩余边界

只读cua.getCapabilities仍sessionLocked=true，按技能未进行任何窗口或输入操作；真实供应商配置仍未授权提供。旧executeBilingualStory完整双语/图层/X契约尚待设计官方替代，不以候选schema冒充。本轮无产品代码变化、未重跑完整门禁；固定基线为R54标准verify8/8、285项（280pass/5skip/0fail）。Goal保持active。


## Round 56：旧故事循环替换边界核对

只读executeBilingualStory：保留runStage严格parse/3次修复/checkpoint/resolve、canonical op防迟到、未知计费；替换对象为旧completeWithTools与客户端。官方generateWithDsh固定候选5字段并先建候选信封，不能承载4页layers/X；具体边界追加到story退出规格，本轮无代码变更与重跑，固定基线R54/R55为285项（280pass/5skip/0fail）。


## Round 57：锁定复核与停止无价值堆叠

只读cua.getCapabilities仍sessionLocked=true；未调用窗口/截图/输入。真实供应商配置仍缺，旧故事完整schema替代尚待实现，不用候选入口冒充。本轮无代码变化、未重跑，固定代码基线沿用R54标准verify8/8、285项（280pass/5skip/0fail）。不标Goal完成。


## Round 58：抽出故事完整严格schema，为官方适配器保留单一校验

新增story-edition-schema.ts（118行），从story-bilingual.ts无损移出CJK_RE/extractJson/asRecord/parseXhsEdition/parseXEdition；旧故事通过import复用（parseBilingualEdition仍调用同一extract/parse），不复制校验、不改URL/内容/审批。story-bilingual从399→284行；新模块export供未来官方完整输出适配器直接用，旧completeWithTools仍留待替换。8个故事相关测试43项（42pass/1skip）、type/Lint/knip、标准verify8/8、285项（280pass/5skip/0fail）及开发/打包Electron通过。未做CUA操作，锁定状态沿用R57。


## Round 59：锁定复核与不建空适配器

只读cua仍sessionLocked=true，无UI操作。R58严格schema已抽共用，但尚未接官方DSH；不能仅凭抽取或测试替身声称故事循环迁移。真实供应商配置仍缺，本轮无代码变化未重跑，固定基线R58标准verify8/8、285项（280pass/5skip/0fail）。


## Round 60：故事官方配置注入点核对

只读electron-shell/story-runtime：officialDraft由已解析DSH路径、activeLlm、activeSecret构建并供后台runner；story-runtime仍调用executeBilingualStory。完整故事迁移需要新的strict edition会话/修复/结算，现有generateWithDsh硬编码候选不可用；未加未接线选项或破坏现有故事。CUA只读仍sessionLocked=true。无代码变化未重跑，固定基线R58标准verify8/8、285项（280pass/5skip/0fail）。


## Round 61：官方完整故事严格协议模块（未接生产）

新增official-story-edition.ts（49行）：OfficialStoryEditionSession仅send/snapshot/shutdown；generateOfficialStoryEdition两阶段XHS/X，提示明示资料仅资料/不调用工具/不发布/不截断，严格复用parseXhsEdition/parseXEdition，每阶段最多3次结构修复，发送前后检查abort。无模型客户端、无密钥、无持久化/批准。tests/official-story-edition.test.ts（38行）用holdout完整4页图层验证成功2次调用/无旧research强制、坏JSON同阶段修复后成功、三次失败拒绝、预取消0调用。首次因测试type-only导入失败已修正；聚焦3/3、type/Lint/knip、标准verify8/8、288项（283pass/5skip/0fail）及Electron通过。尚未创建/驱动官方会话、未接checkpoint保存，旧completeWithTools仍在。


## Round 62：官方故事会话工厂适配层

official-story-edition.ts新增openOfficialStoryEditionSession(config:DshStoryConfig)：调用现有createConfiguredDshChat，runtimeKey=story-edition-<uuid>、onSnapshot空，返回send/snapshot/shutdown最小接口；无有效配置/密钥create返回null则显式拒绝且不回退。新增测试缺失密钥拒绝，协议聚焦4/4、type/Lint/knip与标准verify8/8、289项（284pass/5skip/0fail）通过。未真实启动会话驱动故事，未接checkpoint/保存/生产路径；旧循环仍在。


## Round 63：官方故事后端生产接线评审

核对DesktopIpcDependencies/electron-shell/story-runtime注入点：officialDraft仅内存、不下放renderer，可追加可选officialStory，但新协议尚未真实会话、checkpoint结算及打包验证；直接默认会改变旧故事保存/未知计费语义，故本轮没有强切或新增半接线。CUA只读仍sessionLocked=true。无代码变化未重跑，沿用R62固定基线verify8/8、289项（284pass/5skip/0fail）。


## Round 64：真实捆绑DSH驱动官方故事双阶段协议

新增dsh-official-story-edition.test.ts（显式env门控）：隔离temp+loopback模型，真实随包Node/DSH，经openOfficialStoryEditionSession创建，两阶段回环返回holdout完整4页图层与英文X；断言2请求、edition.r1/unverified、每页>=8层、X无汉字，finally shutdown。初次红DSH_CHAT_BUSY：工厂send发送后立即返回，第二轮早于idle；修工厂send等待service.whenIdle(120s)，不加绕busy。修正测试命令路径后显式实测1/1通过。干净verify8/8、290项（284pass/6skip/0fail，新增真实env门控算skip）；type/Lint/knip通过。仍是回环模型协议证据，非真实供应商质量；尚未接story checkpoint/保存/生产。


## Round 65：锁定复核

只读cua仍sessionLocked=true，无UI操作。R64真实随包官方DSH+回环模型两阶段严格协议通过，但非真实供应商/未接生产checkpoint。本轮无代码变化未重跑；固定基线标准verify8/8、290项（284pass/6skip/0fail）。


## Round 66：锁定复核

只读cua仍sessionLocked=true，无UI操作。官方故事适配仅完成严格协议/真实随包DSH回环集成；未接生产checkpoint/save，真实供应商未运行。本轮无代码变化未重跑，固定基线stay verify8/8、290项（284pass/6skip/0fail）。


## Round 67：持续锁定

只读cua仍sessionLocked=true，未执行UI。官方故事生产接入仍缺checkpoint/取消清理/打包验证，不强切默认；真实供应商配置未获得。本轮无代码变化未重跑，固定基线R64 verify8/8、290项（284pass/6skip/0fail）。


## Round 68：持续锁定

只读cua仍sessionLocked=true，无UI动作。官方故事适配仅有严格协议/回环官方内核证据，生产checkpoint与保存未接，真实供应商配置仍缺。本轮无代码变化未重跑，固定基线R64 verify8/8、290项（284pass/6skip/0fail）。


## Round 69：官方故事协议失败/取消资源清理

generateOfficialStoryEdition外层try/finally总是await session.shutdown().catch，成功/三次结构失败/预取消均关闭一次；fake计数3场景与既有5项协议测试通过，显式真实随包DSH+回环模型集成仍1/1。官方故事模块64行、测试51行；type/Lint/knip、标准verify8/8、291项（285pass/6skip/0fail）通过。仍未接生产checkpoint/save，CUA沿用R68锁定未新探测。


## Round 70：持续锁定

只读cua仍sessionLocked=true，无UI动作。官方故事协议/资源关闭/真实随包DSH回环集成已完成，但生产checkpoint/save接线未成，真实供应商外部证据仍缺。本轮无代码变化未重跑，固定基线R69 verify8/8、291项（285pass/6skip/0fail）。


## Round 71：持续锁定

只读cua仍sessionLocked=true，无UI动作；真实供应商配置与故事生产checkpoint接线未备。本轮无代码变化未重跑，固定基线R69 verify8/8、291项（285pass/6skip/0fail）。不标Goal完成。


## Round 72：状态frontmatter对账

核对未勾任务与当前事实：ADC审计查询/UI/坏索引双步备份修复均已有代码与Electron证据，next_action却仍列“显式审计修复”为剩余，已修正为官方故事生产checkpoint/保存与旧循环、授权真实provider评测、锁定CUA、最终交付。原生CUA任务仍待解锁。本轮仅状态更正，无代码变化未重跑；固定基线R69 verify8/8、291项（285pass/6skip/0fail）。


## Round 73：官方故事分支opt-in原型接线

DesktopIpcDependencies加可选officialStory（仅内存）。electron-shell仅在MEDIADESK_DSH_OFFICIAL_STORY=1且officialDraft非空时注入。executeBilingualStory在既有授权上下文/baseText后检测deps.officialStory：canonical beginOperation后openOfficialStoryEditionSession→generateOfficialStoryEdition→检查abort→resolve，finally shutdown，结果以旧BilingualSuccess版式返回；外层DISCARD/取消/unknown catch沿用。默认未注入时旧路径不变；注意旧client仍在该分支前构造但不会调用，需行为切片验证后清理。story-bilingual305行，type/Lint/knip及去env完整verify8/8、291项（285pass/6skip/0fail）通过；尚无opt-in官方分支checkpoint/失败/保存行为测试，未默认启用。


## Round 74：官方故事opt-in分支计费边界修正

代码复审发现新分支在openOfficialStoryEditionSession前beginOperation；若会话未打开模型未调用，外层因pending误判unknown并阻断。调整为先open+abort检查成功再beginOperation/setModel(true)。type/Lint、去三官方env的默认verify8/8、291项（285pass/6skip/0fail）通过。该opt-in分支仍无行为测试/未默认启用，旧循环仍是生产默认。


## Round 75：锁定复核

只读cua仍sessionLocked=true，无UI动作。官opt-in故事分支行为测试、真实供应商配置和原生走查仍缺。本轮无代码变化未重跑，固定基线R74默认verify8/8、291项（285pass/6skip/0fail）。


## Round 76：官方故事分支前移到旧客户端构造前

将sourceBlock/baseText/trace与deps.officialStory分支整体前移到settings/llm/createOpenAiCompatibleClient/executeTool之前；官方启用时直接生成或失败返回，不再构造任何旧llm客户端/配置/工具闭包。旧路径默认行为不变。story-bilingual仍305行；type/Lint/knip、去三env的默认verify8/8、291项（285pass/6skip/0fail）通过。opt-in分支行为级checkpoint/取消/保存测试仍缺，未默认启用。


## Round 77：锁定与opt-in行为测试边界

只读cua仍sessionLocked=true无UI。现有story测试为IPC mock，无法直接覆盖executeBilingualStory opt-in；需独立隔离依赖夹具后再做checkpoint/取消/保存行为测试，不用静态断言冒充。本轮无代码变化未重跑，固定基线R76默认verify8/8、291项（285pass/6skip/0fail）。


## Round 78：官方故事checkpoint协调器行为红绿并接线

新增official-story-checkpoint.ts（43行）：runOfficialStoryChecked封装open→abort检查→beginOperation→setOperation→setModel(true)→生成→setModel(false)→resolve→onDone，finally shutdown；可注入open/generate测试。story-bilingual inline分支改调用协调器，setOperation同步外层op供catch。测试：open失败零checkpoint/models且无shutdown；成功models=[true,false]/cp done/onDone1/shutdown1；生成网络异常保持pending、models=[true]、shutdown1，交外层unknown。聚焦6/6、type/Lint/knip、去三env默认verify8/8、292项（286pass/6skip/0fail）通过。分支仍opt-in未接打包烟测或真实provider；旧路径默认仍存在。


## Round 79：opt-in官方故事Electron冒烟红测与测试桩扩展

扩展scripts/smoke-bilingual.mjs（298行）：回环模型服务识别官方严格提示，返回SSE完整holdout XHS/英文X（usage2/2/4），仅显式MEDIADESK_DSH_OFFICIAL_STORY=1要求officialStoryPrompts恰2；因launchSmoke白名单且官方配置启动时捕获，opt-in先配置隔离vault后带Node/Entry/Story env重启。发现：首次绿灯actual count0其实是旧循环未启用新env；传env但配置在后仍0；预配置重启后进入新路径，不再立即断言count0而最终.waitForSelector('.stage-xhs .paper img') 30s超时，具体错误未定位。标准无env旧路径真实Electron冒烟仍通过；Lint通过、官方协议协调聚焦6/6通过。未重跑完整verify，固定代码基线R78 verify8/8、292项（286pass/6skip/0fail）。opt-in Electron不计验收，不切默认。


## Round 80：opt-in故事Electron诊断与延迟官方配置解析

冒烟finally在显式opt-in打印计数/聊天请求/页错。实测仍officialStoryPrompts=0、chatCalls=6、pageErrors/consoleErrors=[]、成品等待30s超时。判断启动快照过早；story-tools在env1且无deps.officialStory时动态读取Electron app.isPackaged/resourcesPath、解析DSH paths、vault active provider/secret并内存注入，无有效项不注入。首次TS引用dataDir修正为deps.dataDir。重建后冒烟仍0/6，说明smoke仅llm:set-config未形成可解析的激活vault provider；未猜改凭据。Lint/knip、完整默认verify8/8、292项（286pass/6skip/0fail）通过；opt-in Electron仍红不计验收，默认仍旧路径。


## Round 81：opt-in故事诊断与禁止静默旧回退

读取syncLegacySetConfigToProviders确认llm:set-config本应activate vault provider；冒烟诊断加只读dsh:chat status得dshAvailable=true但仍officialStoryPrompts=0/chatCalls=6/页错空。为消除错误回退，story-tools在env opt-in且延迟解析仍无有效官方配置时立即返回“官方DSH故事运行时尚未配置…未回退旧模型”，不再调用旧循环。重建后真实Electron冒烟仍提示0/旧请求6/30s成品超时，说明该自然语言冒烟未按预期进入story-tools opt-in分支或被其他路径处理，根因待定位。Lint/knip、默认（无三env）完整verify8/8、292项（286pass/6skip/0fail）通过；未切换默认。


## Round 82：定位自然语言代理并新增专用官方故事 Electron 冒烟

requestKinds实测六次皆tools，故旧smoke-bilingual自然语言请求在opt-in下由DSH代理接管并尝试story_generate，未走story-tools新分支，不能作新分支验收。新增scripts/smoke-official-story-branch.mjs（40行）：预配置隔离vault后重启带官方env的真实开发Electron，直接经studio:works op story-bilingual触发延迟解析→官方分支；回环SSE两阶段严格JSON(usage2/2/4)。实测RC0：恰2提示、四页图层、edition xhs/x revision1、保存bilingual-save后bilingual-load作品r1批准非approved。未经过自然语言UI、未跑打包新分支、模型为回环桩；Lint/差异与LOC通过，未重跑全量（R81默认verify固定绿）。旧smoke-bilingual保留旧路径回归与opt-in诊断红测，不作新分支证据。


## Round 83：专用官方故事分支通过未签名打包 Electron

检测release/mac-arm64/MediaDesk.app旧于改动，运行npm run dist:dir（identity=null、仅仓库release）重建23:42未签名打包产物；MEDIADESK_PACKAGED_BIN指向该Contents/MacOS/MediaDesk，显式story env+隔离临时home/data/user运行smoke-official-story-branch.mjs。RC0：恰2严格官方提示、四页图层/英文X r1、bilingual-save并bilingual-load未批准。回环模型，未验取消/未知真实打包流程，未动正式/Applications。


## Round 84：官方故事在途取消监听与单次关闭

official-story-edition.ts（68行）在协议入口监听signal abort，close共享Promise：abort立即shutdown断开在途等待，finally移除监听并复用同Promise防重复。新增fake在途send永不resolve、abort时shutdown拒绝transport测试：仅shutdown1、无半成品。聚焦7/7、type/Lint/knip、去三官方env完整verify8/8、293项（287pass/6skip/0fail）通过；未签名dist:dir重建及专用打包冒烟成功路径再次通过。真实Electron在途取消/未知计费流程未实测。


## Round 85：真实Electron/未签名打包在途取消验收

扩展smoke-official-story-branch.mjs（54行）场景cancel：回环模型收到首阶段请求不回复，页面并行invoke story-bilingual与story-stop；开发Electron与R84重建未签名macos包均RC0：pending outcome ok=false且消息“已停止”，bilingual-list长度0。实际验证packaged shutdown断开未响应请求，不止fake；模型仍回环，未知计费传输异常真流程未测。Lint/差异通过，未改产品源码未重跑全量（R84固定verify8/8、293项287pass/6skip/0fail）。


## Round 86：新官方故事分支真实Electron未知计费验收

专用smoke-official-story-branch.mjs（64行）增unknown场景：回环模型请求返HTTP500，开发及未签名打包Electron均通过：首次story-bilingual fail code=CONFIRM_RETRY_REQUIRED（上游失败可能计费）；未携带确认的新请求不发更多模型提示、仍required；bilingual-list零作品。验证真实DSH错误经协议abort清理/协调器pending与在途→外层unknown→story-tools确认，不自动重放。回环模型，不替代真实provider质量/费用；Lint/差异通过，无产品源码变化未重跑全量（R84固定verify8/8、293项287pass/6skip/0fail）。


## Round 87：旧研究循环退出引用盘点与锁定

completeWithTools全仓仅3文件匹配：briefing-engine.ts定义、story-bilingual.ts旧路径调用/导入、deepseek-integration.test.ts直接测试；新opt-in分支在构造前返回。删除需同步迁移deepseek-integration及依赖设置llmClient的故事/Electron回归，并完成默认切换；本轮仅盘点不删。CUA只读仍sessionLocked=true无UI。无源码变化未重跑，固定基线R84 verify8/8、293项（287pass/6skip/0fail）；R85–86专用开发/打包取消/unknown脚本通过。


## Round 88：锁定复核

只读cua仍sessionLocked=true无UI操作。旧循环退出及默认切换需迁移现有故事测试后整批完成，未删弱；真实供应商授权仍缺。本轮无代码变化未重跑，固定基线R84 verify8/8、293项（287pass/6skip/0fail），R85–86专项开发/打包成功/保存/取消/unknown确认通过（回环模型）。


## Round 89：默认切换前置评估

默认官方故事不能仅改env判断：完整门禁仍含llmClient/旧模型夹具故事测试，且真实验收需迁移这些行为到新协议后再切默认/删旧循环。未获真实供应商配置/解锁，本轮无代码变化未重跑；固定基线R84 verify8/8、293项（287pass/6skip/0fail），R85–86开发/打包opt-in成功/取消/unknown通过。


## Round 90：持续锁定

只读cua仍sessionLocked=true无UI操作；真实供应商配置、故事测试迁移/默认切换尚缺。无代码变化未重跑，固定基线R84 verify8/8、293项（287pass/6skip/0fail）；专项开发/未签名打包opt-in成功/保存/取消/unknown确认（回环模型）沿用R85–86证据。


## Round 91：持续锁定

只读cua仍sessionLocked=true无UI操作。本地剩余为旧故事测试/默认路径整批迁移后删循环；真实供应商配置未授权。本轮无代码变化未重跑，固定基线R84 verify8/8、293项（287pass/6skip/0fail）；专项开发/未签名打包opt-in成功保存取消unknown证据沿用R85–86。


## Round 92：默认启用红测、定位回归并回退

尝试Electron激活provider默认官方（无provider纯夹具保留）。type/Lint/build通过，去STORY env的专用Electron冒烟成功两阶段保存；但完整去官方env verify虽293项287pass/6skip/0fail，Electron smoke page.waitForSelector 30s超时失败。证明默认启用影响旧自然语言交互回归，未达迁移条件；按红绿纪律恢复显式opt-in+fail-closed，重建dist并完整verify8/8、293项绿。保留红测结论，未弱测或留破默认。


## Round 93：持续锁定与红测回退保持

只读cua仍sessionLocked=true无UI；默认启用实验红测后已回退opt-in且R92重建/完整去env verify恢复8/8、293项（287pass/6skip/0fail）。真实供应商配置仍缺，旧自然语言迁移待做。本轮无代码变化未重跑。


## Round 94：持续锁定

只读cua仍sessionLocked=true无UI操作；真实供应商授权、旧自然语言迁移/默认切换仍未完成。本轮无代码变化未重跑，固定R92 verify8/8、293项（287pass/6skip/0fail）。


## Round 95：维持回退后基线

默认切换仍被完整旧Electron自然语言回归红测阻止；本轮无新代码/新证据，未重跑全量。固定R92 verify8/8、293项（287pass/6skip/0fail）；真实供应商授权与桌面解锁仍缺。


## Round 97：持续锁定

只读cua仍sessionLocked=true无UI；真实供应商授权/旧自然语言迁移默认切换仍缺。本轮无代码变化未重跑，固定基线R92 verify8/8、293项（287pass/6skip/0fail）。


## Round 98：默认切换红测入口定位

读smoke-e2e.sh确认[7/8]实跑smoke-bilingual.mjs。官方路由默认可用时，自然语言用户输入由官方DSH代理接管，工具列表不含可生成完整双语的业务入口（请求分类全tools/桩旧story_generate导致超时）；仅直接受信story-bilingual IPC可用不足以让UI输入走到新分支。需新增并验收官方插件故事入口/原UI迁移后默认切；不是放宽冒烟。本轮无代码变化未重跑，沿用R92回退全绿基线。


## Round 99：官方业务插件故事入口盘点

只读dsh插件的工具清单与smoke-dsh-chat断言：共17工具(delegate_create/pause/resume/revoke、delegates_list、schedule_list、task_cancel_request、work_approve_request、work_cards_list、work_edit_*五字段、work_import_delegate_request、work_reorder_request、works_list_recent)，无story/edition生成。实现需新插件tool schema+host bridge endpoint+主进程权限/现有严格handler/checkpoint/UI确认保存接线；本轮不伪造工具或绕代理。无代码变化未重跑；R92回退默认绿基线保持。


## Round 101：锁定与完成边界复核

只读cua仍sessionLocked=true无UI。目标未达完成：官方插件故事入口/默认切换旧循环退役、授权真实供应商评测、安装交付仍缺。无代码变化未重跑；固定R92回退默认verify8/8、293项（287pass/6skip/0fail）。


## Round 102：等待外部条件与下一工程切片

未获新供应商授权/桌面解锁；本地下一实质切片为官方插件严格故事工具及UI迁移。无代码变化未重跑，维持R92回退后verify8/8、293项（287pass/6skip/0fail）。不重复空验证或标完成。


## Round 104：状态保持

无新授权配置/桌面解锁/产品代码变化；下一实质切片仍为官方插件故事工具与旧UI循环迁移。未重跑，固定R92回退默认基线verify8/8、293项（287pass/6skip/0fail）。


## Round 110：原生 Computer Use 解锁并走查打包审阅空态

- cua.getCapabilities：sessionLocked=false；accessibility/screenRecording/systemInput true。受控方式以干净隔离HOME/MEDIADESK_DATA_DIR/MEDIADESK_E2E+临时vault口令启动仓库未签名release/mac-arm64/MediaDesk.app（PID51588），不触碰正式安装版。CUA读取真实窗口AX+截图；native invoke“审阅候选”打开AXApplicationDialog“后台候选审阅”，显示无已完成候选/当前账号尚无采纳或新建审计记录；无旧账号泄露或伪候选。截图保存docs/factory/runs/evidence/cua-native-candidate-review-empty-20261224.webp（177KB）。
- 仅空态走查；未验原生候选采纳/新建/坏索引修复/冲突交互。原生invoke关闭对话确认detach，pressKey Cmd+Q退出PID，临时目录清理；未提交未推送。


## Round 111：解锁保持与富候选原生夹具前置

只读cua sessionLocked=false/systemInput=true，运行应用无MediaDesk残留。R110原生空态证据固定；富候选/采纳/新建/冲突原生走查需先构建隔离数据夹具，真实供应商配置仍缺。无代码变化未重跑；默认基线293项（287pass/6skip/0fail）/8步。


## Round 112：隔离富候选原生审阅展示

使用生产createCreatorAccount/FileStorage/StructuredCandidateStore向/tmp隔离数据写一个fixture-chat官方候选（用量11/17/28），干净env启动仓库未签名打包PID53237；CUA只读后需activate获得WebArea。native invoke审阅打开对话框，AX+截图证实标题、正文、标签、四卡逐字文案、official-dsh/fixture-chat/输入11输出17总28、四字段checkbox及新建草稿按钮真实可见。证据docs/factory/runs/evidence/cua-native-candidate-review-rich-20261224.webp（273KB）。native invoke新建按钮后对话关闭，但隔离data仅accounts/candidate/index/DB，无作品或审计；未捕获确认预览，不把点击算新建/采纳完成。原生Cmd+Q退出、无进程；临时目录删除，正式数据未触。无源码变化未重跑；默认293项基线不动。


## Round 113：原生走查发现并修复两处新建确认缺陷

1) 原生点“从候选新建”后遮罩 onClick 接收内部冒泡立即setOpen(false)，确认预览消失。修复backdrop仅event.target===event.currentTarget且!busy时关闭；未签名dist:dir重建后原生AX与截图证实确认区保持打开。2) 原生确认返回Invalid payload：create-prepare主进程返回{status,confirmation:{actionId,...}}，渲染层错误把外层result当confirmation导致发送undefined。修复读取result.confirmation并补全state字段；重建未签名包后原生点击确认，真实AX显示已新建未批准草稿当前修订r1，目标下拉出现“r1·未批准”，截图docs/factory/runs/evidence/cua-native-created-draft-r1-20261224.webp（285KB）。隔离持久edition.json确认标题正确且r1未批准。created审计文件未观测到，不声称原生审计持久通过。Cmd+Q退出清理。类型/Lint/打包通过；修复后完整去env verify8/8、293项（287pass/6skip/0fail）全绿。原生发现的UI确认缺陷未被既有Playwright冒烟捕获，后续宜补自动化回归。


## Round 114：候选Electron冒烟纳入默认门禁

缺口原因定位：既有scripts/smoke-dsh-candidate-review-flow.mjs覆盖新建确认预览/确认/审计，但未由smoke-e2e.sh默认调用，故R113两缺陷未被完整verify捕获。复核修复后单跑通过；将其追加到smoke-e2e.sh默认E2E（110行脚本不扩），随后去三官方env完整verify8/8、293项（287pass/6skip/0fail）绿，并打印Candidate review步骤。该门禁锁定新建确认IPC形状/创建r1/审计；原生遮罩冒泡特有时序仍以R113原生证据为界，不称有专门组件单测。


## Round 115：边界保持

R114后候选新建确认形状/r1/审计已在默认Electron门禁；剩官方插件故事入口/默认迁移、原生字段采纳/冲突/坏索引修复、真实供应商和交付。无代码变化未重跑，固定verify8/8、293项（287pass/6skip/0fail）。


## Round 116：状态保持

无新代码或验证：原生新建r1已测，created审计独立持久/字段采纳/冲突及官方插件默认迁移、真实供应商、正式交付仍缺。固定基线R114 verify8/8、293项（287pass/6skip/0fail）。


## Round 129：created 审计独立原生持久证据

恢复Goal上限160后，全新隔离账号/候选/未签名打包，原生确认新建成功r1未批准（截图cua-native-created-audit-r1-20261224.webp，285KB）。先前查找audit.json文件误判，实际生产deps.storage为SqliteStorageDriver：直接查询隔离mediadesk.db storage表，structured-candidates/<acct>/audit.json值version1/events含action created、候选b5a…、作品4127751419883-cbe27f、r0→r1、official-dsh、fixture-chat、精确用量11/17/28及时间。磁盘edition.json确认xhs/x revision1 approval unapproved。原生Cmd+Q退出并清理，无正式数据接触。无源码变化未重跑；R114固定verify8/8、293项全绿。


## Round 130：剩余验收面

R129已补原生created审计独立SQLite证据。下一原生切片为已有作品的字段采纳diff/未选字段保持/修订批准重置及冲突坏索引恢复；真实供应商授权仍缺。无代码变化未重跑，固定R114 verify8/8、293项（287pass/6skip/0fail）。


## Round 131（新Goal B-1）：原生字段级采纳白屏根因修复与真实门禁恢复

隔离夹具：生产createDraftDocumentFromCandidate/saveBilingualDocument种已批准r1旧作品（标题/四卡/旧正文/旧标签），候选仅新正文/标签/部分卡，目标账号独立。原生打包审阅取消标题与四卡、保留正文+标签，点击“生成精确确认预览”后稳定白屏（进程存活无stderr）。源码确认prepare返回{status,confirmation:{actionId,kind,expiresAt,plan}}，组件误把外层结果当AdoptionConfirmation，渲染confirmation.plan.changes崩。修复读取result.confirmation；类型/Lint/未签名dist:dir重建通过。同一隔离数据原生复验：AX精确显示r1→r2、批准重置未批准、不发布，仅正文和话题标签两项diff；截图为resolve前预确认状态后滚动取得的真实预览[cua-native-field-adoption-preview-r1-r2-20261224.webp]。原生滚动后确认成功，界面“已采纳到作品草稿，当前修订r2，仍未批准，不会发布”及adopted审计；截图[cua-native-field-adoption-applied-r2-20261224.webp]。磁盘edition.json：标题保持不动的旧标题、四卡旧值保持、正文新、标签新、xhs r2/unapproved、X r1/unapproved。生产SQLite storage读取audit：action adopted、candidate、work、r1→r2、official-dsh、fixture-chat、usage12/19/31、planDigest、at；原生Cmd+Q退出并清理临时夹具。

纠正R114假覆盖：node直接执行只导出的smoke-dsh-candidate-review-flow.mjs是空操作；默认smoke-e2e追加的步骤并未测试。R131改为调用真正主入口smoke-dsh-chat.mjs并仅对该步骤显式传随包官方Node/Entry。长期未跑的主入口依次暴露陈旧测试假设：bilingual-edit缺id、仍用旧文档title编辑（现行需manual/cardId卡片级）、坏索引仍写FS audit.json而生产storage已SQLite、损坏后断言错用旧candidate而非当前different；逐项按真实合同修正，不放宽产品校验。修复后单独完整真实Electron官方DSH流程通过（字段采纳/并发冲突防重放/坏索引两步恢复/新建/后台委托等）；去三官方env完整verify8/8、293项（287pass/6skip/0fail）通过且真实步骤有输出。类型/Lint/重建通过。未提交未推送，正式安装版/数据未触。


## Round 132（最小官方 Cordis 工具链）：story_generate 自然语言到候选审阅

方向收敛：参考固定提交 LobsterAI 的官方 runtime + Cordis插件 + ctx.tools.register(defineTool) 路线，停止扩写自研编排。复用现有官方插件mediadesk-business与generateWithDsh，仅新增最薄接线：插件注册story_generate({goal})，官方受信桥POST /v1/story/generate做goal trim与1–500字边界校验，并通过runtime选项调用主进程createDshStoryTool。该工厂校验当前账号，复用generateWithDsh({structured})调用官方隔离会话生成严格title/body/tags/四卡，使用官方turnUsage及StructuredCandidateStore保存；只返回candidate_saved/candidateId/title/reviewRequired，不保存作品、不批准、不发布。桥未注入回调保持404，坏goal400；调用超时抬到150s以容纳官方生成。无新调度器、数据库或模型循环；electron-shell保持400行上限，工具端364行。

红绿证据：新增桥测试先404红，接线路由后绿；全套默认verify8/8。真实开发Electron完整smoke的loopback模型在自然语言STORY_GENERATE_R132后选择story_generate，嵌套官方故事会话仅收到清洗后目标“雨夜摄影的三步练习”并返回四卡JSON，父会话收到candidate_saved后回复；断言候选数+1、payload title后台候选/body STORY_GENERATE_R132/tags/四卡、provenance official-dsh/fixture-chat/usage3-4-7，作品列表完全不变，打开审阅可见来源/精确用量/文案且无确认。未签名dist:dir同一完整流程通过。调试中404为旧dist-electron未重建；挂起为测试模型桩只匹配父标记未匹配清洗后的目标，修测试匹配后真实绿，不属产品失败。完整默认verify：294 tests/288 pass/6 skip/0 fail，所有官方runtime测试由真实smoke主入口执行。旧completeWithTools/research删除留作下一轮；真实供应商未调用，未提交未推送。


## Round 133：删除旧故事循环并切换默认官方路径

生产删除：`core/briefing-engine.ts` 从274行旧 OpenAI 兼容请求/工具循环缩为13行，仅 re-export 共享 `BriefingConfigError`、`BriefingUpstreamError`、`MissingApiKeyError` 与 LLM 类型；删除 `completeWithTools`、`createOpenAiCompatibleClient`、ToolCapableClient、tool_calls 解析、chat/completions 请求及全部提示/客户端实现。`main/story-bilingual.ts` 删去研究提示/工具定义、`creatorResearch`、旧 `runStage`、`completeWithTools` 整支，仅保留纯 schema 解析、附件/本地编辑 helper 与官方路径；`deps.officialStory` 缺失明确失败不回退，默认直接 `runOfficialStoryChecked`，验证/取消仍按原 checkpoint 结算。`main/story-tools.ts` 移除 `MEDIADESK_DSH_OFFICIAL_STORY` opt-in，未注入时默认解析随包 runtime 与当前激活 provider/secret；`electron-shell.ts` 删除启动环境开关注入并保持低于400行。`official-story-checkpoint` 仅新增供 deps 使用的可选 open/generate 类型 seam，生产缺省仍真实官方会话。

测试与 E2E 迁移：`deepseek-integration.test.ts` 从496行删/迁为256行，保留 loadDeepSeekLocalConfig、生产不自动加载、search off/private/offline 零模型调用及 localized XHS 隔离编辑；新增官方路径来源/无旧 chat、取消关会话、网络失败 unknown 阻断、确认后一次 XHS+一次英文请求。`story-checkpoint-recovery.test.ts` 两场景改用 `tests/helpers/official-story-fixture.ts`，保留真实 SQLite 跨重启 unknown、确认前零 open/generate、确认后生成、stop 后 cancelled 持久化与新会话成功；`background-official-only` 增加旧符号/opt-in 不能回流断言。真实 Electron：`smoke-app.mjs` 对隔离 env 显式透传仓库随包 Node/Entry 测试路径，`smoke-e2e.sh` 统一导出；`smoke-story`/`smoke-bilingual`/`smoke-continuity` 模型桩按最新故事指令返回官方严格 XHS/X SSE（旧按整段 transcript 会重发 XHS）；`smoke-recovery` 收敛为可信 IPC + SIGKILL 的真实 Electron/SQLite 恢复验证（首稿、在途亡后原稿不变、unknown 阻断、确认生成保存第二稿），旧模型驱动多查询断言按确定性 `creatorTurn` 单查询事实更新，旧工作台编辑/核对/保存仍保留。E2E 桩是回环证据，不代表真实供应商质量。

最终证据：类型/Lint/格式通过；`env -u MEDIADESK_DSH_OFFICIAL_NODE -u MEDIADESK_DSH_OFFICIAL_ENTRY -u MEDIADESK_DSH_OFFICIAL_STORY ./scripts/verify.sh` 返回0：8/8阶段、293 tests/288 pass/5 explicit skip/0 fail，build及全部真实Electron smoke通过。`pai-state-check --repo .` STATE_OK；`pai-change validate v02-candidate-completion --strict --json`通过。未提交、未推送，未接触正式 `/Applications/MediaDesk.app` 或真实账号/供应商。

打包复验：`npm run dist:dir`（identity=null）成功；对 `release/mac-arm64/MediaDesk.app` 不设官方 env 运行 `MEDIADESK_PACKAGED_BIN=... node scripts/smoke-dsh-chat.mjs` 返回0，官方后台草稿请求6、旧 runner 请求0，业务工具审批、暂停/恢复/撤销、任务取消、重排、故事候选审阅全通过。
