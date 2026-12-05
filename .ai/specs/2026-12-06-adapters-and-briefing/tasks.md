# Tasks: 8 平台适配器、本地快照与每日 AI 简报引擎

- Spec: `./spec.md`
- 规则：每步先写/改失败测试（Red），最小实现转绿（Green），再跑命令并记录真实输出（Verify）；单任务目标测试通过后执行 `./scripts/verify.sh`。全程禁止在 `adapters/*` 出现 `billing`。

- [x] Task 1: 适配器基座 + 抖音适配器
  - Red: 新建 `tests/adapters.test.ts`、`tests/fixtures/adapters/douyin.json`；断言 `BasePlatformAdapter` 错误类型、登录窗口安全元数据、抖音 fixture 映射、坏字段抛 `AdapterParseError`。`node --test tests/adapters.test.ts` 因模块不存在失败。
  - Green: 新建 `apps/desktop/src/adapters/base-adapter.ts`（`AdapterDefinition`、`LoginWindowMetadata`、三个 Error、`getLoginWindowMetadata`、`fetchMetrics`）与 `douyin.ts`；`fetchMetrics` 支持注入 `fetchImpl`/`now`/`timeoutMs`，错误不含 Cookie。
  - Verify: `node --test tests/adapters.test.ts`；`npm run lint`。

- [x] Task 2: 小红书 + 微信公众号
  - Red: 追加两平台 fixture 与解析断言（值与 §3.2 一致、重复解析 `deepEqual`）。
  - Green: 新建 `xiaohongshu.ts`、`wechat-mp.ts`，仅实现定义与 `parseFixture`，复用基类请求逻辑。
  - Verify: `node --test tests/adapters.test.ts`；`npm test`。

- [x] Task 3: 微信视频号 + 人人都是产品经理
  - Red: 追加两平台 fixture 与解析/非法输入断言。
  - Green: 新建 `wechat-channels.ts`、`woshipm.ts`。
  - Verify: `node --test tests/adapters.test.ts`。

- [x] Task 4: 少数派 + 优设 + X
  - Red: 追加三平台 fixture 与断言；额外覆盖 X 嵌套 `data.public_metrics` 路径。
  - Green: 新建 `sspai.ts`、`uisdc.ts`、`x.ts`。
  - Verify: `node --test tests/adapters.test.ts`；`npm run lint`。

- [x] Task 5: 注册表、登录元数据矩阵与 fetch 脱敏
  - Red: 扩展 `tests/adapters.test.ts`：`PLATFORM_ADAPTERS` 覆盖 8 id 且与 `SUPPORTED_PLATFORMS` 一致；逐平台断言 `persist:creatorhub-<id>`、`https:` 登录 URL、Cookie 域、三项安全开关；注入 fake fetch 断言 `Cookie`/UA、200 解析、500 抛 `AdapterHttpError`、空 Cookie 抛 `AdapterInputError`、错误文本不含 secret。
  - Green: 新建 `adapters/index.ts` 导出 `PLATFORM_ADAPTERS`、`getPlatformAdapter`，修正各适配器定义使其与注册表一致。
  - Verify: `node --test tests/adapters.test.ts`；`./scripts/verify.sh`。

- [x] Task 6: 本地快照仓库
  - Red: 新建 `tests/snapshot-store.test.ts`：临时目录落盘/重载、同平台 upsert、`syncedAt` 降序与 `limit`、8 平台并发 save 不丢数据、返回值为深拷贝、损坏 JSON 抛 `SnapshotStoreError` 且不覆盖原文件。
  - Green: 新建 `apps/desktop/src/core/snapshot-store.ts`：懒加载、校验、串行化写入、临时文件 + rename 原子落盘、父目录递归创建、`version: 1`。
  - Verify: `node --test tests/snapshot-store.test.ts`；`npm test`。

- [x] Task 7: 简报提示词与引擎（无网络）
  - Red: 新建 `tests/briefing-engine.test.ts`：8 平台提示词按注册顺序稳定、重复平台取最新、空快照 `no_data` 且 client 零调用、空白 Key 抛 `MissingApiKeyError`、空白 model 抛 `BriefingConfigError`。
  - Green: 新建 `apps/desktop/src/core/briefing-engine.ts` 的 `buildBriefingPrompt`、`BriefingEngine` 与错误类型；注入时钟，禁止隐式 `new Date()`。
  - Verify: `node --test tests/briefing-engine.test.ts`。

- [x] Task 8: BYOK OpenAI-compatible 客户端
  - Red: 扩展 `tests/briefing-engine.test.ts`：fake fetch 断言 URL、`Authorization: Bearer <key>`、Content-Type、model/messages/默认参数；正常响应取 `choices[0].message.content`；非 2xx/坏 JSON 抛 `BriefingUpstreamError`；briefing JSON 与错误 message 均不含 Key。
  - Green: 实现 `createOpenAiCompatibleClient`（默认 `https://api.openai.com/v1`、20s 超时、尾斜杠归一化、错误仅含状态/原因）；`BriefingEngine` 组装 `DailyBriefing`。
  - Verify: `node --test tests/briefing-engine.test.ts`；`npm test`。

- [x] Task 9: 全量门禁与独立复核
  - Red/Gate: 对 `apps/desktop/src/adapters` 执行 `grep -R "billing"` 应为空；确认未改动 `quota-ledger`、`local-api`、`license-server` 语义。
  - Verify: `npm run lint`（边界检查）、`npm test`（原有 3 个测试 + 新增全绿）、`./scripts/verify.sh`（退出码 0）；记录测试数与退出码。
  - Review: 对照 `spec.md` 检查 Cookie/API Key 是否可能进入错误、返回值、快照或日志；检查 `.ts` 扩展名、无 `enum`/参数属性；列出未覆盖风险（真实平台接口、OAuth、发布协议）。
