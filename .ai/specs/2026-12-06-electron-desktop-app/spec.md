# Spec: 独立 Electron 桌面客户端（主进程、Preload 桥接、UI 面板）

- Date: 2026-12-06
- Workstream: `electron-desktop-app`
- Status: draft（等待人工批准后实现）
- Depends on: `2026-12-05-quota-and-api-access`、`2026-12-06-adapters-and-briefing`、`2026-12-06-billing-and-open-api`

## 1. Goal & Non-Goals

**Goal**
1. `apps/desktop/src/main/index.ts`：Electron `BrowserWindow` 启动器。安全 webPreferences 固定为 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`；`electron` 仅通过运行时动态导入，导入失败或被注入失败时返回可断言结果，不崩溃。
2. 新增 `createIpcHandlers(deps): IpcHandlers` 纯函数路由器，连接：8 平台列表/同步、`LocalCredentialVault`、`BriefingEngine`、`QuotaLedger` 与 license 激活、`ApiKeyStore`。handler 不依赖 Electron，可在 `node --test` 中直接调用。
3. `apps/desktop/src/preload/index.ts`：最小权限桥。只暴露 `window.creatorhub.invoke(channel, payload)`，只转发白名单 channel；不暴露 `ipcRenderer`、`require`、`process`、Node 模块。
4. `apps/desktop/src/renderer/`（`index.html`、`styles.css`、`app.mjs`）：干净的单页桌面 UI，覆盖 8 平台卡片、二维码登录触发、每日 AI 简报、计费/额度状态、BYOK LLM 配置、本地 Open API/MCP Key 管理。
5. `tests/electron-ipc.test.ts`：无 Electron 二进制/显示器即可通过的单元测试，验证 IPC 契约、preload 白名单、启动器安全选项与 renderer 静态资产。

**Non-Goals**
- 不实现打包/安装器/自动更新/代码签名；不新增构建流水线。源码契约与 headless 测试是本 Spec 的边界。
- 不联调真实平台网络；测试注入 fake 依赖，不读取真实 Cookie、LLM Key、license secret。
- 不实现 OAuth 完整流程；二维码登录只返回/打开适配器已定义的 `LoginWindowMetadata`。
- 不持久化 license 或跨重启额度；激活状态仅进程内保存。
- 不修改现有 `local-api`、适配器、`license-server`、`quota-ledger` 的行为与签名。
- 不引入任何运行时依赖；不使用 `enum`、`namespace`、构造函数参数属性、`import x = require()` 等非可擦除语法。相对导入带 `.ts`。

## 2. Invariants & Security Boundaries

- **导入安全**：`import("../src/main/index.ts")` 在纯 Node 下不得调用 `app.whenReady()`、`new BrowserWindow()`、`listen()`、`process.exit()`。Electron 相关逻辑只能在函数体内、经 `importElectron` 成功校验后执行。自动启动仅当 `process.versions.electron` 为字符串时发生。
- **Electron 模块形态**：纯 Node 中 `import("electron")` 返回二进制路径字符串；只有对象且含 `app`、`BrowserWindow`、`ipcMain` 时才视为有效。无效/抛错 → `{ started: false, reason: "electron-unavailable" | "invalid-electron-module" }`。
- **窗口安全**：`secureWebPreferences()` 返回值必须含 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`；禁止 `webSecurity:false`、`enableRemoteModule`、`nodeIntegrationInWorker`。窗口只 `loadFile` 本地 renderer 入口。
- **Preload 最小面**：白名单外 channel 直接返回 `UNKNOWN_CHANNEL`，不调用 `ipcRenderer.invoke`。暴露对象冻结，键仅 `invoke`（可选只读 `channelAllowlist`）。不得把 `ipcRenderer` 传入 renderer。
- **秘密红线**：任何 IPC 结果、错误 `message`、日志不得包含 Cookie、BYOK API Key、license token、API Key 明文或 SHA-256。Vault 只返回 `{ keyId, prefix, updatedAt }` 预览；API Key 明文只在 `apikeys:issue` 响应返回一次。
- **BYOK 流向**：API Key 只能由 renderer 写入一次到 vault（`llm:apiKey`），生成简报时在 main 进程内解密使用；`llm:get-config` 永不回传明文。
- **额度原子性**：同步按平台数预占，任一失败全量回滚；简报预占 1，失败回滚；Free 档简报/同步付费能力按既有语义拒绝。
- **渲染安全**：`index.html` 必须含严格 CSP（`default-src 'self'`、`connect-src 'none'`），无内联 `<script>`、无远程 URL；`app.mjs` 禁止 `eval`、`new Function`、动态 `innerHTML` 写入不可信数据。
- **可擦除语法**：全部 TS 仅使用 Node 24 原生类型剥离可执行语法；`npm run lint` 必须通过。

## 3. IPC Contract

新文件 `apps/desktop/src/shared/ipc-contract.ts` 是 channel 与类型的唯一事实来源。

```ts
export type PlatformPool = readonly PlatformDescriptor[];

export type IpcChannel =
  | "platforms:list" | "platforms:sync" | "platforms:qr-login"
  | "vault:list" | "vault:set"
  | "llm:get-config" | "llm:set-config"
  | "briefing:generate"
  | "billing:status" | "billing:activate"
  | "apikeys:list" | "apikeys:issue" | "apikeys:revoke";

export type IpcErrorCode =
  | "UNKNOWN_CHANNEL" | "INVALID_PAYLOAD" | "INTERNAL_ERROR"
  | "PRO_PLAN_REQUIRED" | "QUOTA_EXCEEDED" | "REQUEST_CONFLICT"
  | "SYNC_FAILED" | "VAULT_MISSING_COOKIE"
  | "MISSING_API_KEY" | "INVALID_LLM_CONFIG" | "BRIEFING_FAILED"
  | "INVALID_LICENSE" | "LICENSE_NOT_CONFIGURED";

export interface IpcError { code: IpcErrorCode; message: string } // message 稳定、不含秘密
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcError };
export const IPC_CHANNELS: readonly IpcChannel[];
export function isIpcChannel(value: unknown): value is IpcChannel;
```

### 3.1 Channel 契约

| Channel | 请求 payload | 成功 data | 关键失败码 |
|---|---|---|---|
| `platforms:list` | 无 | `PlatformDescriptor[]`（恰好 8 个） | `INTERNAL_ERROR` |
| `platforms:sync` | `{ platforms?: PlatformId[]; requestId?: string }` | `{ snapshots: AccountMetricSnapshot[]; remainingQuota: number }` | `INVALID_PAYLOAD`、`VAULT_MISSING_COOKIE`、`SYNC_FAILED`、`QUOTA_EXCEEDED`、`REQUEST_CONFLICT` |
| `platforms:qr-login` | `{ platform: PlatformId }` | `LoginWindowMetadata`（含安全 webPreferences） | `INVALID_PAYLOAD` |
| `vault:list` | 无 | `StoredSecretPreview[]` | `INTERNAL_ERROR` |
| `vault:set` | `{ keyId: string; secret: string }` | `StoredSecretPreview`（无明文） | `INVALID_PAYLOAD` |
| `llm:get-config` | 无 | `{ configured: boolean; model: string; baseUrl: string; temperature: number; apiKeyPreview: string }` | — |
| `llm:set-config` | `{ apiKey: string; model: string; baseUrl?: string; temperature?: number }` | 同 `llm:get-config`（`configured: true`） | `INVALID_PAYLOAD` |
| `briefing:generate` | `{ requestId?: string }` | `DailyBriefing & { remainingQuota: number }` | `PRO_PLAN_REQUIRED`、`QUOTA_EXCEEDED`、`MISSING_API_KEY`、`BRIEFING_FAILED` |
| `billing:status` | 无 | `{ tier: PlanTier; remaining: number; license: LicenseClaims \| null }` | — |
| `billing:activate` | `{ token: string }` | `{ valid: true; tier: PlanTier; remaining: number; license: LicenseClaims }` | `INVALID_LICENSE`、`LICENSE_NOT_CONFIGURED` |
| `apikeys:list` | 无 | `MaskedApiKey[]`（无 `sha256`/明文） | — |
| `apikeys:issue` | 无 | `{ id; prefix; masked; plainKey }`（明文仅此一次） | — |
| `apikeys:revoke` | `{ id: string }` | `{ id: string; revoked: boolean }` | `INVALID_PAYLOAD` |

- 任何未知 channel 返回 `UNKNOWN_CHANNEL`，不抛未捕获异常。payload 非对象/字段类型错误返回 `INVALID_PAYLOAD`。
- `platforms:sync` 缺省平台 = 全部 8 个；未知 id → `INVALID_PAYLOAD`；去重保序。
- 额度：预占 `platforms.length`；适配器或 vault 缺失任一失败 → 全部 `rollback` 并返回脱敏 `SYNC_FAILED`/`VAULT_MISSING_COOKIE`；成功 `commit`。相同 `requestId` 已提交不重复扣费；已回滚 → `REQUEST_CONFLICT`。
- `briefing:generate`：`ledger.tier === "free"` → `PRO_PLAN_REQUIRED`；缺 BYOK Key → `MISSING_API_KEY`；上游失败 → `rollback` 后 `BRIEFING_FAILED`；成功 `commit` 1。
- `billing:activate`：通过注入的 `verifyLicenseToken(token)`（默认由 `verifyLicense` + 可选 `licenseSecret` 构造）校验；有效则 `ledger.setPlan(claims.tier, claims.monthlyQuota)` 并记住 claims；无效/未配置分别返回稳定错误，token 不入日志/错误。

## 4. File Contracts

| 文件 | 导出 / 职责 |
|---|---|
| `apps/desktop/src/shared/ipc-contract.ts` | Channel 联合类型、`IPC_CHANNELS`、`isIpcChannel`、`IpcResult`/`IpcError`/错误码、请求/响应 payload 类型。零 Electron 依赖。 |
| `apps/desktop/src/main/index.ts` | `DesktopIpcDependencies`、`DesktopServices`、`createIpcHandlers(deps)`、`createDesktopServices(options)`、`SECURE_WEB_PREFERENCES`、`secureWebPreferences(preloadPath)`、`LaunchDesktopAppOptions`、`LaunchResult`、`launchDesktopApp(options)`；保留现有 `startHeadlessCore` 且不在导入时启动。 |
| `apps/desktop/src/preload/index.ts` | `CreatorHubBridge`、`createPreloadApi(ipc)`、`installPreloadBridge(): boolean`；仅白名单转发；Electron 运行时用 `typeof require === "function"` 守卫后加载，纯 Node 导入安全。 |
| `apps/desktop/src/renderer/index.html` | 单页结构：`#platform-grid`、`#btn-sync-all`、`.btn-qr`、`#briefing-output`、`#billing-status`、`#llm-form`、`#api-key-list`、`#api-key-create`；CSP meta；`<link href="styles.css">`、`<script type="module" src="app.mjs">`；无内联脚本/远程资源。 |
| `apps/desktop/src/renderer/styles.css` | 响应式深色桌面布局，平台网格、卡片、状态徽章、表单、Key 列表；无 `@import` 远程字体。 |
| `apps/desktop/src/renderer/app.mjs` | 仅通过 `window.creatorhub.invoke` 访问 main；启动加载平台/计费/LLM/Key 状态；渲染使用 `textContent`/`createElement`；处理 `IpcResult` 并展示安全错误文案。 |
| `tests/electron-ipc.test.ts` | 启动器导入安全、fake electron 窗口选项、IPC handler 行为、preload 白名单、renderer 静态资产断言。 |

### 4.1 主进程关键签名

```ts
export interface DesktopIpcDependencies {
  vault: LocalCredentialVault;
  snapshotStore: SnapshotStore;
  briefingEngine: BriefingEngine;
  ledger: QuotaLedger;
  apiKeyStore: ApiKeyStore;
  getSnapshots?: () => Promise<AccountMetricSnapshot[]>;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
  verifyLicenseToken?: (token: string) => LicenseClaims | null;
  openApi?: { host: "127.0.0.1"; port: number };
  now?: () => Date;
}

export type IpcHandlers = {
  [C in IpcChannel]: (payload: unknown) => Promise<IpcResult<unknown>>;
};

export function createIpcHandlers(deps: DesktopIpcDependencies): IpcHandlers;

export function secureWebPreferences(preloadPath: string): {
  preload: string; contextIsolation: true; nodeIntegration: false;
  sandbox: true; webSecurity: true;
};

export interface LaunchDesktopAppOptions {
  deps?: DesktopIpcDependencies;
  importElectron?: () => Promise<unknown>;
  preloadPath?: string;
  rendererPath?: string;
  window?: { width: number; height: number; show: boolean };
}
export type LaunchResult =
  | { started: true }
  | { started: false; reason: "electron-unavailable" | "invalid-electron-module" };
export async function launchDesktopApp(options?: LaunchDesktopAppOptions): Promise<LaunchResult>;
```

- 默认 `syncPlatforms`：逐平台读取 `vault.getSecret("platform:<id>:cookie")` → `getPlatformAdapter(id).fetchMetrics(cookie)` → `snapshotStore.save(snapshot)`；缺 Cookie 抛可映射为 `VAULT_MISSING_COOKIE` 的错误。测试一律注入 `syncPlatforms`，避免网络。
- 默认 `verifyLicenseToken`：若提供 `licenseSecret` 则调用 `verifyLicense(token, secret, now())`；否则 handler 返回 `LICENSE_NOT_CONFIGURED`。不得硬编码 secret。
- `launchDesktopApp`：`await importElectron()` → 校验形态 → `await app.whenReady()` → 创建窗口（`secureWebPreferences` + 本地 renderer）→ 注册每个 channel 的 `ipcMain.handle`（handler 返回 `IpcResult`）→ `window-all-closed` 非 darwin 退出。窗口创建前不得触碰 `app`。
- 自动启动：模块底部仅当 `process.versions.electron` 存在时 `void launchDesktopApp()`；Node 测试中不发生。

### 4.2 Preload 关键签名

```ts
export interface CreatorHubBridge {
  readonly invoke: (channel: string, payload?: unknown) => Promise<unknown>;
}
export function createPreloadApi(ipc: { invoke(channel: string, payload?: unknown): Promise<unknown> }): CreatorHubBridge;
export function installPreloadBridge(): boolean; // Electron 运行时 exposeInMainWorld("creatorhub", ...)
```

- `createPreloadApi` 对非白名单 channel 返回 `Promise.resolve({ ok:false, error:{ code:"UNKNOWN_CHANNEL", message:"Unknown channel" } })`，不调用底层 `ipc.invoke`。
- 返回对象 `Object.freeze`；不挂载 `ipcRenderer`/`process`/`require`。

## 5. Acceptance Cases（均须实际执行）

1. **无 Electron 导入安全**：`node --test tests/electron-ipc.test.ts` 中 `await import("../apps/desktop/src/main/index.ts")` 与 preload 均不崩溃、不启动窗口/server；`launchDesktopApp({ importElectron: async () => { throw new Error("no electron") } })` 返回 `{ started:false, reason:"electron-unavailable" }`；返回字符串路径的 fake electron → `invalid-electron-module`。
2. **启动器安全接线**：注入 fake electron（记录 `BrowserWindow` 参数与 `ipcMain.handle`），`launchDesktopApp` 返回 `{ started:true }`；窗口 `webPreferences` 精确含 `contextIsolation:true`、`nodeIntegration:false`、`sandbox:true`、`webSecurity:true` 及 preload 路径；`loadFile` 指向 renderer；每个 `IPC_CHANNELS` 都注册了 handler。
3. **平台与同步额度原子性**：`platforms:list` 恰好返回 8 个 id（顺序同 `SUPPORTED_PLATFORMS`）；注入 `ledger("pro",2)` 同步 2 平台 → `remainingQuota===0` 且快照持久化；注入第二个平台失败 → 返回 `SYNC_FAILED`、额度恢复 2、无提交；未知平台 → `INVALID_PAYLOAD`；错误文本不含 Cookie。
4. **Vault / BYOK / 简报**：`vault:set` 只返回预览且序列化无明文；`llm:set-config` 后 `llm:get-config` 的 `configured` 与 `apiKeyPreview` 正确且无明文；Free 档 `briefing:generate` → `PRO_PLAN_REQUIRED` 且额度不变；Pro 档成功扣 1；上游抛错 → `BRIEFING_FAILED` 且回滚；失败消息不含 Key。
5. **License 与 API Key 管理**：注入 `verifyLicenseToken` 有效 claims → `billing:activate` 更新 tier/remaining 并返回 license；无效 token → `INVALID_LICENSE` 且账本不变；未配置 → `LICENSE_NOT_CONFIGURED`；`apikeys:issue` 返回一次性 `plainKey`，`apikeys:list` 仅脱敏字段且不含 `sha256`/明文，`apikeys:revoke` 后 `verify(plainKey)` 为 `null`。
6. **Preload 契约**：fake `ipc` 收到白名单 channel 的调用并原样返回；未知 channel 被拒绝且 fake `ipc.invoke` 调用次数为 0；桥对象被冻结、键集合仅为 `invoke`（及可选只读白名单），不含 `ipcRenderer`/`require`/`process`。
7. **Renderer 静态资产**：读取 `index.html`/`styles.css`/`app.mjs`：CSP 含 `default-src 'self'` 与 `connect-src 'none'`；引用本地 `styles.css` 与 `type="module"` 的 `app.mjs`；无内联脚本、无 `http://`/`https://` 远程资源；`app.mjs` 使用的每个 channel 字面量都在 `IPC_CHANNELS` 内，且包含同步、二维码、简报、计费、LLM、API Key 六类交互；`styles.css` 非空并有平台网格规则；`app.mjs` 不含 `eval(`、`new Function`、`innerHTML`。
8. **门禁与回归**：`npm run lint`、`npm test`（含新测试与既有 8 个测试文件）、`./scripts/verify.sh` 均退出码 0；`git grep` secret 扫描无命中；无新增运行时依赖。

## 6. Decisions / Risks

- **可测试性优先**：`createIpcHandlers`、`createPreloadApi`、`secureWebPreferences` 均为纯函数，Electron 仅出现在 `launchDesktopApp` 内部，满足 headless 测试。
- **动态导入约定**：主进程用 `import("electron")` 并做对象形态校验；preload 在 CJS 打包产物中用 `require("electron")`，靠 `typeof require` 守卫保证纯 Node 导入安全。
- **sandbox 与 preload 产物**：`sandbox:true` 下 Electron 要求 preload 为 CommonJS；本 Spec 约束源契约与安全选项，打包/产物格式作为后续构建任务，不在本次实现范围。
- **Vault 主密码**：默认从环境变量或会话随机口令构造，OS Keychain 集成与持久化密钥管理留待后续 Spec。
- **license 不落盘**：激活 claims 仅进程内保存；重启后回到 free，需重新激活，避免未加密持久化 token。
- **错误脱敏**：所有异常统一映射为稳定错误码与固定文案；不透传适配器/上游原始 `message`，避免秘密或内部 URL 泄漏。
