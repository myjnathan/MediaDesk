# Tasks

Spec 先冻结可观察行为，再按依赖逐片红绿；未完成项不以文档、回环或旧提交绿灯冒充完成。

## A. 授权、基线与规格

- [x] 0.1 核对 `main@3d13ede`、安装版 0.1.130、正式实机绘图/四段候选与用量证据、现有变更冲突。
- [x] 0.2 盘点参考：LobsterAI 固定清单仅主进程适配无渲染源码；DSH 0.3.0-rc.4 随包完整 Web 前端及客户端扩展源码。
- [x] 0.3 空 HOME/无凭据隔离启动 `dsh --profile web --no-open --port 0`：随机 loopback、token 交换 cookie、根 200、SIGTERM 清理；不读正式 Vault。
- [x] 0.4 写 proposal/design/三个 delta spec/WBS/验收矩阵；明确取代旧“不得使用官方整页 UI”边界。
- [x] 0.5 `pai-change validate --strict v03-official-workbench-parity` 通过并记录状态；后续若范围改变先改规格。

## B. 输出完整性（不依赖工作台大改，可先交付）

- [x] 1.1 先红：`draft`/`abstain` 判别联合严格解析，未知 status、额外字段、占位文本、空/超限卡片拒绝；旧候选兼容。
- [x] 1.2 实现 `CandidateGenerationResultV1` 纯校验与错误码，保留现有四页领域约束；无外部调用（5 项纯测试红转绿）。
- [x] 1.3 接入 `generateWithDsh`：creative 无附件只接受合法 draft，abstain/坏结构不落候选、错误原因可读；grounded 缺资料 abstain 不计成功候选（官方进程 9/9：修复/缓存累计/abstain零保存）。
- [x] 1.4 接入 `story_generate`、父工具回执、候选审阅：任何层不把未保存/拒写/待审阅说成已批准；真实/回环回归（5 项宿主回执投影＋桥502安全原因；官方结构化回环 abstain零保存）。
- [ ] 1.5 真实模型评测命令：显式授权配置、隔离 HOME、固定任务集、失败分类、延迟/实际 token 与退出码；无授权不运行。（部分进展：显式授权／隔离目录／固定结构化三案／无授权退出码已有测试；修复 `ETIMEDOUT`/`timed out` 误归 provider-error；保留 abstain／最终坏结构错误上的官方实际已报告 usage，并报告结构化模型实际轮次 `attempts`、汇总 `reportedAttempts`/`repairRetries`，未知不推断。官方 meter 的缓存命中／写入分桶现透传到候选来源、审计、草稿／采纳说明、审阅 UI 和评测汇总；缺失分桶不填 0，超输入总量拒绝，评测按桶独立判断完整性；随包 DSH 两轮均报告缓存环回实际保留 `cacheReadTokens: 2`，混合一轮有／一轮缺失环回归实际省略缓存命中而非只加已知轮。Electron 官方后台候选 R34 环回 `cached_tokens: 2` 已实际经官方 meter、宿主、候选存储、IPC 到审阅 UI、采纳回执、审计列表和新建草稿全链路显示缓存命中 2／写入未报告；未提供缓存字段的 R132 工具故事仍显示未报告。证据来源由传输强制派生，注入生成器始终记 loopback-stub 且不能自称 real-provider，回环 HTTP／HTTPS 都不算真实质量；地址按 URL 规范化识别 localhost 尾点/子域、整个 127/8 与 0/8、IPv6 及 IPv4-mapped 回环，公网 HTTPS 尾点不误伤。报告现显式列 `notCovered`（绘图、普通问答、专用结构修复、工具失败恢复，各为 `COLLECTOR_NOT_IMPLEMENTED`）、`requiredCases: 7`、`executedCases: 3`、`coverageComplete: false`；`ok` 仅指已执行子集通过，`qualityGatePassed` 与 CLI 成功码还要求真实供应商来源及完整覆盖。已实际运行显式授权 CLI＋随包官方 DSH＋本地回环三案端到端：全部子集通过、汇总用量 6/6/12、尝试 3、修复重试 0，但仍返退出码 1 且 `qualityGatePassed:false`。完整任务集与真实授权复测仍未验，不勾完成。）
- [ ] 1.6 真实模型复测至少创作四页、grounded 缺资料、缓存命中/结构修复累计用量，保存报告并区分必过结构与模型质量波动。

## C. G2 技术尖刺（先测不可行点，不先接生产）

- [x] 2.1 Electron 隔离 `WebContentsView`：官方 Web profile 临时 HOME/随机端口，token 入口由视图交换并清除 query，不输出子进程日志；脱敏报告、same-origin 请求栅栏、截图与进程组清理通过（`scripts/run-spike-dsh-webview.mjs`，证据 `docs/factory/runs/c1-webview-spike-20261224.json`）。
- [x] 2.2 官方 web profile + MediaDesk Cordis 业务插件/策略补丁同进程：隔离启动后公共工具注册表恰为22个自有工具、缺失0／额外0；无原生编码工具；main 内存桥令牌仅注入临时子环境，不写配置、报告或日志（`scripts/spike-c2-tools.mjs`）。
- [x] 2.3 官方客户端槽位薄扩展：独立 `web-extension` 通过随包 loader 注册 `illustration_render` PNG 只读回执与候选审阅 actionCards 只读正文；隔离官方 Web 页面中两项注册均成功、控制台错误0，官方 frontend/action-cards 客户端 SHA-256 前后一致（证据 `docs/factory/runs/c3-slots-spike-20261224.json`；仅注册/呈现边界，未接真实会话工具渲染）。
- [ ] 2.4 同一认证会话的受管子窗口：第三方设置/连接器/插件页面作为模态弹窗，origin、cookie、关闭/重开、父窗口阻塞、无 token 泄漏。（部分进展：受管模态子窗使用同会话 Cookie，关闭重开、父子关联、modal 属性、外域导航阻止和无 token 地址通过；三个子窗先后实际点开官方插件设置页、连接器页及通用设置/模型页，核实内置配置、官方连接器、模型提供方与未配置凭据状态；连接器子窗继续实际打开“添加 MCP 服务器”表单，确认名称、连接方式、本地命令、URL、认证（无/Bearer/OAuth）、请求头、保存控件。空表单点击保存后官方留在表单并显示名称字符集/长度与 http(s) 地址校验错误，未输入任何值或创建服务器。启用连接器只写临时 DSH_HOME，未输入凭据/安装/连接第三方。`pagesExercised = official-plugins-settings / official-connectors-settings / official-general-and-model-settings` 记录于 `docs/factory/runs/c4-modal-spike-20261224.json`；真实父窗口输入阻塞、合法 MCP 配置保存/连接与失败恢复、正式接入尚未验，不勾完成。）
- [ ] 2.5 宿主业务确认链：工作台动作卡→窄 main 端点→账本签发/消费；无授权点击/过期/重放/切账号拒绝。
- [x] 2.6 记录尖刺结论与失败替代；任一安全边界不成立则不进入正式接线并回修规格。（`docs/factory/runs/v03-official-workbench-spike-conclusions-20261224.md`：C1/C2 Go 到正式切片，C3 条件 Go 且只读、固定版本，C4 页面可达性有证据但真实父窗口输入阻塞未成立，正式接线 No-Go；回环证据不充当真实模型质量，保留旧实现为失败替代。）

## D. 官方整页工作台实现

- [x] 3.1 工作台控制器：启动/健康检查/错误分类/单实例/退出清理，版本锁定资源校验；纯测试与官方进程集成。（`dsh-workbench-runtime.ts` 校验固定 manifest/Node/目标/路径/入口尺寸；`dsh-workbench-controller.ts` 提供脱敏环境与报告、一次性入口交付、单实例、健康检查、超时/早退/意外退出/spawn 错误、SIGTERM→SIGKILL 组清理与目录移除。`tests/dsh-workbench-runtime.test.ts` 2 项、`tests/dsh-workbench-controller.test.ts` 4 项；真实随包官方 Web 进程集成启动/健康/优雅退出通过。仅独立控制器已实现，尚未接入主窗口或 view 装配。）
- [x] 3.2 主进程工作台 session/view 装配：隔离分区、loopback 导航栅栏、权限拒绝、凭据脱敏、bounds/可见性、加载与重试 UI。（部分进展：`dsh-workbench-view.ts` 通过可注入主进程端口实现独立非持久分区、同源 HTTP/WS 请求及导航/重定向栅栏、权限与检查全拒绝、弹窗/下载拒绝、一次性入口加载、最终 origin/query/hash/token 泄漏核验、bounds 与主机视口交集、显隐、超时/加载失败/就绪后渲染退出后的清理及仅显式 retry；`tests/dsh-workbench-view.test.ts` 4 项通过。`dsh-workbench-electron-host.ts` 真实 Electron 适配器固定安全 webPreferences，附加／隐藏／移除／关闭 view，`tests/dsh-workbench-electron-host.test.ts` 2 项通过；隐藏真实 Electron 窗口冒烟实际挂载 1 个 WebContentsView 并加载官方页面（DOM ready、正文 292 字符、14 控件、截图 193583 字节），显隐恢复、健康、入口消费、销毁 children=0、控制器 stopped、临时文件 0，证据 `docs/factory/runs/dsh-workbench-view-smoke-20261224.json`。`shared/dsh-workbench.ts` 与 `DshWorkbenchSurface.tsx` 已实现可读加载/错误/显式重试表面（aria-live/alert/busy、禁用重试、prefers-reduced-motion，仅占位不复制官方聊天）；`tests/dsh-workbench-status.test.ts` 2 项通过。`DshWorkbenchClient` 只接受脱敏 presentation、拒绝含 token/origin 或畸形事件、有限 bounds、显式 start/retry、dispose 取消订阅并忽略迟到推送（2 项测试）；React `useDshWorkbench` 按 effect 建立客户端并兼容 StrictMode 清理，`DshWorkbenchLiveSurface` 自动在显式打开时 start、观察尺寸后 layout、消费 host 推送与用户重试。独立 Vite 预览已真实改用 live surface+注入桥接并由隐藏 Electron 验证：loading aria-busy=true、error 有显式重试、点击计数 0→1 并入 loading 再回 error、ready 为无 alert 占位，截图 75963 字节，证据 `docs/factory/runs/dsh-workbench-surface-smoke-20261224.json`。`DshWorkbenchRuntime` 惰性服务与 `createDesktopDshWorkbench` bootstrap 已注册进真实 `electron-shell`，固定 handler 经 sender 校验，退出 `closeServices` 先 dispose；`tests/dsh-workbench-service.test.ts` 2 项验证无提前创建、暂存 bounds/显隐、显式 retry、脱敏和幂等清理。真实产品窗口 preload→IPC 冒烟验证既有界面保持、idle、非法字段修复及无进程；进一步显式 start 后官方进程实际存在 1 个、事件 `loading→ready` 且无 origin/token、暂存隐藏保持、恢复可见、ready 后 layout accepted=true、dispose 回 idle 且官方进程归零，证据 `docs/factory/runs/dsh-workbench-ipc-smoke-20261224.json`。评估：3.2 已形成固定运行时→控制器→Electron 原生宿主→窄 IPC→renderer Client/hook/LiveSurface 的完整可测闭环，并以显式开关在真实产品 AppShell 挂载验证启动／推送／尺寸／抽屉隐藏恢复／离区清理／回区重启／关闭开关重载回退；默认产品入口替换、完整路由与全部宿主模态验收仍归 3.3。）
- [ ] 3.3 创作主工作区替换为官方整页；保留 MediaDesk 导航、作品/资料/任务路由和宿主模态先隐藏 view 的层级规则。（部分进展：`handlers-dsh-workbench.ts` 与 `tests/dsh-workbench-ipc.test.ts` 实现固定操作窄契约 `state/start/retry/layout/visible/dispose`，layout viewport 由主进程提供，非法边界/扩展字段/任意 URL拒绝，service 异常脱敏；IPC 与 presentation 事件加入白名单，3 项通过。窄控制面已注册进 `electron-shell`；真实产品窗口 preload→IPC 冒烟验证既有创作输入仍挂载、初始 idle、state 多余字段与畸形 bounds 返回 INVALID_PAYLOAD（实测捕获并修复 state 错映射 DSH_UNAVAILABLE）、启动前 layout 仅暂存 accepted=false、无显式 start 的 retry 不启动、dispose 后 idle、未知子通道 UNKNOWN_CHANNEL、官方进程 0，证据 `docs/factory/runs/dsh-workbench-ipc-smoke-20261224.json`。`AppShell` 已接入可回退开关 `localStorage["mediadesk.workbench.enable"]="1"`（仅 `file:`），启用时 home 右工作区渲染 `DshWorkbenchLiveSurface`，默认仍保留旧 CreationWorkspace；live bounds 传真实元素 left/top，宿主 drawer/dialog 经 observer 联动 visible，卸载 120ms 宽限期避免路由过渡误停。真实产品窗口开关冒烟通过：默认旧 workspace 保留、启用后替换且右侧原生 bounds x=410,y=56,w=869,h=738、左侧对话/导航保留、打开设置抽屉 view visible=false 且进程仍在、Esc 后恢复 true、切资料 dispose 后进程归零、回创作重新 ready，页面/控制台错误 0，证据 `docs/factory/runs/dsh-workbench-ui-smoke-20261224.json`。实测修复 hook 共享锁丢 start、快速离回区竞争及 disposed assembly 不可复用；服务层操作串行且 dispose 后清引用。开关仍非默认产品入口；已补真实重载回退：移除开关重载后旧 `.workspace` 恢复、live surface 移除、phase=idle、官方进程归零（主 frame 导航触发 dispose），无 Electron/DSH 残留。真实 UI 冒烟进一步通过设置抽屉与“后台候选审阅”dialog 两种覆盖层隐藏/恢复、作品/任务/资料三路由挂载、离区销毁/回区重建与关闭开关重载回退；测试改用可靠主进程状态轮询。设置抽屉已加入可见可选开关（aria-pressed、file:保护、明确仅本机入口偏好，不迁移作品/账号）；真实 UI 冒烟改为通过设置按钮启用与关闭并重载，完整生命周期、模态隐藏恢复、三保留路由、离区清理及关闭回退全部通过。卸载 hook 时先将 `setVisible(false)` 排入生命周期队列再进入 120ms 宽限销毁，避免离开 home 后新建原生 view 继续覆盖作品/资料/任务；快速返回时旧隐藏先于新显示/启动，真实 UI 冒烟全项复验通过。启用模式已修正为完全卸载旧 ConversationPane／splitter／输入并切单列全宽，避免与官方工作台并行两个可写会话或双模型循环；真实产品冒烟确认旧对话输入0、导航保留、官方 bounds 全窗宽 x=0,y=56,w=1280,h=738，关闭后旧对话与创作区恢复。新增 renderer overlay guard：hook 注册当前实例的立即 pre-hide，store 在 `setArea` 离开 home／`setDrawer`／`pushDrawer` 提交前同步调用，先发原生 view 隐藏再更新 React 层级；身份安全释放与异常隔离有测试（`workbench-overlay-guard.test.ts`），真实 UI 冒烟全项复验通过。本地 `StructuredCandidateReview` 的“审阅候选”入口也在 `setOpen(true)` 前调用 pre-hide guard，候选 dialog 成为第一个显式先隐藏后打开的本地宿主模态；真实 UI 冒烟全项复验通过。旧创作功能迁移与默认入口替换仍未验收。）
- [ ] 3.4 官方客户端 MediaDesk 扩展：PNG/回执/错误/候选审阅/业务确认动作卡，复用现有业务组件或迁入官方槽位；不复制官方基础控件。（部分进展：C3 只读 `web-extension` 正式加载链已接入。`dsh-workbench-extension.ts` 在隔离临时 DSH_HOME 初始化官方 web profile、复制随包扩展到 profile node_modules、写 mode 0600 overlay patch；控制器仅在配置 `extensionSource` 时加载 `--patch`，初始化失败映射 `EXTENSION_SETUP_FAILED` 不启动官方进程并保留清理。`bootstrap` 指向随包 `web-extension`，`electron-builder.yml` 纳入 extraResources。2 项扩展测试通过；真实产品 UI 冒烟已经由扩展 profile+patch 成功启动并完成整页原型生命周期/回退。正式控制器驱动的真实隐藏 Electron 官方页已实际读取 `document.documentElement.dataset.mediadeskExtension = "illustration_render:read-only;candidate:read-only"`，PNG toolview 与候选只读 action-card 注册标记均 true，DOM ready（正文323字符/21控件）、健康/显隐/入口消费/销毁与零残留通过，证据 `docs/factory/runs/dsh-workbench-view-smoke-20261224.json`。`dsh-workbench-extension-assets.test.ts` 锁定只读边界：扩展仅声明官方 action-cards/tool 客户端注入，host 面无 RPC／权限，client 无 fetch/XHR/WebSocket/IPC/存储/cookie，并核对 PNG 与候选只读注册名及打包 extraResources。依据官方 `ToolResultNode.isError/error.code` 合同，PNG toolview 已补 preparing/start/result 成功/失败/未知状态；失败仅显示“未生成、未批准、未发布”及白名单清洗截断至64字符的错误码，不泄露原始错误文本。静态边界与正式控制器原生页面注册复验通过；候选只读 Body 已按官方 `ActionCardBodyProps` 渲染 `props.summary`（官方标题/折叠摘要），追加只读说明且不读取未定义 details、不调用 `props.act`；静态测试锁定无业务操作。新增 `dsh-workbench-extension-client.test.mjs`：在隔离 VM 执行真实客户端 ModuleLoader 工厂，捕获注册组件并直接调用；验证 preparing/start/结果成功/错误/未知分支、错误码清洗和64字符截断、失败不泄露 reason，且候选 Body 不读取 act/details/proposal/decision 只渲染 summary。测试脚本纳入 `tests/*.test.mjs`。这仅是注册组件的隔离组件测试；真实会话工具调用中的成功 PNG、错误分支、真实 action-card 投影的候选卡和业务确认动作卡仍未实渲染验收，不勾完成。）
- [ ] 3.5 集成弹窗控制器与入口：模型状态、MCP/连接器、Web 搜索、插件、技能、计划任务官方页面按可用版本真实呈现；母工作台恢复。
- [ ] 3.6 单一模型/凭据源：Vault→main provider patch；模型页状态一致且无第二主密钥；第三方凭据只用官方隔离库、权限默认最小。
- [ ] 3.7 官方运行时业务链：单会话真实工具调用、候选保存/审阅/新建与采纳、暂停/取消等现有保护，不出现第二 SDK 会话或双重计费。
- [ ] 3.8 旧自绘 `DshConversationPane`/chat 投影与对应旧 DOM 测试在替代回归通过后退役；保留业务纯测试与迁移回退说明。

## E. 可重复构建与验收清理

- [ ] 4.1 打包默认解析本机匹配版本 Electron 分发/校验缓存，离线 `dist:dir`；错误版本明确失败。
- [ ] 4.2 构建清单：版本、Electron/Node/DSH、asar SHA-256、签名类型；ad-hoc 与 Developer ID/公证明确区分。
- [ ] 4.3 正式签名/公证脚本与缺凭据门禁；本机仅 ad-hoc 时报告 local_artifact，不写正式已发布。
- [ ] 4.4 验收候选只读清单/导出工具：精确 ID、来源、测试归属证据；按确认 ID 幂等隔离/清理，默认不删未知；执行删除前再次获用户确认。

## F. 验证、独立验收与交付

- [ ] 5.1 受影响单测先红后绿；`./scripts/verify.sh` 全量 8/8，类型/Lint/knip/构建/既有业务回归保持。
- [ ] 5.2 开发及真实打包 Electron 冒烟：官方整页流式回复、PNG、候选、集成弹窗、失败恢复与退出无残留。（部分进展：真实本地 arm64 `electron-builder --dir -c.mac.identity=null` 未签名应用包成功；包内 `dsh/web-extension`、runtime、policy、plugins 均存在，打包与源扩展 client SHA-256 一致。使用 `MEDIADESK_PACKAGED_BIN` 运行真实 UI 冒烟可启用开关并进入官方工作台 ready，但切到作品路由后状态停在 `ready, visible=false`，8 秒未清理到 idle；清理陈旧输出后重打包并确认 asar 内 live chunk 哈希与 dist 一致；继续移除 120ms 宽限定时器、改为生命周期队列内立即 hide→dispose，开发态完整冒烟通过（含快速离区/回区），但打包应用在 showInactive 可见窗口下仍于作品路由停在 ready, visible=false。真实打包态卸载/dispose 未收敛根因未解决，不通过，不自动发布。）
- [ ] 5.3 原生 Computer Use 从安装入口验证关键路径和弹窗层级，保存版本化证据；检查无正式凭据泄漏。
- [ ] 5.4 独立只读验收回执（G4）；工程/规格/产品轴分开，产品与发布未验不写 PASS。
- [ ] 5.5 更新 `PROJECT_STATE.md`、迁移/回退文档；用户授权范围内提交、推送与安装，不自动发布或连接真实第三方。
