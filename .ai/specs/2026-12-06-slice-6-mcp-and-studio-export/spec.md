# Spec (Gate 1): MCP 图形化配置中心 + 公众号剪贴板 / 小红书 3:4 批量导出

- Date: 2026-12-06
- Workstream: `slice-6-mcp-and-studio-export`
- Branch (Actual): `feat/slice-6-mcp-and-studio-export`
- Status: approved（Gate 1；实现授权来自本次任务指令）
- Depends on: `2026-12-06-slice-1-core-and-mcp-hub`、`2026-12-06-slice-2-macos-win-shell`、`2026-12-06-slice-3-card-renderer-and-guardrail`
- Gate 0 anchors: `.ai/specs/00-prd-full.md` §3.1–§3.2、§4；`.ai/specs/01-tech-baseline.md`；`.ai/specs/02-macos-ui-v7-reference.md`
- PRD modules: 模块一（MCP 客户端配置中心，P0）+ 模块二（工坊渲染与实用导出，P0）

## 1. Goal & Non-Goals

**Goal**
1. **MCP 配置中心**：支持 Cherry Studio / Cursor 风格的 `mcpServers` JSON 一键导入，以及 Notion（Remote HTTP / Official stdio）、Google Docs、Filesystem 四个预设抽屉表单；兼容 `stdio` / `sse` / `streamableHttp`（`http` 作为 `streamableHttp` 的既有别名）。
2. **Secret 不落盘、不回传**：导入或保存时把 `env` / `headers` 中的敏感字段写入 `LocalCredentialVault`（key `mcp:<serverId>:<field>`），`<dataDir>/mcp-servers.json` 只保留 `${vault:mcp:<serverId>:<field>}`；渲染层仅看到 `configured` 与掩码预览，永不看到原值。
3. **连通性诊断**：`Test Connection` 使用独立 10s 超时执行 `initialize` + `tools/list`，返回稳定状态（连接成功 / 401 / ENOENT / 超时 / 网络错误），错误文本不回显 env/header 原值。
4. **严格 Pull-Only**：工具名或描述命中写入动词集（`create|write|update|delete|append|patch|move|archive|share|remove`）时，`tools/list` 标记 `enabled:false`，`callTool` 在协议层直接拒绝；UI 标灰并提示 Pull-Only。
5. **公众号富文本剪贴板**：新增全量内联 `style="..."` 的公众号 HTML 编译器（无 `<link>` / `<style>` / `class`），主进程 `clipboard.write({ html, text })` 写入 `text/html` + `text/plain` 回退；保留既有「复制 HTML 源码」按钮。
6. **图片边界预警**：Markdown 图片引用中，仅 `https://` 直接生成 `<img>`；本地路径、`http://`、`file://` 等生成占位文本并产生 `IMAGE_UNRESOLVED` WARN（不阻断）。
7. **小红书 3:4 批量导出**：1080×1440（1x）或 2160×2880（2x）画布；首卡 cover（大字居中 / 可选副标题 / 主题角标）与正文 body（左对齐 + 右下角页码）区分；PNG 目录导出 `01-<slug>.png`、`02-<slug>.png`…；纯 Node ZIP（store 模式，零依赖）输出 `<slug>-cards.zip`。
8. 全部新逻辑可在无 Electron 二进制、无显示器、无新增依赖的 headless `node --test` 中验证；现有测试保持全绿。

**Non-Goals**
- 不实现 OAuth 授权向导、MCP 服务器自动发现、工具级人工启用写入（Pull-Only 永久锁定，无 enable 开关）。
- 不实现图床上传 / 微信 `cgi-bin` 素材上传；P0 只做图片预检 WARN 与占位。
- 不实现真实小红书上传、草稿箱发布、排期、伴侣 PWA、DSH 插件接线；不改变 Draft-First 推送语义。
- 不渲染任意原始 HTML；公众号编译输入只接受 Markdown 子集，原始 HTML 继续转义。
- ZIP 不做 deflate 压缩，仅 store；不引入 `jszip` / `adm-zip` / 任何新 npm 依赖。
- 不修改 `apps/desktop/src/adapters/*`、`billing`、`license-server`、`quota-ledger`、`local-api`。
- 不在 `packages/core` 引入 `electron`；不给渲染层任何读取 Vault 原值的通道。
- 不新增设计 token 颜色以外的裸色；不引入橙色。

## 2. 现状与改动边界

已存在：
- `packages/core/src/mcp-client/`：`McpClientManager`（stdio/http、initialize、tools/list、tools/call、vault token 注入）、`MCP_PRESETS`（Notion/Google Docs 内容解析）。
- `packages/core/src/vault/credential-vault.ts`：AES-256-GCM `LocalCredentialVault`。
- `packages/core/src/studio/`：Markdown 子集、3:4 卡片、公众号内联 HTML、Guardrail、Draft-First。
- `apps/desktop/src/main/index.ts`：同步读取 `<dataDir>/mcp-servers.json`（当前为数组）、26 个 IPC channel。
- `apps/desktop/src/renderer/`：工坊 MCP 导入表单、卡片预览、公众号源码、预检、推送；无配置抽屉、无批量导出。

本切片只做增量扩展，保持既有 API 语义与测试默认值不变。

## 3. 模块一：MCP 配置中心契约

### 3.1 类型与导入 Schema

`packages/core/src/mcp-client/types.ts`：

```ts
export type McpTransportKind = "stdio" | "sse" | "streamableHttp" | "http";

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransportKind;
  command?: string;
  args?: string[];
  env?: Record<string, string>;      // 值可为 ${vault:<key>} 占位符
  url?: string;
  headers?: Record<string, string>;  // 值可为 ${vault:<key>} 占位符
  vaultKeyId?: string;               // 既有单 token 兼容路径
  tokenEnv?: string;
  preset?: McpPresetId;
}

export interface McpServerSummary {
  id: string;
  name: string;
  transport: McpTransportKind;
  configured: boolean;               // 所有 vault 占位符均可解析
  preset?: McpPresetId;
  credentialPreview?: string;        // 仅掩码，如 "ntn_****"
}

export interface McpToolDescriptor {
  name: string;
  description?: string;
  inputSchema?: unknown;
  enabled?: boolean;                 // listTools 返回时必填
}
```

导入 JSON 接受两种形态：

```json
{
  "mcpServers": {
    "notion": {
      "type": "streamableHttp",
      "url": "https://mcp.notion.com/mcp",
      "headers": { "Authorization": "Bearer ntn_live_xxx" }
    },
    "google-docs": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-gdrive"],
      "env": { "GOOGLE_OAUTH_TOKEN": "ya29.xxx" }
    }
  }
}
```

规则：
- 也接受既有磁盘数组 `McpServerConfig[]`（向后兼容）；导入仅接受上述 map，或数组。
- `type` 缺省：有 `command` → `stdio`；有 `url` → `streamableHttp`。
- `sse` / `streamableHttp` / `http` 均需合法 `http(s)` URL；`stdio` 需非空 `command`。
- `id` 1–128 字符，禁止空白、`/`、`\`、`..`、控制字符；单次导入 ≤ 64 个服务器；重名视为更新（upsert）。
- 任意一条非法则整批 `MCP_INVALID_JSON`，不写半批。

### 3.2 Secret 提取、Vault 与磁盘格式

新 `packages/core/src/mcp-client/config.ts`（纯函数 + 注入 vault 接口）：

```ts
export const MCP_SERVERS_FILE = "mcp-servers.json";
export const VAULT_REF_PREFIX = "${vault:";

export function isSensitiveField(name: string): boolean;
export function vaultKeyFor(serverId: string, field: string): string; // mcp:<id>:<field>
export function protectConfigSecrets(
  config: McpServerConfig,
  vault: { setSecret(keyId: string, value: string): unknown },
): { config: McpServerConfig; extracted: string[] };
export function resolveConfigSecrets(
  config: McpServerConfig,
  vault: { getSecret(keyId: string): string | null },
): McpServerConfig; // 缺 secret 抛 McpClientError("missing_credential")
export function parseMcpServersDocument(raw: string): McpServerConfig[];
export function serializeMcpServers(configs: McpServerConfig[]): string;
```

- 敏感字段：字段名大小写不敏感地精确匹配 `Authorization`、`Cookie`，或包含 `TOKEN` / `KEY` / `SECRET` / `COOKIE` / `PASSWORD`。
- 占位符格式固定 `${vault:mcp:<serverId>:<field>}`；已是占位符的值不重复写 Vault。
- 掩码：沿用 `LocalCredentialVault` 的 `prefix` 预览（如 `ntn_****`），不修改 Vault 存储格式。
- 磁盘写入 `<dataDir>/mcp-servers.json` 的仍是数组；**任何磁盘内容与 IPC 返回都不得出现原值**。
- 启动读取兼容数组与 `{ "mcpServers": { ... } }`。

### 3.3 Manager 能力

`McpClientManager` 增量 API（既有 `registerServer/listServers/listTools/callTool/fetchDocumentAsDraft/close` 保持）：

```ts
upsertServer(config: McpServerConfig): McpServerSummary; // 已存在则替换并关闭旧 transport
removeServer(id: string): boolean;                       // 关闭 transport
listConfigs(): McpServerConfig[];                        // 返回占位符版本，可直接落盘
async testConnection(id: string): Promise<McpConnectionTestResult>;
async listTools(id: string): Promise<McpToolDescriptor[]>; // 每项含 enabled
```

- `#connect` 前调用 `resolveConfigSecrets`，把解析后的 `env`/`headers` 交给 transport；Vault 原值只存在于进程内存与请求构造期。
- 既有 `vaultKeyId` + `tokenEnv` 单 token 路径保留，与新的占位符路径共存。
- `testConnection` 使用**临时 transport**（不复用连接池），10s 超时（构造注入 `testTimeoutMs` 默认 `10_000`），流程 `initialize` → `notifications/initialized` → `tools/list`，`finally` 关闭。
- 状态映射：

```ts
export type McpConnectionStatus =
  | "connected" | "auth_failed" | "spawn_failed" | "timeout"
  | "network_error" | "rpc_error" | "invalid_response";

export interface McpConnectionTestResult {
  status: McpConnectionStatus;
  toolCount: number;
  tools: McpToolDescriptor[];
  elapsedMs: number;
}
```

HTTP 401/403 → `auth_failed`；子进程 ENOENT/spawn 失败 → `spawn_failed`；超时 → `timeout`；其余网络/协议错误分别映射。结果不含命令、env、header、token 或 stderr 原文。

### 3.4 传输

- `stdio`：既有 `StdioMcpTransport`。
- `http` / `streamableHttp`：既有 `HttpMcpTransport`（POST JSON-RPC）；若响应 `Content-Type: text/event-stream`，解析首个匹配 id 的 `data:` JSON-RPC 结果。
- `sse`：新 `SseMcpTransport`（legacy HTTP+SSE）：
  - `GET url`，`Accept: text/event-stream`，解析 `endpoint` 事件得到消息 POST 地址（相对 URL 解析）；
  - `request` 向 endpoint POST JSON-RPC，响应从 SSE 流按 `id` 匹配；支持 10s/可配置超时、关闭时 abort reader 并拒绝所有 pending；
  - 认证 header 只在主进程内存中注入。
- 所有传输在错误信息中复用 `redactSecrets`，永不包含 token。

### 3.5 Pull-Only

`packages/core/src/mcp-client/pull-only.ts`：

```ts
export const PULL_ONLY_VERBS = [
  "create", "write", "update", "delete", "append",
  "patch", "move", "archive", "share", "remove",
] as const;

// 词首/命名空间边界命中，覆盖 "create_page" / "notion_delete_page" / "Update a page"
export const WRITE_TOOL_PATTERN: RegExp;

export function isWriteCapableTool(tool: { name: string; description?: string }): boolean;
```

- `listTools` 对每个工具计算 `enabled = !isWriteCapableTool(tool)`，并缓存描述用于 `callTool` 二次判断。
- `callTool` 在发送前检查：命中即抛 `McpClientError("pull_only_blocked")`，不产生网络/子进程请求。
- 无「启用写入」API；UI 只展示灰态与固定提示「本应用遵循 Pull-Only 原则，已禁用外部写入能力」。

### 3.6 预设

新 `packages/core/src/mcp-client/server-presets.ts`（数据定义，不含真实 token）：

| Preset id | 类型 | 模板 |
|---|---|---|
| `notion-remote` | `streamableHttp` | `url=https://mcp.notion.com/mcp`，header `Authorization`（secret） |
| `notion-stdio` | `stdio` | `npx -y @notionhq/notion-mcp-server`，env `NOTION_API_KEY`（secret） |
| `google-docs` | `stdio` | `npx -y @modelcontextprotocol/server-gdrive`，env `GOOGLE_OAUTH_TOKEN`（secret） |
| `filesystem` | `stdio` | `npx -y @modelcontextprotocol/server-filesystem <dir>`（path 必填，无 secret） |

```ts
export interface McpServerPresetView {
  id: string;
  label: string;
  transport: McpTransportKind;
  fields: Array<{
    key: string;
    label: string;
    kind: "text" | "secret" | "path";
    required: boolean;
    placeholder?: string;
  }>;
}
```

### 3.7 IPC 与 UI

`apps/desktop/src/shared/ipc-contract.ts` 新增 channel：

| Channel | 请求 | 成功 data |
|---|---|---|
| `mcp:list-servers` | 无 | `{ servers: McpServerSummary[]; presets: McpServerPresetView[] }` |
| `mcp:import-json` | `{ json: string }` | `{ imported: McpServerSummary[] }` |
| `mcp:save-server` | `{ server: McpServerConfig; secrets?: Record<string,string> }` | `{ server: McpServerSummary }` |
| `mcp:remove-server` | `{ id: string }` | `{ id: string; removed: boolean }` |
| `mcp:test-connection` | `{ id: string }` | `McpConnectionTestResult` |
| `mcp:list-tools` | `{ id: string }` | `{ serverId: string; tools: McpToolDescriptor[] }` |

新增错误码：`MCP_INVALID_JSON`、`MCP_UNKNOWN_SERVER`、`MCP_SECRET_MISSING`。既有 `MCP_NOT_CONFIGURED` / `MCP_IMPORT_FAILED` 保留。

UI（`index.html` + `app.mjs` + `styles.css`）：
- 工坊与账号各一个「管理 MCP」按钮（`#btn-open-mcp-workshop` / `#btn-open-mcp-accounts`），打开同一 `#mcp-drawer`（`role="dialog"`，`aria-modal`）。
- 抽屉内容：JSON 粘贴框 `#mcp-json-input` + `#btn-mcp-import-json`；预设卡片 `#mcp-preset-list`；动态表单 `#mcp-preset-form`（secret 字段 `type=password`，保存后清空）；服务器列表 `#mcp-server-list`（名称、传输、`已配置/未配置`、测试连接、移除）；工具列表 `#mcp-tool-list`（写入工具灰态 + Pull-Only 提示）。
- 渲染层只使用 `textContent` / `createElement`；禁止 `innerHTML`、`eval`、`new Function`、内联 style/script；所有颜色来自 `design-tokens.css`。
- 测试连接中文徽章：`已连接 · 发现 N 个只读工具` / `认证失败 (401)` / `进程启动失败 (ENOENT)` / `连接超时` / `网络错误`。

## 4. 模块二：工坊导出契约

### 4.1 公众号内联编译器

`packages/core/src/studio/wechat-theme.ts` 扩展：

```ts
export interface WechatCompiledDocument {
  html: string;
  text: string;      // plainText(parseMarkdown(markdown))，作为 text/plain 回退
  warnings: GuardrailFinding[];
}

export function compileWechatHtml(options: {
  markdown: string;
  title?: string;
  theme: StudioTheme;
  tokens: TokenMap;
}): WechatCompiledDocument;
```

- 对 h1–h6、p、blockquote、ul/ol/li、pre/code、hr、strong、em、a、img **逐节点写内联 `style="..."`**；不含 `class`、`<link>`、`<style>`、`<script>`。
- 颜色只取 token map（`--studio-*`）；字体栈固定系统字体。
- 原始 HTML 继续由 `escapeHtml` 转义；链接只允许 `https?://`。
- 图片：`![alt](https://...)` → `<img src="..." alt="..." style="max-width:100%;height:auto;display:block;margin:16px 0;" />`；非 https → 安全占位 `<span style="...">[图片：alt]</span>` + WARN。
- 保留 `renderWechatHtml` 作为兼容包装（等价于 `compileWechatHtml().html`）。

### 4.2 图片预检

新 `packages/core/src/studio/images.ts`：

```ts
export interface MarkdownImageRef {
  alt: string;
  src: string;
  resolved: boolean; // 仅 https:// 视为可直接粘贴
}
export function scanMarkdownImages(markdown: string): MarkdownImageRef[];
```

`guardrail.ts` 扩展：
- `GuardrailCode` 增加 `"IMAGE_UNRESOLVED"`，severity `warn`。
- `runGuardrail` 对每个未解析图片追加 finding，`message` 含「检测到本地或非 HTTPS 图片，粘贴到公众号后需手动拖入或配置图床」；`counts.warn` 增加，`ok` 不受影响（仍是 block 数为 0）。
- 微信编译与 Guardrail 共用 `scanMarkdownImages`，避免两套规则漂移。

### 4.3 卡片尺寸、封面与正文页

`card-renderer.ts`：

```ts
export type CardPageScale = 1 | 2;
export const CARD_BASE_WIDTH = 1080;
export const CARD_BASE_HEIGHT = 1440;

export interface CardPage {
  index: number;
  kind: "cover" | "body";
  scale: CardPageScale;
  width: number;   // 1080 * scale
  height: number;  // 1440 * scale
  title?: string;
  subtitle?: string;
  blocks: MarkdownBlock[];
}

export function buildCardPages(options: {
  markdown: string;
  title?: string;
  subtitle?: string;
  theme?: StudioTheme;
  scale?: CardPageScale;
}): CardPage[];
```

- 第一页 `kind:"cover"`，其余 `"body"`；`scale` 默认 `1`。
- cover：大字居中标题、可选副标题、右上角主题角标（Apple/Paper/Ink）、无页码。
- body：左对齐结构化排版，右下角页码 `${index + 1} / ${total}`。
- `renderCardPageHtml` 使用 `page.width/height/scale` 生成页面尺寸与等比字号，不再写死 1080/1440；颜色仍只取 `--studio-*` token。
- 既有 `CARD_WIDTH` / `CARD_HEIGHT` 保持导出为 1080/1440，避免破坏旧测试。

### 4.4 PNG / ZIP 导出

新 `packages/core/src/studio/export.ts`（纯函数，`node:` 之外零依赖）：

```ts
export function slugifyFileName(title: string | undefined, fallback?: string): string;
export function buildCardFileNames(slug: string, count: number): string[]; // 01-<slug>.png ...
export function decodePngDataUrl(dataUrl: string): Uint8Array;             // data:image/png;base64,...
```

新 `packages/core/src/studio/zip.ts`：

```ts
export interface ZipEntry { name: string; data: Uint8Array; date?: Date }
export function createZipArchive(entries: ZipEntry[]): Uint8Array;
```

- ZIP：store（method 0），UTF-8 文件名（general purpose bit 11），CRC-32，local file header + central directory + EOCD；拒绝空名、`..`、绝对路径、重复名。
- 导出文件名：`01-<slug>.png`，`02-<slug>.png`…；ZIP：`<slug>-cards.zip`；`slug` 仅保留字母/数字/中文/`-`/`_`，截断 40 字符，空则 `card`。
- 单次导出上限 200 页，超出 `EXPORT_FAILED`。

### 4.5 主进程编排与 IPC

`apps/desktop/src/main/studio.ts` 依赖新增（全部可选，便于 headless 测试）：

```ts
clipboard?: { write(data: { text: string; html?: string }): void };
chooseDirectory?: () => Promise<string | null>;
writeFile?: (path: string, data: Uint8Array) => Promise<void>;
revealPath?: (path: string) => void;
now?: () => Date;
```

新增 channel：

| Channel | 请求 | 成功 data |
|---|---|---|
| `studio:copy-wechat` | `{ draftId? \| markdown; title?; theme }` | `{ copied: true; html: string; warnings: GuardrailFinding[] }` |
| `studio:export-cards` | `{ draftId? \| markdown; title?; theme; scale: 1\|2; format: "png"\|"zip" }` | `{ cancelled: false; directory: string; files: string[]; zipPath?: string; pageCount: number; scale: 1\|2 } \| { cancelled: true }` |
| `studio:reveal-export` | `{ path: string }` | `{ revealed: true }` |

新增错误码：`CLIPBOARD_UNAVAILABLE`、`EXPORT_FAILED`、`PATH_NOT_ALLOWED`。

语义：
- `studio:copy-wechat`：解析草稿或 markdown → `loadThemeTokens` → `compileWechatHtml` → `clipboard.write({ html, text })`；无 clipboard → `CLIPBOARD_UNAVAILABLE`。响应 html 仅供预览，无秘密。
- `studio:export-cards`：`chooseDirectory` 取消 → `{ cancelled:true }`；未注入 capture → `EXPORT_FAILED`；逐页 `captureCardHtml` 得 data URL → `decodePngDataUrl` → 按 `buildCardFileNames` 写入目录；ZIP 模式用 `createZipArchive` 写单文件。成功后返回路径并把文件路径登记到模块级 allowlist。
- `studio:reveal-export`：仅允许 allowlist 中路径（或其后代），调用 `revealPath`（Electron `shell.showItemInFolder`）；否则 `PATH_NOT_ALLOWED`。
- `launchDesktopApp` 注入 Electron `clipboard`、`dialog.showOpenDialog({ properties:["openDirectory","createDirectory"] })`、`shell.showItemInFolder`；`fs.promises.writeFile` 作为默认 writer。

### 4.6 导出 UI

工坊「卡片渲染」区新增：
- `#card-scale`（`1x（1080×1440）` / `2x（2160×2880 HD）`）；
- `#btn-export-png`、`#btn-export-zip`、`#btn-open-export`、`#export-status`；
- 导出使用当前选中草稿或编辑器 Markdown + 当前主题 / 倍率；成功后显示目录/文件名并启用「在访达中打开」；
- 公众号区新增 `#btn-copy-wechat-rich`（带样式复制），保留 `#btn-copy-wechat`（复制源码）；成功后提示「已复制公众号排版，请到公众号后台按 Cmd+V / Ctrl+V 粘贴」，有 WARN 时显示数量。

## 5. 安全、边界与质量红线

- `packages/core` 零 `electron` 导入；`adapters/*` 不引入 `billing`。
- 渲染层无 Vault 读取通道；`mcp:*` 响应 JSON 中不得出现 token/env/header 原值；错误不拼接上游 stderr。
- 文件名与 ZIP entry 做路径穿越清洗；`reveal-export` 只接受本次导出 allowlist。
- `clipboard.write` 只接收用户当前 Markdown 渲染结果，不读取剪贴板。
- 零新增 npm 依赖；`package.json` / `package-lock.json` 不变；TS 仅可擦除语法（无 `enum` / `namespace` / 构造函数参数属性）。
- 所有新样式只消费 `design-tokens.css`；`packages/core/src/studio` 与 `packages/core/src/mcp-client` 无裸色。
- 测试全部 headless：本地 HTTP server、fake Electron capture、fake clipboard/dialog/shell、临时目录。

## 6. File Contracts

### New
- `packages/core/src/mcp-client/config.ts` — JSON 解析、secret 提取/解析、序列化。
- `packages/core/src/mcp-client/pull-only.ts` — 写入动词识别。
- `packages/core/src/mcp-client/server-presets.ts` — 四预设定义。
- `packages/core/src/studio/images.ts` — Markdown 图片扫描。
- `packages/core/src/studio/export.ts` — slug/文件名/PNG data URL 解码。
- `packages/core/src/studio/zip.ts` — 纯 Node ZIP writer。
- `apps/desktop/src/main/vault-bootstrap.ts` — 桌面 Vault passphrase 持久化（safeStorage 可注入；不可用时 session-only）。
- `tests/mcp-config-center.test.ts`、`tests/studio-export.test.ts`。

### Modified
- `packages/core/src/mcp-client/types.ts`、`manager.ts`、`transports.ts`、`errors.ts`、`index.ts`
- `packages/core/src/studio/wechat-theme.ts`、`guardrail.ts`、`card-renderer.ts`、`index.ts`
- `apps/desktop/src/shared/ipc-contract.ts`
- `apps/desktop/src/main/index.ts`、`studio.ts`、`card-capture.ts`（仅 scale 兼容，如需）
- `apps/desktop/src/renderer/index.html`、`app.mjs`、`ui-state.mjs`、`styles.css`
- `tests/mcp-client.test.ts`、`tests/electron-ipc.test.ts`、`tests/renderer-shell.test.ts`（计数/形状断言）
- `scripts/check-erasable.mjs`（仅在新增受检目录/规则时）

## 7. Acceptance Cases（headless，可执行）

1. **JSON 导入 + 脱敏**
   - 输入含 `headers.Authorization = "Bearer ntn_live_secret_1234"` 与 `env.GOOGLE_OAUTH_TOKEN = "ya29.secret"` 的 `mcpServers` map。
   - 断言：`serializeMcpServers` / 磁盘 `<dataDir>/mcp-servers.json` 不含两个原值；含 `${vault:mcp:notion:Authorization}`、`${vault:mcp:google-docs:GOOGLE_OAUTH_TOKEN}`；Vault `getSecret` 返回原值；`mcp:list-servers` 响应 JSON 不含原值且 `configured:true`；重开 manager + 同一 Vault 可解析并连接。
2. **Test Connection**
   - fake stdio/HTTP 服务器：成功 → `connected`、`toolCount` 正确、耗时 < 10s；HTTP 401 → `auth_failed`；命令不存在 → `spawn_failed`；永不响应（注入 `testTimeoutMs: 50`）→ `timeout`；结果字符串不含 token/env。
3. **Pull-Only**
   - `tools/list` 含 `create_page`、`notion_delete_page`、`update_thing`、`remove_thing`、`search`；断言前四者 `enabled:false`，`search` `enabled:true`；`callTool("create_page")` 抛 `pull_only_blocked` 且 fake server 对应用 0 次收到请求；`search` 正常返回。
4. **公众号剪贴板 + 图片 WARN**
   - `compileWechatHtml` 输出所有块含 `style="`，不含 `<link`、`<style`、`class=`；`![图](https://cdn.example/a.png)` 生成 `<img`；`![本地](./a.png)` 与 `http://...` 生成占位并产生 `IMAGE_UNRESOLVED`（warn，不阻断）。
   - `studio:copy-wechat` 调用 fake clipboard 恰好一次，payload `{ html, text }` 与编译结果一致；无 clipboard 时 `CLIPBOARD_UNAVAILABLE`。
5. **3:4 倍率 + 封面/正文 + 导出**
   - 3 页 Markdown：scale 1 → 每页 1080×1440，首页 `kind:"cover"`，第二页 body 含 `2 / 3`；scale 2 → 2160×2880。
   - fake capture 返回合法 1×1 PNG data URL：PNG 导出写 `01-<slug>.png`…，字节等于解码结果；ZIP 导出含 `PK\x03\x04`、中央目录、正确文件名/长度/CRC；无新依赖。
   - `chooseDirectory` 取消 → `{cancelled:true}` 且零写入；`reveal-export` 拒绝非本次导出路径。
6. **契约与 UI 静态**
   - IPC channel 数从 26 增至 35，错误码从 25 增至 31；`isIpcChannel` 拒绝未知值。
   - `index.html` 含 `#mcp-drawer`、`#mcp-json-input`、`#mcp-preset-list`、`#mcp-server-list`、`#mcp-tool-list`、`#btn-open-mcp-*`、`#card-scale`、`#btn-export-png/zip`、`#btn-copy-wechat-rich`；`app.mjs` 无 `innerHTML`/`eval`；`styles.css` 无裸色/橙色；`packages/core` 无 electron 导入。

## 8. 完成门槛

- `npm run lint`、`npm run typecheck`、`npm test`、`npm run build`、`./scripts/verify.sh` 全部退出码 0。
- 新增测试覆盖 §7 六项；既有测试仅按契约计数/形状做必要更新。
- 零新增 npm 依赖；secret 扫描无命中；Gate 1.5 独立只读复核通过。
- 若未实际启动 Electron GUI，明确记录「视觉证据未采集」；离屏捕获与剪贴板由 fake 单测覆盖。
