# Spec: 8 平台适配器、本地快照与每日 AI 简报引擎

- Date: 2026-12-06
- Workstream: `adapters-and-briefing`
- Status: draft (等待人工批准后实现)
- Depends on: `2026-12-05-quota-and-api-access`（沿用 `PlatformId`、`AccountMetricSnapshot`、`SUPPORTED_PLATFORMS`）

## 1. Goal & Non-Goals

**Goal**
1. 在 `apps/desktop/src/adapters/` 为 8 个平台提供统一 `BasePlatformAdapter` 契约与独立适配器：`douyin`、`xiaohongshu`、`wechat-mp`、`wechat-channels`、`woshipm`、`sspai`、`uisdc`、`x`。
2. 每个适配器输出可被 Electron 主进程直接消费的登录窗口元数据（URL、持久化 partition、UA、Cookie 域、安全 webPreferences），不在适配器内创建窗口。
3. 每个适配器提供确定性 fixture 解析，输入为仓库内固定 JSON，输出唯一 `AccountMetricSnapshot`。
4. 新增线程安全、原子落盘的本地快照仓库 `apps/desktop/src/core/snapshot-store.ts`，每个平台仅保留最新一条。
5. 新增 BYOK（用户自带 API Key）每日简报引擎 `apps/desktop/src/core/briefing-engine.ts`，OpenAI-compatible Chat Completions，可注入 `fetch` 与时钟，离线可测。
6. 全部新增行为由 `node:test` 覆盖，保留现有 3 个测试且不改其语义。

**Non-Goals**
- 不实现真实登录/OAuth、验证码、风控对抗或真实平台接口联调；fixture 是形状契约，不是线上抓包。
- 不实现发布/评论/回复协议；发布能力留待后续独立 Spec。
- 不在适配器内 `import` Electron 运行时或创建 `BrowserWindow`；只产出元数据。
- 适配器不读取凭证仓、不接触 license、不 import/reference `billing`；Cookie 仅作为方法参数传入。
- 不改变 `quota-ledger`、`local-api`、`license-server` 的现有响应与额度语义；本工作流不接线 UI。
- 测试不发起网络请求，不调用真实 LLM；不引入新的运行时依赖。

## 2. 边界与不变量

- **依赖白名单**：`adapters/*` 仅可 import `node:*`、`./platforms.ts`、`./base-adapter.ts`、同目录适配器；不得出现字符串 `billing`（含注释/错误信息）；不得 import `../vault/*`、`../billing/*`、`../api-server/*`、`electron`。
- **可擦除语法**：仅使用 Node 24 原生类型剥离可执行语法；禁止 `enum`、`namespace`、构造函数参数属性（`constructor(private x)`）、`import x = require()`；相对导入一律带 `.ts` 扩展名。以 `npm test` 实际执行全部新模块作为证据（当前环境无 `tsc`）。
- **凭证红线**：任何错误 `message`/返回值/快照 JSON 不得包含 session cookie、API Key 或请求体原文；错误只含平台、字段路径、HTTP 状态。
- **解析安全**：fixture 只经 `JSON.parse` + 字段白名单读取；禁止 `eval`/`Function`/DOM 执行。
- **登录窗口安全**：元数据固定 `nodeIntegration: false`、`contextIsolation: true`、`sandbox: true`，`partition = persist:creatorhub-<platform>`。
- **确定性**：给定同一 fixture、`capturedAt`、snapshot 集合，输出逐字节一致（提示词排序稳定、无随机 ID、无当前时间隐式读取）。

## 3. File Contracts

| 文件 | 导出/职责 |
|---|---|
| `adapters/platforms.ts` | 保留现有 `PlatformId`、`PlatformDescriptor`、`AccountMetricSnapshot`、`PlatformAdapter`、`SUPPORTED_PLATFORMS`；允许仅追加类型，不改现有值/顺序。 |
| `adapters/base-adapter.ts` | `BasePlatformAdapter`、`AdapterDefinition`、`AdapterFetchOptions`、`LoginWindowMetadata`、`ADAPTER_USER_AGENT`、`AdapterInputError`、`AdapterHttpError`、`AdapterParseError`。 |
| `adapters/{douyin,xiaohongshu,wechat-mp,wechat-channels,woshipm,sspai,uisdc,x}.ts` | 各导出一个 `PascalCase` 适配器类，继承 `BasePlatformAdapter`，提供 `metricsUrl`、`loginUrl`、`cookieDomains` 与 `parseFixture`。 |
| `adapters/index.ts` | `PLATFORM_ADAPTERS: Readonly<Record<PlatformId, BasePlatformAdapter>>`、`getPlatformAdapter(id)`；注册表必须完整覆盖 8 平台。 |
| `core/snapshot-store.ts` | `SnapshotStore`、`SnapshotStoreOptions`、`SnapshotQuery`、`SnapshotStoreError`。 |
| `core/briefing-engine.ts` | `BriefingEngine`、`BriefingByokConfig`、`LlmClient`、`DailyBriefing`、`buildBriefingPrompt`、`createOpenAiCompatibleClient`、`MissingApiKeyError`、`BriefingConfigError`、`BriefingUpstreamError`。 |
| `tests/adapters.test.ts` | 注册表、登录元数据、8 组 fixture 解析、fetch 注入与错误脱敏。 |
| `tests/snapshot-store.test.ts` | 落盘/重载、按平台 upsert、排序、并发写、损坏文件报错。 |
| `tests/briefing-engine.test.ts` | 提示词确定性、空数据短路、缺 Key、BYOK 请求头、上游错误与 Key 不泄漏。 |
| `tests/fixtures/adapters/<platform>.json` | 每平台一个固定 JSON fixture（形状见 §3.3）。 |

### 3.1 `BasePlatformAdapter` 契约

```ts
interface AdapterDefinition {
  descriptor: PlatformDescriptor; // 必须与 SUPPORTED_PLATFORMS 项一致
  metricsUrl: string;             // https URL；临时占位，真实联调不在本 Spec
  loginUrl: string;               // https URL，仅用于登录窗口
  cookieDomains: readonly string[]; // 以 "." 开头的域
}
interface AdapterFetchOptions { fetchImpl?: typeof fetch; now?: () => Date; timeoutMs?: number }
interface LoginWindowMetadata {
  platform: PlatformId; url: string; partition: string; userAgent: string;
  cookieDomains: string[];
  window: { width: number; height: number; show: false; webPreferences: {
    partition: string; nodeIntegration: false; contextIsolation: true; sandbox: true;
  } };
}
abstract class BasePlatformAdapter implements PlatformAdapter {
  readonly descriptor: PlatformDescriptor;
  getLoginWindowMetadata(): LoginWindowMetadata;
  abstract parseFixture(fixture: string, capturedAt: string): AccountMetricSnapshot;
  fetchMetrics(sessionCookie: string, options?: AdapterFetchOptions): Promise<AccountMetricSnapshot>;
}
```

`fetchMetrics`：空 Cookie 抛 `AdapterInputError`；GET `metricsUrl`，带 `Cookie` 与 `User-Agent`；2xx 文本交 `parseFixture(..., now().toISOString())`；非 2xx 抛 `AdapterHttpError`（仅 status）。所有错误不拼接 Cookie/响应体。
`parseFixture`：非 JSON、缺字段、负数/非整数、空账号名、非法 `capturedAt` 均抛 `AdapterParseError`（含平台与字段路径）。`syncedAt` 必须等于传入的 `capturedAt`。

### 3.2 Fixture 形状（只读键，多余键忽略）

| platform | fixture 必备键 → snapshot 映射 |
|---|---|
| douyin | `user.nickname`→accountName；`stats.follower_count`→followers；`metrics.play_count_7d`→viewsLast7d |
| xiaohongshu | `data.nickname`；`data.fans`；`data.weekly_views` |
| wechat-mp | `account.nick_name`；`stat.total_followers`；`stat.weekly_reads` |
| wechat-channels | `finder.nickname`；`stat.followers`；`stat.plays_7d` |
| woshipm | `author.name`；`fans`；`article_views_7d` |
| sspai | `user.nickname`；`followers`；`matrix.views_7d` |
| uisdc | `member.name`；`followers`；`works.views_7d` |
| x | `data.name`；`data.public_metrics.followers_count`；`stats.impressions_7d` |

### 3.3 `SnapshotStore` 契约

```ts
interface SnapshotStoreOptions { filePath: string; now?: () => Date }
interface SnapshotQuery { platform?: PlatformId; limit?: number }
class SnapshotStore {
  constructor(options: SnapshotStoreOptions);
  save(snapshot: AccountMetricSnapshot): Promise<void>;  // 按 platform upsert
  list(query?: SnapshotQuery): Promise<AccountMetricSnapshot[]>;
  latestByPlatform(): Promise<Partial<Record<PlatformId, AccountMetricSnapshot>>>;
}
```

- 磁盘格式 `{ "version": 1, "snapshots": AccountMetricSnapshot[] }`；文件不存在视为空集，父目录首次写入时递归创建。
- 写入原子化（同目录临时文件 + rename），写入串行化；8 个平台并发 `save` 后重载不得丢数据。
- `list` 按 `syncedAt` 降序、同时间按 platform 升序；`limit <= 0` 返回 `[]`；返回深拷贝，调用方修改不影响仓库。
- 校验同 `parseFixture` 的数值/时间规则，非法输入抛 `SnapshotStoreError`；JSON 损坏或版本不符抛 `SnapshotStoreError`，不得静默清空。快照类型不包含 Cookie/API Key 字段。

### 3.4 `BriefingEngine` 契约

```ts
interface BriefingByokConfig { apiKey: string; model: string; baseUrl?: string; temperature?: number; maxTokens?: number; timeoutMs?: number }
interface LlmClient { complete(prompt: string, config: BriefingByokConfig): Promise<string> }
type DailyBriefing = { status: "generated" | "no_data"; generatedAt: string; model: string; summary: string; sourceCount: number };
class BriefingEngine { constructor(client: LlmClient, now?: () => Date); generate(snapshots: AccountMetricSnapshot[], config: BriefingByokConfig): Promise<DailyBriefing>; }
buildBriefingPrompt(snapshots: AccountMetricSnapshot[]): string;
createOpenAiCompatibleClient(fetchImpl?: typeof fetch): LlmClient;
```

- `buildBriefingPrompt`：按 `SUPPORTED_PLATFORMS` 顺序；同平台重复时保留 `syncedAt` 最新一条；文本仅含 displayName/id/accountName/followers/viewsLast7d/syncedAt；无随机值。
- `generate`：`apiKey`/`model` 去空格后为空分别抛 `MissingApiKeyError` / `BriefingConfigError`，且在联网前失败；`snapshots` 为空返回 `status:"no_data"`、`sourceCount:0`、固定中文摘要，且不调用 `LlmClient`。
- `createOpenAiCompatibleClient`：POST `${baseUrl 去尾斜杠}/chat/completions`（默认 `https://api.openai.com/v1`），`Authorization: Bearer <apiKey>`、`Content-Type: application/json`；body 含 `model`、system+user messages、`temperature` 默认 0.2、`max_tokens` 默认 800；超时默认 20s；读取 `choices[0].message.content`。非 2xx、无内容、JSON 异常抛 `BriefingUpstreamError`（仅状态/原因，不含 Key）。
- API Key 只可出现在请求头；不得出现在 prompt、`DailyBriefing`、错误 message 或任何日志中。模块不打印日志。

## 4. Acceptance Cases（均须实际执行）

1. **注册表与登录元数据**：`node --test tests/adapters.test.ts` 断言 8 个 id 与 `SUPPORTED_PLATFORMS` 完全一致、均 `instanceof BasePlatformAdapter`；每个 `getLoginWindowMetadata()` 的 `partition` 为 `persist:creatorhub-<id>`，URL 为 `https:`，且三个安全开关均为安全值。
2. **fixture 确定性**：同一 fixture + `capturedAt` 连续解析两次 `deepEqual`；8 平台映射值与 §3.2 一致；缺字段/负数/坏 JSON 抛 `AdapterParseError`，错误文本不含 fixture 原文。
3. **fetch 注入与脱敏**：注入 fake `fetch`，断言请求带 `Cookie: session=<secret>` 与 UA；返回 fixture 时得到快照；返回 500 时抛 `AdapterHttpError` 且 `message` 不含 secret；空 Cookie 抛 `AdapterInputError`。
4. **快照仓库**：临时目录中 8 平台并发 `save` → 新实例 `list()` 全量恢复；重复 save 同平台只保留最新；`limit`/排序正确；写入损坏 JSON 后 `list` 抛 `SnapshotStoreError` 且原文件未被覆盖。
5. **简报纯函数与短路**：重复平台输入生成稳定提示词（最新 `syncedAt` 胜出，平台按注册顺序）；空快照返回 `no_data` 且 fake client 调用次数为 0；空白 Key 抛 `MissingApiKeyError` 且无网络调用。
6. **BYOK 与 Key 不泄漏**：fake fetch 捕获请求，断言 `Authorization: Bearer <key>`、body 的 model/messages/默认参数正确；返回 `choices[0].message.content`；非 2xx/坏 JSON 抛 `BriefingUpstreamError`；`JSON.stringify(briefing)` 与错误 `message` 均不含 Key。
7. **门禁与回归**：`npm run lint` 输出边界检查通过；`npm test` 中原有 3 个测试继续通过且新增测试全绿；`./scripts/verify.sh` 退出码 0；对 `apps/desktop/src/adapters` 搜索 `billing` 无命中。

## 5. Decisions / Risks

- **fixture 为 JSON 而非 HTML**：避免引入 DOM 解析依赖并保证确定性；线上 HTML/API 变化由后续联调 Spec 处理。
- **`metricsUrl` 为占位**：真实创作者后台接口不稳定且需实账号验证；本 Spec 只锁定请求/解析/错误契约。
- **快照仅保留最新**：满足简报需求且控制本地体积；历史分析需要另行加表。
- **X 走 Cookie header**：`loginMode: oauth-or-cookie` 的 OAuth 流程不在本 Spec，`fetchMetrics` 仍接受 Cookie。
- **无 `tsc` 环境**：以 Node 24 执行测试证明可擦除语法；若后续安装依赖，`npm run typecheck` 应作为附加门禁。
