# Tasks: 独立 Electron 桌面客户端（主进程、Preload 桥接、UI 面板）

- Spec: `./spec.md`
- Rule: 每步先写失败测试（RED），最小实现（GREEN），再跑该文件测试与 `./scripts/verify.sh`（VERIFY）。
- Rule: 仅用可擦除 TS 语法；相对导入带 `.ts`；测试不联网、不读取真实 secret、不启动 GUI。

- [x] Task 0: 建立基线
  - RED: 无（确认现状）。
  - GREEN: 记录 `npm test`、`npm run lint` 当前通过数；确认 `main/index.ts` 现有 `startHeadlessCore` 与 8 个测试文件。
  - VERIFY: `npm test && npm run lint`。

- [x] Task 1: 共享 IPC 契约
  - RED: 新增 `tests/electron-ipc.test.ts` 契约组：`IPC_CHANNELS` 覆盖 13 个 channel、`isIpcChannel` 拒绝未知值、`IpcResult` 形状可判别。
  - GREEN: 新建 `apps/desktop/src/shared/ipc-contract.ts`：channel 联合类型、错误码、payload 类型、`IPC_CHANNELS`、`isIpcChannel`；零 Electron 依赖。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 2: 主进程导入安全与安全窗口选项
  - RED: 同文件新增：`await import("../apps/desktop/src/main/index.ts")` 不崩溃；`secureWebPreferences("/p/preload.js")` 精确返回四个安全布尔值；`launchDesktopApp` 注入抛错 electron → `electron-unavailable`，注入字符串 → `invalid-electron-module`。
  - GREEN: 改造 `main/index.ts`：导出 `SECURE_WEB_PREFERENCES`、`secureWebPreferences`、`LaunchDesktopAppOptions`、`LaunchResult`、`launchDesktopApp`；所有 `app`/`BrowserWindow` 访问移入函数体；底部仅 `process.versions.electron` 时自动启动；保留 `startHeadlessCore`。
  - VERIFY: `node --test tests/electron-ipc.test.ts`；`npm run lint`。

- [x] Task 3: IPC 路由器骨架与平台列表/二维码
  - RED: 新增 `createIpcHandlers` 组：未知 channel → `UNKNOWN_CHANNEL`；`platforms:list` 返回 8 个 id；`platforms:qr-login` 返回含安全 webPreferences 的 `LoginWindowMetadata`；非法 payload → `INVALID_PAYLOAD`。
  - GREEN: 在 `main/index.ts` 实现 `DesktopIpcDependencies`、`IpcHandlers`、`createIpcHandlers`；未知 channel 兜底；列表复用 `SUPPORTED_PLATFORMS`，二维码复用 `getPlatformAdapter(id).getLoginWindowMetadata()`。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 4: Vault / BYOK 配置
  - RED: 同文件新增：`vault:set` 返回预览且 JSON 不含明文；`vault:list` 仅预览；`llm:set-config` 后 `llm:get-config` 的 `configured`、`model`、`apiKeyPreview` 正确且无明文；缺字段 → `INVALID_PAYLOAD`。
  - GREEN: handler 读写 `LocalCredentialVault`（`llm:apiKey` + `llm:config` JSON）；`get-config` 只返回掩码预览；所有结果可安全序列化。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 5: 平台同步与额度原子性
  - RED: 同文件新增：注入 `ledger("pro",2)` 同步 2 平台成功且 `remainingQuota===0`；第二个平台抛错 → `SYNC_FAILED`、额度恢复 2、无提交；未知平台 → `INVALID_PAYLOAD`；缺 Cookie 路径 → `VAULT_MISSING_COOKIE`；同 `requestId` 已提交不重复扣费、已回滚 → `REQUEST_CONFLICT`；错误不含 Cookie。
  - GREEN: 实现 `platforms:sync`：解析/去重/校验 → `reserve(platforms.length)` → `syncPlatforms`（注入或默认 vault+adapter+store）→ `commit` / 任一失败 `rollback`；错误统一映射。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 6: 简报与计费/license
  - RED: 同文件新增：Free 档简报 → `PRO_PLAN_REQUIRED` 且额度不变；Pro 成功扣 1 并返回 `DailyBriefing`；缺 Key → `MISSING_API_KEY`；上游失败 → `BRIEFING_FAILED` 且回滚；`billing:status` 反映 tier/remaining/license；有效激活更新账本、无效 → `INVALID_LICENSE`、未配置 → `LICENSE_NOT_CONFIGURED`；错误与结果不含 token/Key。
  - GREEN: 实现 `briefing:generate`（vault 取 Key、`BriefingEngine.generate`、预占/提交/回滚）、`billing:status`、`billing:activate`（注入 `verifyLicenseToken` 优先，否则 `licenseSecret` + `verifyLicense`）。
  - VERIFY: `node --test tests/electron-ipc.test.ts`；`npm run lint`。

- [x] Task 7: API Key 管理
  - RED: 同文件新增：`apikeys:issue` 返回一次性 `plainKey`；`apikeys:list` 仅 `id/prefix/masked/revoked/createdAt`，序列化不含明文或 `sha256`；`apikeys:revoke` 后 `verify(plainKey)===null`；非法 id → `INVALID_PAYLOAD`。
  - GREEN: 实现三个 handler，直接复用 `ApiKeyStore`；确保 `plainKey` 不缓存、不入日志。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 8: 启动器完整接线（fake electron）
  - RED: 同文件新增：注入 fake electron（记录 `BrowserWindow`、`loadFile`、`ipcMain.handle`），`launchDesktopApp({ deps, importElectron })` 返回 `started:true`；窗口选项含四个安全标志与 preload 路径；renderer 路径正确；每个 channel 均已 `handle` 注册；注册的 handler 调用返回 `IpcResult`。
  - GREEN: 完成 `launchDesktopApp`：校验 electron → `whenReady` → 创建窗口 → 注册全部 channel → `window-all-closed`；`createDesktopServices` 构建默认依赖（测试可注入覆盖）。
  - VERIFY: `node --test tests/electron-ipc.test.ts`；`npm test`。

- [x] Task 9: Preload 白名单桥
  - RED: 同文件新增：`createPreloadApi(fakeIpc)` 仅转发白名单并返回其结果；未知 channel 返回 `UNKNOWN_CHANNEL` 且 fake 调用次数 0；桥对象冻结、键仅 `invoke`；纯 Node 导入 preload 不崩溃；`installPreloadBridge()` 在非 Electron 环境返回 `false`。
  - GREEN: 新建 `apps/desktop/src/preload/index.ts`：`CreatorHubBridge`、`createPreloadApi`、`installPreloadBridge`；`typeof require === "function"` + `process.versions.electron` 守卫；不暴露任何 Node 能力。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 10: Renderer UI 资产
  - RED: 同文件新增静态断言：CSP 含 `default-src 'self'`/`connect-src 'none'`；无内联脚本；无远程 URL；引用本地 `styles.css` 与 module `app.mjs`；`app.mjs` channel 字面量全部属于 `IPC_CHANNELS`；包含平台/同步/二维码/简报/计费/LLM/API Key 交互；`styles.css` 非空且有网格规则；`app.mjs` 无 `eval(`/`new Function`/`innerHTML`。
  - GREEN: 新建 `renderer/index.html`（8 平台容器、同步、二维码、简报、计费、BYOK 表单、Key 列表/创建）、`styles.css`（深色响应式网格）、`app.mjs`（仅 `window.creatorhub.invoke`，`textContent` 渲染，`IpcResult` 错误提示）。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 11: 全量门禁与独立复核
  - RED: 无。
  - GREEN: 对照 `spec.md` 复核：导入安全、窗口四标志、preload 白名单、秘密不泄漏、额度回滚、CSP、无新依赖、无非可擦除语法。
  - VERIFY: `npm run lint && npm test && ./scripts/verify.sh` 全部退出码 0；报告实际测试数量与结果；确认无 secret 命中。

## Completion Evidence (2026-12-06)

- `npm run lint`: exit 0, 30 TypeScript files checked with boundary rules.
- `npm test`: 86 tests, 86 pass, 0 fail (60 baseline + 26 new in `tests/electron-ipc.test.ts`).
- `./scripts/verify.sh`: exit 0; secret scan found no credential/API key patterns.
- New files: `apps/desktop/src/shared/ipc-contract.ts`, `apps/desktop/src/preload/index.ts`, `apps/desktop/src/renderer/{index.html,styles.css,app.mjs}`; `apps/desktop/src/main/index.ts` extended (existing `startHeadlessCore` preserved).
- `tsc` is not installed in this checkout (no `node_modules`); verification relies on Node 24 type stripping via `node --test` plus the erasable-syntax boundary check.
