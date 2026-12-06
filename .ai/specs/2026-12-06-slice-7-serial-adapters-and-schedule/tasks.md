# Tasks (Gate 1): 串行防风控适配器 + 排期调度引擎

- Spec: `./spec.md`
- Rule: 每步严格 **RED（先写失败测试）→ GREEN（最小实现）→ VERIFY（该文件测试 + `npm run lint`）**；同一时刻只推进一个任务。
- Rule: 零新增依赖；TS 仅可擦除语法；`packages/core` 零 `electron`；`adapters/*` 零 `billing`；renderer 仅 `textContent`/`createElement`；不联网、不启动 GUI、不读真实 Cookie/Token。
- Rule: 所有颜色只来自 `design-tokens.css`；禁止橙色与裸色；排期空数据必须渲染真实空态。
- Rule: 只通知、不自动发布；X 只复制 + 打开发帖页，不猜 GraphQL、不发请求。

- [x] Task 0: 记录基线
  - RED: 无。
  - GREEN: 记录当前 `npm test` 通过数、`npm run lint`/`typecheck`/`build`、IPC 35 channel / 31 错误码基线；确认 `git status` 无意外 dirty。
  - VERIFY: 四条命令退出码 0；实际数字写入完成记录。

- [x] Task 1: 串行 + 抖动队列（core）
  - RED: 新建 `tests/serial-queue.test.ts`：严格串行（最大在途 1）；相邻项延迟在 `[800,1500]`、首尾无延迟；`sleep`/`random` 注入生效；`min=0,max=0` 不 sleep；worker 抛错被捕获且后续继续；非法延迟抛 `SerialQueueError("invalid_delay")`；`delaysMs`/`succeeded`/`failed` 正确。
  - GREEN: 新建 `packages/core/src/sync/serial-queue.ts`、`packages/core/src/sync/index.ts`（§3.1 全部导出）。
  - VERIFY: `node --test tests/serial-queue.test.ts && npm run lint`。

- [x] Task 2: Markdown 素材重写（core）
  - RED: 新建 `tests/media-upload.test.ts`（纯函数段）：成功替换保留 alt/title 并 `rewritten++`；uploader 缺失/`MediaUploadUnavailableError` → 原图 + `MEDIA_SESSION_UNAVAILABLE`；`MediaUploadAssetError` → `MEDIA_ASSET_MISSING`；普通错误 → `MEDIA_UPLOAD_FAILED`；非 https/空串视为失败；同一图片多次逐处记录；函数永不 reject。
  - GREEN: 新建 `packages/core/src/studio/media-rewrite.ts`；`packages/core/src/studio/index.ts` 导出。
  - VERIFY: `node --test tests/media-upload.test.ts && npm run lint`。

- [x] Task 3: 会话素材上传适配器
  - RED: 同文件（adapter 段）：`buildMediaUploadRequest` 断言 `POST`、`Cookie`/`User-Agent`、multipart 含文件名/字节、微信 `?token=`；401/403 → `MediaUploadUnavailableError("session_expired")`；`getSession` 三种会话错误映射正确；`readAsset=null` → `MediaUploadAssetError`；响应解析微信 `url|cdn_url|data.url`、小红书 `data.url|url`；错误字符串不含 cookie/token。
  - GREEN: 新建 `apps/desktop/src/adapters/media-upload.ts`（§3.3 全部导出）；默认 `readAsset` 由 main 注入，适配器本身不发真实网络。
  - VERIFY: `node --test tests/media-upload.test.ts tests/live-adapters.test.ts && npm run lint`。

- [x] Task 4: X 合规推文（core）
  - RED: 同文件（tweet 段）或新建段：去外链 + `LINK_STRIPPED`；压缩空白；280 字符截断 + `…` + `TWEET_TRUNCATED`；纯空白 → `TWEET_EMPTY`；`buildComposerUrl` 正确编码 `https://x.com/intent/tweet?text=`；不产生网络调用。
  - GREEN: 新建 `packages/core/src/studio/tweet.ts`；`studio/index.ts` 导出。
  - VERIFY: `node --test tests/media-upload.test.ts && npm run lint`。

- [x] Task 5: IPC 契约与错误码
  - RED: `tests/electron-ipc.test.ts`：channel 35 → 42，列出 `platforms:sync-batch`、`studio:push-drafts-batch`、`x:copy-compliant-tweet`、`schedule:list/create/reschedule/complete`；错误码 31 → 35，列出 `SCHEDULE_NOT_FOUND`/`SCHEDULE_INVALID`/`TWEET_EMPTY`/`COMPOSER_UNAVAILABLE`；`isIpcChannel` 拒绝未知值。
  - GREEN: 扩展 `apps/desktop/src/shared/ipc-contract.ts` 类型与两个常量数组。
  - VERIFY: `node --test tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 6: 批量同步 handler + 平台隔离
  - RED: `tests/electron-ipc.test.ts`：`platforms:sync-batch` 三平台一个 401 → 3 条结果（1 `session_expired` + 2 `succeeded`），成功快照落库；每平台独立 reserve/commit/rollback，`remainingQuota` 正确；全成功按注入 `sleep` 串行且在 `[800,1500]`；非法 payload → `INVALID_PAYLOAD`。
  - GREEN: `main/index.ts` 新增 handler，复用 `runSerial` 与 `precheckSessions`/`mapSessionError`/`runDefaultSync` 的单平台逻辑；注入 `sleep`/`random` 可覆盖。
  - VERIFY: `node --test tests/electron-ipc.test.ts tests/serial-queue.test.ts && npm run lint`。

- [x] Task 7: 批量推草稿 handler + 素材/排期联动
  - RED: `tests/electron-ipc.test.ts`：素材重写先于 Guardrail；微信/小红书成功替换图片，会话缺失产生 WARN 但 `pushed`；X 返回 `copy_required` 且 transport 0 次调用；单平台会话过期不阻塞其余；`pushed` 后 `ScheduleStore.markReadyForDraft` 生效，会话失败转 `attention_needed`。
  - GREEN: `main/index.ts` 新增 `studio:push-drafts-batch`，组合 `rewriteMarkdownMedia` + `runGuardrail` + `createLiveDraftTransport` + `runSerial`；接线排期 store。
  - VERIFY: `node --test tests/electron-ipc.test.ts tests/media-upload.test.ts && npm run lint`。

- [x] Task 8: X 复制 handler
  - RED: `tests/electron-ipc.test.ts`：fake `clipboard.writeText` 恰好一次、fake `shell.openExternal` 收到编码后的 composer URL；空文本 → `TWEET_EMPTY`；缺 clipboard/shell → `COMPOSER_UNAVAILABLE`；0 次 X 网络请求、响应无 Token。
  - GREEN: `main/index.ts` 新增 `x:copy-compliant-tweet`，`launchDesktopApp` 注入 Electron `clipboard`/`shell`。
  - VERIFY: `node --test tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 9: ScheduleStore 5 状态
  - RED: 新建 `tests/schedule.test.ts`：`create` 无时间 → `draft`、合法 ISO → `scheduled`；`reschedule` 清 `remindedAt`/`lastError`；`markReady`/`markAttention`/`complete`（幂等）；非法转换/未知 id/非法 ISO 抛 `ScheduleError`；`MemoryStorageDriver` 重建一致；损坏 JSON 抛 `corrupt_store` 不清空；排序正确。
  - GREEN: 新建 `packages/core/src/schedule/types.ts`、`schedule-store.ts`、`index.ts`。
  - VERIFY: `node --test tests/schedule.test.ts && npm run lint`。

- [x] Task 10: 60s 扫描 + 24h 唤醒补偿
  - RED: 同文件：`scan` 的 `due/catchUp/stale` 边界（1h vs 25h）；`summary.message` 文案；`start()` 立即 tick + 60s 周期（fake timer）；`notify` 只一次并写 `remindedAt`；notify 失败不写 `remindedAt` 且调 `onError`；`stop()` 幂等；0 次发布。
  - GREEN: 新建 `packages/core/src/schedule/scheduler.ts`；`schedule/index.ts` 导出。
  - VERIFY: `node --test tests/schedule.test.ts && npm run lint`。

- [x] Task 11: 主进程排期编排与通知
  - RED: `tests/electron-ipc.test.ts`：`createScheduleServices` 启动即补偿、`dispose` 清理 timer；默认 notify 在无 Electron 时不崩；`schedule:list` 返回真实 items + scan 摘要；`schedule:create/reschedule/complete` 校验 payload 并映射 `SCHEDULE_NOT_FOUND`/`SCHEDULE_INVALID`；响应无秘密。
  - GREEN: 新建 `apps/desktop/src/main/schedule.ts`；`main/index.ts` 创建服务、`launchDesktopApp` 启动 + `Notification`/`onCompanionNotify` 注入 + 退出清理。
  - VERIFY: `node --test tests/electron-ipc.test.ts tests/schedule.test.ts && npm run lint`。

- [x] Task 12: 工坊批量推送 + X 复制 UI
  - RED: `tests/renderer-shell.test.ts`：`#push-platforms`、`#btn-push-drafts-batch`、`#push-batch-status`、`#btn-copy-tweet`、`#tweet-status` 存在；`renderDraftBatchResults` 逐平台状态文案/色调正确；静态断言无 `innerHTML`/`eval`/内联 style/裸色/橙色。
  - GREEN: 扩展 `index.html`、`app.mjs`、`ui-state.mjs`、`styles.css`；错误中文映射。
  - VERIFY: `node --test tests/renderer-shell.test.ts && npm run lint`。

- [x] Task 13: 排期周/列表 UI + 创建/改期/完成
  - RED: `tests/renderer-shell.test.ts`：§4.7 全部新 ID；`groupScheduleItems`/`buildScheduleWeek` 本地日期分组正确（周一为周首）；`scheduleStatusLabel/Tone` 5 状态；空列表渲染真实空态；补偿横幅 `role="alert"` 仅在 `catchUpCount>0` 显示；保留 `#schedule-empty`/`#schedule-draft-count`/`#schedule-subagent-count`。
  - GREEN: 扩展 `index.html`、`app.mjs`（tab 激活拉取 `schedule:list`、创建/改期/完成调用）、`ui-state.mjs`、`styles.css`（仅 token）。
  - VERIFY: `node --test tests/renderer-shell.test.ts && npm run lint`。

- [x] Task 14: 版本与全量门禁
  - RED: 无。
  - GREEN: `package.json` / `package-lock.json` 版本推进到 `0.1.101`；对照 Spec §7 逐条执行六项验收；如可启动 Electron，人工验证排期创建/改期/完成、补偿横幅、批量推送与 X 复制；否则明确标注视觉证据未采集。
  - VERIFY: `npm run lint && npm run typecheck && npm test && npm run build && ./scripts/verify.sh` 全部退出码 0；报告测试数量、channel/错误码计数、无新增依赖、secret 扫描无命中；在全新只读上下文完成 Gate 1.5 Anti-Slop Review。

## Completion Evidence（实现后填写）

- `npm test`：344 tests / 0 fail（含 `serial-queue`、`media-upload`、`schedule`、`electron-ipc`、`renderer-shell`）
- `npm run lint`：通过（verify.sh 步骤 1；93 TS / 14 studio / 5 renderer 文件）
- `npm run typecheck`：`tsc --noEmit` 退出码 0
- `npm run build`：`Built dist/desktop and dist/packages cleanly.`
- `./scripts/verify.sh`：ALL VERIFY CHECKS PASSED（5/5，含 secret scan 无命中；IPC 42 channel / 35 错误码）
- 版本：`package.json` / `package-lock.json` 均为 `0.1.101`，仅版本字段变更；零新增依赖
- 视觉证据（macOS / Windows）：视觉证据未采集（未启动 GUI）；通知/剪贴板/发帖页由 fake 单测覆盖
- Gate 1.5 复核结论：独立只读复核发现 2 个阻断项（`#schedule-empty` 未隐藏；补偿横幅因 `markReminded` 过滤而不可达）并已修复 + 回归测试；`schedule:list` 损坏存储改为返回 `INTERNAL_ERROR`；最终全量门禁通过。非阻断项（周视图不含改期控件、草稿下拉每秒重建、ISO 校验宽松）已记录，未修改。
