# Tasks: 首批 4 平台真机会话采集、实时指标与草稿箱适配器

- Spec: `./spec.md`
- 规则：每步先写/改失败测试（Red），最小实现转绿（Green），再跑命令并记录真实输出（Verify）；单任务目标测试通过后执行 `./scripts/verify.sh`。全程禁止在 `apps/desktop/src/adapters/*` 出现 `billing` 或 `electron`。
- 约定：相对导入带 `.ts`；不新增依赖；测试不发起真实网络请求、不启动真实 Electron。

- [x] Task 1: 分区命名迁移与适配器可注入请求头
  - Red: 新建 `tests/session-protocol.test.ts` 的分区/Cookie 部分并更新 `tests/adapters.test.ts`：`sessionPartition("douyin") === "persist:mediadesk-douyin"`；8 平台 `getLoginWindowMetadata().partition` 使用新前缀；Cookie 允许清单只接受 `.x.com/.douyin.com/.xiaohongshu.com/.qq.com`；`fetchMetrics` 接受 `{ userAgent, headers }` 并原样发送（不覆盖自定义 UA）。
  - Green: 新建 `apps/desktop/src/adapters/session-protocol.ts`，先实现 `SESSION_PARTITION_PREFIX`、`sessionPartition()`、`isSessionCookie()`、`renderCookieHeader()`（按名称排序）；`base-adapter.ts` 从该模块导入 `sessionPartition` 生成 `partition`；`AdapterFetchOptions` 增加 `userAgent?`、`headers?`，调用方传入时优先于默认 UA。
  - Verify: `node --test tests/adapters.test.ts tests/session-protocol.test.ts`；`npm run lint`；`git grep -n "persist:creatorhub" apps tests` 无残留。
  - Evidence: `tests/adapters.test.ts` 断言的 8 平台 partition 全部为 `persist:mediadesk-<id>`；`tests/live-adapters.test.ts` 中 `adapter fetchMetrics forwards caller UA/headers` 断言 `CallerUA/2.0` 与 `X-CSRF-Token` 原样发送；`grep -rn "persist:creatorhub" apps tests` 返回空。

- [x] Task 2: 挑战识别与会话令牌提取
  - Red: 扩展 `tests/session-protocol.test.ts`：4 平台挑战样例（二维码、CAPTCHA、滑块、短信）返回固定 `kind`/`reason`/`evidence`，输出不含页面原文；多信号优先级为 `captcha > slide > sms > identity > qr_scan`；`extractSessionTokens` 从 X `ct0`、微信 URL `token` 提取，缺失时返回空对象不抛错。
  - Green: 在 `session-protocol.ts` 增加 `SessionPhase`、`ChallengeKind`、`ChallengeSignal`、`SessionContext`、`detectChallenge`、`extractSessionTokens`；仅纯函数，无 I/O、无 Electron。
  - Verify: `node --test tests/session-protocol.test.ts`；`npm run lint`。
  - Evidence: `tests/session-protocol.test.ts` 6/6 通过；captcha 规则用 `(?<!短信)验证码` 避免把“短信验证码”误判为 captcha，优先级用例返回 `captcha`。

- [x] Task 3: 会话采集状态机（无 Electron）
  - Red: 新建 `tests/session-capture.test.ts`，用假 `SessionWindow`/`SessionProvider`：`start` 后状态 `awaiting_user` 且 `show()`/`focus()` 被调用；注入 CAPTCHA 文本触发 `human_action_required`；断言没有 click/input/dispatch 调用且 `getContext` 抛 `HumanActionRequiredError`；无挑战且 Cookie 非空转 `authenticated` 并返回 `SessionContext`；`close` 后状态 `closed`；重复 `start` 幂等。
  - Green: 新建 `apps/desktop/src/main/session-capture.ts`：`SessionCaptureManager`（状态机、事件订阅、只读 `readPageText` 截断、`createElectronSessionCapture(electron)` 使用 `session.fromPartition`）；未传 Electron 返回 `null`；控制器文件不静态 import Electron。
  - Verify: `node --test tests/session-capture.test.ts`；`npm run lint`。
  - Evidence: `tests/session-capture.test.ts` 6/6 通过；断言 `click+input+dispatch === 0`；`createElectronSessionCapture(undefined)` 返回 `null`。

- [x] Task 4: IPC 契约与会话通道
  - Red: 扩展 `tests/electron-ipc.test.ts`：`IPC_CHANNELS` 数量 26；`platforms:session-start/status/close` 对合法平台返回状态视图、对缺失/未知平台返回 `INVALID_PAYLOAD`；无 session manager 时返回 `SESSION_NOT_READY`；新增错误码均在 `IPC_ERROR_CODES`。
  - Green: `shared/ipc-contract.ts` 增加 3 个 channel、`SessionStatusView` 与请求/响应类型、4 个错误码；`main/index.ts` 增加处理器并校验 payload；`IpcHandlers` 映射完善。
  - Verify: `node --test tests/electron-ipc.test.ts`；`npm run lint`。
  - Evidence: `IPC_CHANNELS.length === 26`、`IPC_ERROR_CODES.length === 25`；新增用例 `session IPC channels return views, validate payloads, and require a manager` 通过。

- [x] Task 5: 同步接入会话与额度前置检查
  - Red: 扩展 `tests/electron-ipc.test.ts`：会话就绪时 `platforms:sync` 使用会话 Cookie/UA 调 `fetchMetrics`；会话 `human_action_required` 时返回 `HUMAN_ACTION_REQUIRED` 且 `ledger.remaining` 不变、无 reservation；401/403 映射 `SESSION_EXPIRED`；无会话时回退 vault；既有 quota 回滚用例保持通过。
  - Green: `main/index.ts` 的 `runDefaultSync` 优先 `sessions.getContext`，把 `cookieHeader/userAgent/headers` 传给适配器；同步前批量就绪检查；新增错误映射；`DesktopIpcDependencies` 增加 `sessions?`；`createDesktopServices` 接受并透传可选会话管理器。
  - Verify: `node --test tests/electron-ipc.test.ts`；`npm test`。
  - Evidence: 新用例覆盖 3 种未就绪状态不 reserve（`getReservationState === undefined`）、会话 Cookie/UA 透传、401/403 → `SESSION_EXPIRED`（额度回滚）、vault 回退。

- [x] Task 6: 实时指标（X + 抖音）
  - Red: 新建 `tests/live-adapters.test.ts` 与 `tests/fixtures/adapters/live/{x,douyin}.json`：假 fetch 断言 Cookie/UA、X 的 CSRF 与 Bearer 来自会话；解析 fixture 得到预期 `AccountMetricSnapshot`；401/403 抛 `SessionExpiredError`；挑战页抛 `HumanActionRequiredError`；错误不含 Cookie/Token/原始文本。
  - Green: 新建 `adapters/live-metrics.ts`，实现 `buildMetricsRequest`、`parseLiveMetrics`、三个错误类型与 `LIVE_ENDPOINTS` 常量；复用 `parseMappedFixture`；扩展 `fetchMetrics` 支持会话头。
  - Verify: `node --test tests/live-adapters.test.ts`；`npm run lint`。
  - Evidence: `tests/live-adapters.test.ts` 7/7 通过；X 断言 `X-CSRF-Token` 与 `Authorization: Bearer`；错误消息不含 `live-secret`。

- [x] Task 7: 实时指标（小红书 + 微信公众号）
  - Red: 追加 `tests/fixtures/adapters/live/{xiaohongshu,wechat-mp}.json` 与断言：JSON 路径映射；微信 HTML 样例走窄正则白名单；布局缺字段时抛 `AdapterParseError` 且不返回部分快照。
  - Green: 在 `live-metrics.ts` 增加两平台端点、令牌注入与微信 HTML 提取分支；保持纯函数、无 DOM 依赖。
  - Verify: `node --test tests/live-adapters.test.ts`；`npm test`。
  - Evidence: 4 平台 fixture 解析为预期快照；缺失 `weekly_reads` 抛 `AdapterParseError(field=stat.weekly_reads)`；微信 URL token 注入断言通过。

- [x] Task 8: 4 平台草稿箱传输
  - Red: 扩展 `tests/live-adapters.test.ts`：4 平台 `createLiveDraftTransport` 构造草稿请求并返回 `remoteDraftId`；请求体含标题/Markdown；无 publish/autoPublish；X 缺 bearer/queryId 抛 `DraftUnsupportedError`；`studio:push-drafts` 在 guardrail 阻断时不调用 transport；扩展 `tests/studio-core.test.ts` 断言 `DRAFT_TARGETS` 含 `x` 且仍无发布路径。
  - Green: 新建 `adapters/draft-push.ts`（端点常量、`buildDraftRequest`、`createLiveDraftTransport`、`DraftUnsupportedError`）；`packages/core/src/studio/draft-first.ts` 的 `DRAFT_TARGETS` 增加 `"x"`；`main/index.ts` 注入 live transport 并将 `DraftUnsupportedError` 映射为 `DRAFT_UNSUPPORTED`。
  - Verify: `node --test tests/live-adapters.test.ts tests/studio-core.test.ts`；`npm test`。
  - Evidence: 4 平台草稿请求均无 `publish`/`autoPublish` 键；X 缺 token 抛 `DraftUnsupportedError`；新增 `DRAFT_TARGETS includes X as a drafts-only target with no publish path` 与 `studio:push-drafts maps DraftUnsupportedError to DRAFT_UNSUPPORTED` 通过；既有 guardrail 阻断用例仍通过。

- [x] Task 9: Fixture 脱敏录制
  - Red: 新建 `tests/fixture-recorder.test.ts`：含 Cookie/邮箱/手机号/额外键的原始响应经 `sanitizeFixture` 后只保留映射字段且敏感子串消失；占位符稳定可复现；`enabled:false` 返回 `null` 且目标目录为空；坏 JSON 抛 `FixtureRecorderError` 且 message 不含 raw；写入文件权限为 `0o600` 且原子替换。
  - Green: 新建 `adapters/fixture-recorder.ts`：allowlist 投影、稳定占位编号、敏感键删除、临时文件 + rename、默认关闭（`MEDIADESK_RECORD_FIXTURES=1`）；不把任何敏感值写入错误或日志。
  - Verify: `node --test tests/fixture-recorder.test.ts`；`npm run lint`。
  - Evidence: `tests/fixture-recorder.test.ts` 6/6 通过；断言文件 `mode & 0o777 === 0o600`、目录仅剩目标文件（无 temp 残留）、错误不含 `secret@example.com`。

- [x] Task 10: 账号页会话状态 UI
  - Red: 扩展 `tests/renderer-shell.test.ts`：账号页存在会话状态元素与打开登录按钮；`human_action_required` 警示条文案与 `role="alert"`；`app.mjs` 调用 `platforms:session-start/status` 并在离开标签时清理轮询；仍无裸色值。
  - Green: 更新 `index.html`/`styles.css`/`app.mjs`：每平台显示 未登录/等待扫码/需要人工验证/已登录/已过期；点击打开登录窗口；验证中显示人工操作提示；同步失败按新错误码显示中文文案。仅消费 design tokens。
  - Verify: `node --test tests/renderer-shell.test.ts`；`npm run lint`。
  - Evidence: 新增静态断言（`#session-alert[role=alert][hidden]`、`.session-*` 样式）、`ui-state` 会话文案/卡片/点击回调、`app.mjs` 仅 accounts 标签轮询且 `beforeunload` 清理；无裸色值断言仍通过。

- [x] Task 11: 全量门禁与独立复核
  - Gate: `git grep -n "billing\|electron" apps/desktop/src/adapters` 为空；确认未改动 billing/quota/license 语义；确认无 `enum`/`namespace`/参数属性；确认测试无真实网络请求。
  - Verify: `./scripts/verify.sh` 退出码 0；记录测试总数、通道数 26、4 个草稿目标；核查错误、fixture、快照与日志不含 Cookie/Token/邮箱/手机号。
  - Review: 对照 `spec.md` 逐条检查验收案例；列出未覆盖风险（平台端点漂移、X 运行时令牌、微信 HTML 布局、真实扫码人工流程）。
  - Evidence: `./scripts/verify.sh` → `ALL VERIFY CHECKS PASSED`；229 tests / 229 pass / 0 fail；lint 检查 71 TS + 9 studio + 5 renderer 文件；`tsc --noEmit` 通过；`npm run build` 成功；secret scan 通过；adapters 边界 grep 为空；测试仅使用注入 `fetchImpl` 或临时伪造 `globalThis.fetch`，无真实网络请求。
