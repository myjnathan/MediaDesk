# Tasks: 商业化 License 后端、API Key 管理、MCP 网关与 Webhook

- Spec: `./spec.md`
- Rule: 每步先写失败测试（RED），最小实现（GREEN），再跑该文件测试与 `./scripts/verify.sh`（VERIFY）。
- Rule: 仅使用可擦除 TS 语法；相对导入带 `.ts`；测试不联网、不使用真实 secret。

- [x] Task 0: 建立基线
  - RED: 无（确认现状）。
  - GREEN: 记录 `npm test`、`npm run lint` 当前通过数量，确认 4 个测试文件。
  - VERIFY: `npm test && npm run lint`。

- [x] Task 1: API Key 存储与 CRUD
  - RED: 新增 `tests/api-keys.test.ts`：bootstrap 创建、明文仅一次、`listMasked` 不含明文/hash、吊销后 401、已有活跃 Key 时无 Bearer 创建 401、重复 DELETE 语义。
  - GREEN: 扩展 `local-api.ts` 的 `ApiKeyRecord`/`ApiKeyStore` 与三条 `/v1/api-keys` 路由；统一 JSON body 读取与 64 KiB 限制。
  - VERIFY: `node --test tests/api-keys.test.ts`；确认现有 `quota-and-api.test.ts` 仍绿。

- [x] Task 2: `POST /v1/sync` 与额度回滚
  - RED: 新增 `tests/sync-and-mcp.test.ts` 中 sync 组：缺省/指定平台、`platforms.length` 扣费、额度不足 402、适配器失败 502 且额度恢复、未知平台 400、未配置依赖 503。
  - GREEN: 在 `local-api.ts` 增加 `syncPlatforms?` 依赖与 `/v1/sync`（预占 → 调用 → commit/rollback），错误脱敏。
  - VERIFY: `node --test tests/sync-and-mcp.test.ts`；`npm test`。

- [x] Task 3: MCP JSON-RPC 网关
  - RED: 同文件新增 MCP 组：无 Bearer 401、`list_platforms`、`get_account_metrics`、简报扣费/失败回滚/-32002/-32001、未知方法 -32601、坏 JSON -32700、批量 -32600。
  - GREEN: 在 `local-api.ts` 增加 `POST /mcp` 分发器与 JSON-RPC 错误映射；复用 `getSnapshots`、`generateBriefing`、`ledger`。
  - VERIFY: `node --test tests/sync-and-mcp.test.ts`；`npm test`。

- [x] Task 4: HMAC Webhook 发送器
  - RED: 新增 `tests/webhook-dispatcher.test.ts`：本地 `http` 接收器验签成功、篡改 body/签名失败、时间戳超窗失败、非 2xx 抛 `WebhookDeliveryError`、错误不含 secret。
  - GREEN: 新建 `apps/desktop/src/billing/webhook-dispatcher.ts`：`signWebhookPayload`、`verifyWebhookSignature`、`WebhookDispatcher`、类型与错误类。
  - VERIFY: `node --test tests/webhook-dispatcher.test.ts`；`npm run lint`。

- [x] Task 5: License 签发与校验
  - RED: 新增 `tests/license-server.test.ts`：issue 未授权 401、合法 201、`verifyLicense` 正确、篡改/过期 401、坏 JSON 400、secret 不泄漏。
  - GREEN: 将 `createLicenseServer` 改为 `LicenseServerOptions`，实现 `POST /v1/licenses/issue`，保留并强化 `POST /v1/licenses/verify`。
  - VERIFY: `node --test tests/license-server.test.ts`；`npm test`。

- [x] Task 6: 支付 Webhook 幂等激活
  - RED: 同文件新增：坏签名 401、首次 paid 201、重复 event 200 同 token、同 event 冲突 409、非 paid 202 ignored、字段校验 400。
  - GREEN: 在 `server.ts` 增加原始 body HMAC 校验、`eventId` 幂等表、激活响应与 `PaymentActivation`。
  - VERIFY: `node --test tests/license-server.test.ts`；`npm test`。

- [x] Task 7: 兼容性收口
  - RED: 在现有测试中补充回归断言；检查无新增依赖、无 `enum/namespace/参数属性`。
  - GREEN: 确认 `main/index.ts` 现有 `createLocalApiServer` 调用无需改动；必要时仅补可选 `syncPlatforms`，不改变现有 REST 行为。
  - VERIFY: `npm run lint && npm test`。

- [x] Task 8: 全量门禁与独立复核
  - RED: 无。
  - GREEN: 对照 `spec.md` 检查鉴权顺序、错误脱敏、timing-safe、额度回滚、幂等与 loopback。
  - VERIFY: `./scripts/verify.sh` 退出码 0；`git grep` secret 扫描无命中；报告实际测试数量与结果。
