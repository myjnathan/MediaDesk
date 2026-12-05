# Spec: 商业化 License 后端、API Key 管理、MCP 网关与 Webhook

- Date: 2026-12-06
- Workstream: `billing-and-open-api`
- Status: draft (等待人工批准后实现)
- Depends on: `2026-12-05-quota-and-api-access`, `2026-12-06-adapters-and-briefing`

## 1. Goal & Non-Goals

**Goal**
1. `local-api` 增加 API Key CRUD：`POST /v1/api-keys`、`GET /v1/api-keys`（仅脱敏）、`DELETE /v1/api-keys/:id`（立即吊销）。
2. 增加 `POST /v1/sync`：按请求平台数预占额度，适配器失败时全量回滚。
3. 增加 `POST /mcp`（JSON-RPC 2.0）：`list_platforms`、`get_account_metrics`、`generate_daily_briefing`，Bearer API Key 鉴权，简报走额度账本。
4. 新增 HMAC-SHA256 Webhook 发送器与签名校验，含时间戳防重放。
5. `license-server` 增加 `POST /v1/licenses/issue`、`POST /v1/webhooks/payment`（幂等激活）、保留并强化 `POST /v1/licenses/verify`。
6. 全部新增行为由 `node:test` 集成测试覆盖，现有测试语义不回归。

**Non-Goals**
- 不接入真实支付渠道、退款、发票或数据库；激活幂等表仅进程内存储。
- 不实现完整 MCP 传输（stdio/SSE）、批量 JSON-RPC、capability negotiation。
- 不实现真实平台网络联调、UI、密钥轮换界面、限流或持久化重试队列。
- 不改变现有 `GET /v1/accounts/metrics`、`POST /v1/briefings/daily`、`quota-ledger` 的响应与额度语义。
- 不引入任何新的运行时依赖；不使用 `enum`、`namespace`、构造函数参数属性、`import x = require()`。
- 不在本 Spec 内接线 Electron 主进程；生产依赖注入留作后续小任务。

## 2. Invariants & Security Boundaries

- **Loopback only**：本地 API 与测试服务器只监听 `127.0.0.1`；不得使用 `0.0.0.0`。
- **API Key 存储**：仅保存 `id`、`prefix`、`sha256`（十六进制）、`revoked`、`createdAt`；绝不保存或日志输出明文。明文只在创建响应返回一次。
- **鉴权顺序**：除“零活跃 Key 时的一次性 bootstrap 创建”外，所有本地端点先校验 Bearer Key，再进入业务；管理端点不计额度。
- **日志红线**：任何日志、错误 `message`、响应不得包含原始 Key、Cookie、license token、HMAC secret、payment signature；错误只含稳定错误码与安全字段（如平台 id、HTTP 状态）。
- **签名比较**：API Key 用哈希表查找；License 与 Webhook 签名使用 `crypto.timingSafeEqual`，长度不等直接拒绝。
- **请求大小**：JSON 请求体上限 64 KiB；超限 `413`，解析失败 `400`。错误响应统一 `{ "error": "CODE" }`（JSON-RPC 例外见 §4.3）。
- **可擦除语法**：相对导入带 `.ts`；仅使用 Node 24 原生类型剥离可执行语法。
- **幂等**：额度账本以 `requestId` 为键；支付 webhook 以 `eventId` 为键。

## 3. File Contracts

| 文件 | 导出 / 职责 |
|---|---|
| `apps/desktop/src/billing/quota-ledger.ts` | 保持 `QuotaLedger`、`QuotaExceededError` 现语义；仅允许追加无破坏性方法，不改 `reserve/commit/rollback` 行为。 |
| `apps/desktop/src/billing/webhook-dispatcher.ts` | `WebhookDispatcher`、`WebhookDispatcherOptions`、`WebhookEvent`、`WebhookDelivery`、`WebhookDeliveryError`、`signWebhookPayload`、`verifyWebhookSignature`。 |
| `apps/desktop/src/api-server/local-api.ts` | `ApiKeyStore`（`issue`、`verify`、`listMasked`、`revokeById`、`hasActiveKeys`）、`ApiKeyRecord`（增加 `createdAt`）、`LocalApiDependencies`（追加可选 `syncPlatforms`）、`createLocalApiServer(deps, keyStore)` 新增路由。 |
| `apps/license-server/src/server.ts` | 保留 `LicenseClaims`、`signLicense`、`verifyLicense`；新增 `LicenseServerOptions`、`PaymentEvent`、`PaymentActivation`、`createLicenseServer(options)`。 |
| `tests/api-keys.test.ts` | API Key 生命周期、脱敏、吊销、bootstrap、无 secret 泄漏。 |
| `tests/sync-and-mcp.test.ts` | `/v1/sync` 额度预占/回滚与 `/mcp` JSON-RPC 契约。 |
| `tests/webhook-dispatcher.test.ts` | 签名、投递、篡改、重放、非 2xx、secret 不泄漏。 |
| `tests/license-server.test.ts` | 签发、校验、支付 webhook 签名与幂等激活。 |

### 3.1 `ApiKeyStore`

```ts
interface ApiKeyRecord {
  id: string; prefix: string; sha256: string; revoked: boolean; createdAt: string;
}
issue(rawKey?: string): { plainKey: string; record: ApiKeyRecord };
verify(plainKey: string): ApiKeyRecord | null;       // revoked => null
listMasked(): Array<{ id: string; prefix: string; masked: string; revoked: boolean; createdAt: string }>;
revokeById(id: string): boolean;
hasActiveKeys(): boolean;
```

- 生成 Key 形如 `ch_test_<32 hex>`；`prefix = plainKey.slice(0, 12)`；`masked = `${prefix}****``。
- `listMasked()` 只能返回上述字段，**不得**返回 `sha256` 或明文。

### 3.2 `LocalApiDependencies`

```ts
interface LocalApiDependencies {
  ledger: QuotaLedger;
  getSnapshots: () => Promise<AccountMetricSnapshot[]>;
  generateBriefing: () => Promise<string>;
  syncPlatforms?: (platforms: PlatformId[]) => Promise<AccountMetricSnapshot[]>;
}
```

`syncPlatforms` 负责“读取 Cookie → 调适配器 → 持久化快照”；未配置时 `/v1/sync` 返回 `503 SYNC_NOT_CONFIGURED`。该依赖失败时不得暴露底层 message。

## 4. Endpoint Contracts

### 4.1 API Key CRUD（本地 API）

| 方法/路径 | 鉴权 | 成功 | 失败 |
|---|---|---|---|
| `POST /v1/api-keys` | 有活跃 Key 时必须 Bearer；无活跃 Key 时允许本机 bootstrap | `201 { id, prefix, masked, plainKey }`（明文仅此一次） | `401 UNAUTHORIZED`；`400 INVALID_BODY` |
| `GET /v1/api-keys` | Bearer | `200 { items: masked[] }` | `401 UNAUTHORIZED` |
| `DELETE /v1/api-keys/:id` | Bearer | `204`（重复删除仍 `204`） | `401 UNAUTHORIZED`；`404 NOT_FOUND` |

- 被吊销 Key 立即 `401`；bootstrap 只对 `POST` 生效，且仅当 `hasActiveKeys() === false`。
- 管理端点不预占额度。

### 4.2 `POST /v1/sync`

Request（JSON，均可选）：

```json
{ "platforms": ["douyin", "x"], "requestId": "req-123" }
```

- 鉴权：Bearer。`platforms` 缺省/空数组 = `SUPPORTED_PLATFORMS` 全量；去重并保持顺序；未知 id → `400 INVALID_PLATFORM`。
- `requestId` 优先级：`x-request-id` 头 > body > 随机 UUID；长度 1–128。
- 额度：预占 `platforms.length` 单位。不足 → `402 QUOTA_EXCEEDED`，**不调用**适配器。
- 成功：`syncPlatforms(platforms)` 完成后 `commit`，返回 `200 { synced, remainingQuota }`。
- 失败：任一适配器抛错 → `rollback` 全部单位，返回 `502 { error: "SYNC_UPSTREAM_FAILED", remainingQuota }`，不得返回异常原文。
- 同一 `requestId` 已提交时账本不再扣费；已回滚的重复请求返回 `409 REQUEST_CONFLICT`。

### 4.3 `POST /mcp`（JSON-RPC 2.0）

- HTTP 层：缺失/无效 Bearer → `401`；非 `POST` → `405`；JSON 解析失败 → HTTP `200` + `-32700`。
- 请求 `{ "jsonrpc": "2.0", "id": string|number|null, "method": string, "params"?: object }`；数组批量请求 → `-32600`。

| method | params | result | 额度 |
|---|---|---|---|
| `list_platforms` | `{}` | `{ platforms: PlatformDescriptor[] }` | 不扣 |
| `get_account_metrics` | `{ platforms?: string[] }` | `{ items: AccountMetricSnapshot[] }` | 不扣 |
| `generate_daily_briefing` | `{}` | `{ summary: string, remainingQuota: number }` | 预占 1，成功提交 |

- 简报额度键：`x-request-id` 头 > `params.requestId` > 随机 UUID。
- 错误统一 HTTP `200`（鉴权除外）：`-32600` invalid request、`-32601` method not found、`-32602` invalid params、`-32001 PRO_PLAN_REQUIRED`、`-32002 QUOTA_EXCEEDED`、`-32003 BRIEFING_UPSTREAM_FAILED`（上游失败且已回滚）。
- 错误体：`{ "jsonrpc": "2.0", "id": <same>, "error": { "code": number, "message": string, "data"?: { "code": string } } }`。

### 4.4 Webhook Dispatcher

- `signWebhookPayload(secret, timestampSeconds, rawBody): string` 返回小写 hex HMAC-SHA256，签名为 `HMAC(secret, `${timestampSeconds}.${rawBody}`)`。
- 请求头：`X-CreatorHub-Timestamp`、`X-CreatorHub-Signature: sha256=<hex>`、`X-CreatorHub-Event`、`X-CreatorHub-Delivery`、`Content-Type: application/json`。
- `verifyWebhookSignature(secret, timestamp, rawBody, signature, now?, toleranceSeconds = 300)`：校验 `sha256=` 前缀、时间偏差、timing-safe 比较；任一失败返回 `false`。
- `WebhookDispatcher.dispatch(event)`：单次 POST，默认超时 10s；非 2xx、网络错误、超时抛 `WebhookDeliveryError`（只含状态/原因）；返回 `{ deliveryId, status, timestamp, signature, ok }`。
- 不打印、不返回 secret 或完整 payload 于错误中。

### 4.5 License Server

```ts
interface LicenseServerOptions {
  licenseSecret: string;        // 签发/校验 license
  issueSecret: string;          // POST /v1/licenses/issue 的 Bearer 管理员密钥
  paymentWebhookSecret: string; // 支付 webhook HMAC
  now?: () => Date;
}
createLicenseServer(options: LicenseServerOptions): http.Server;
```

| 方法/路径 | 鉴权 | 契约 |
|---|---|---|
| `GET /health` | 无 | `200 { ok: true }` |
| `POST /v1/licenses/issue` | `Authorization: Bearer <issueSecret>` | Body `{ userId, tier: "free"\|"pro", monthlyQuota, expiresAt, orderId? }`；校验非空、非负整数、未过期；`201 { token, claims }`；未授权 `401`，非法 `400`。 |
| `POST /v1/licenses/verify` | 无 | Body `{ token }`；有效 `200 { valid: true, claims }`；无效/过期 `401 { valid: false }`；坏 JSON `400`。 |
| `POST /v1/webhooks/payment` | `X-Payment-Signature: sha256=<hex>` = HMAC-SHA256(rawBody, paymentWebhookSecret) | Body `{ eventId, orderId, userId, tier, monthlyQuota, expiresAt, status }`。`status !== "paid"` → `202 { status: "ignored" }` 且不激活。首次有效 → `201 { status: "activated", activation }`；同 `eventId` 同内容 → `200 { status: "duplicate", activation }`（同一 token，不新增激活）；同 `eventId` 不同内容 → `409 IDEMPOTENCY_CONFLICT`；签名错误 `401`；字段非法 `400`。 |

`PaymentActivation = { eventId, orderId, userId, token, claims, activatedAt }`。幂等表只在进程内；服务重启后不保证跨重启幂等。所有响应与错误不得包含 `licenseSecret`、`issueSecret`、`paymentWebhookSecret` 或支付签名。

## 5. Acceptance Cases（均须实际执行）

1. **API Key 生命周期**：零活跃 Key 时无 Bearer `POST /v1/api-keys` 返回 `201` 与一次性 `plainKey`；`GET` 返回仅 `id/prefix/masked/revoked/createdAt`，响应文本不含明文或 SHA-256；用明文可访问 `GET /v1/api-keys`；`DELETE` 后该 Key 访问返回 `401`；已有活跃 Key 时无 Bearer 再创建返回 `401`。
2. **API Key 存储红线**：断言 `sha256(plainKey)` 与内部记录一致，且 `listMasked()` 序列化后不含 `plainKey` 或 `sha256`；测试 Key 使用 `ch_test_` 前缀以避开 `verify.sh` 的 `ch_live_` 扫描。
3. **同步额度与原子回滚**：`ledger("pro", 2)` 下同步 2 个平台 → `200`、`remainingQuota === 0`，再同步 → `402`；注入失败适配器 → `502 SYNC_UPSTREAM_FAILED` 且额度恢复到 2、无提交；未知平台 → `400` 且不调用依赖。
4. **MCP 协议与额度**：无 Bearer `401`；`list_platforms`/`get_account_metrics` 成功且额度不变；`generate_daily_briefing` 成功扣 1；上游失败返回 HTTP `200` + `-32003` 且额度回滚；额度为 0 → `-32002`；Free → `-32001`；未知方法 → `-32601`；坏 JSON → `-32700`。
5. **Webhook 签名与防重放**：本地接收器用 `verifyWebhookSignature` 验证发送器请求为真；篡改 body 或签名返回 `false`；时间戳超出 300s 返回 `false`；接收器返回 500 时 `dispatch` 抛 `WebhookDeliveryError` 且 message 不含 secret。
6. **License 签发/校验**：无管理员 Bearer 的 issue → `401`；有效 issue → `201` 且 `verifyLicense` 在注入时钟下返回 claims；篡改 token、过期 token → `401 { valid:false }`；错误响应不含三类 secret。
7. **支付 webhook 幂等激活**：错误签名 → `401`；首次有效 `paid` 事件 → `201 activated`；重复同 `eventId` 同内容 → `200 duplicate` 且 token/激活数不变；同 `eventId` 不同 payload → `409`；非 `paid` → `202 ignored` 且不签发。
8. **门禁与回归**：`npm run lint`、`npm test`、`./scripts/verify.sh` 均退出码 0；现有 4 个测试文件全绿；本地服务器仅监听 `127.0.0.1`；全仓 secret 扫描无命中。

## 6. Decisions / Risks

- **Bootstrap 策略**：空 Key 仓库时允许本机无鉴权创建首个 Key，否则无法初始化；服务器仍仅绑定 loopback。全部 Key 被吊销后同样可恢复。
- **同步计价**：每个请求平台 1 单位、全有或全无（`platforms.length`）。只读指标与平台列表不扣额度，简报保持 1 单位。
- **MCP 兼容面**：只实现三个工具方法，不实现完整 MCP 生命周期；后续可扩展 `tools/list`/`tools/call` 而不破坏现有方法。
- **幂等持久性**：支付激活与 Webhook 投递均为进程内/单次尝试；跨重启幂等与重试队列留待生产化 Spec。
- **兼容性**：新增 `syncPlatforms` 为可选依赖，`createLocalApiServer(deps, keyStore)` 签名不变，现有 `quota-and-api.test.ts` 无需修改。
