# M46 · 持续委托与反馈复盘独立验收记录

- 被测实现提交：`3beb2e6d1b`（`feat(cycle): implement M46 budgeted delegation queue, account memory isolation and evidence-based feedback review`）
- 基线：`29af560d47e3ab619049226a40144805ae311d2c`
- 实现者：`claude-code-m46`（Claude Code 单工位写入与自测）
- 独立只读验收方：`antigravity-m46-verifier`（未修改 `apps/` 或 `packages/`）
- 验收等级：`local_artifact`（`product` 为 `NOT_VERIFIED`）
- 隔离候选包：`/Volumes/Lenovo PS10/Alca-Work/builds/m46-3beb2e6d1b/Alca.app`
  - `Contents/Resources/app.asar` SHA-256：`e1b040067349c183aa666f67ae51897ab2cff5c428a3742ac90e58cf1ae942cd`
  - `codesign --verify --deep --strict`：`CODESIGN_OK`
  - `/Applications/Alca.app` 未覆盖；`~/Library/Application Support/Alca` 未读写；隔离样本仅证明流程，不代表真实平台反馈

## 工程验证（独立复跑，全部退出码 0）

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node --test apps/desktop/tests/event-*.test.mjs apps/desktop/tests/radio-engine.test.mjs apps/desktop/tests/studio-editor.test.mjs apps/desktop/tests/pro-handoff-engine.test.mjs apps/desktop/tests/multi-platform-engine.test.mjs apps/desktop/tests/cycle-queue-engine.test.mjs` | 0 | 65/65 passed (`29.77s`) |
| `node_modules/.bin/tsc -p apps/desktop/tsconfig.host.json --noEmit` | 0 | host typecheck clean |
| `node_modules/.bin/tsrs -p tsconfig.client.json` | 0 | client aggregate typecheck clean |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 1) | 0 | 75/75 files, 825/825 tests (`18.38s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 2) | 0 | 75/75 files, 825/825 tests (`18.40s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=1` | 0 | 75/75 files, 825/825 tests (`54.46s`) |
| `MEDIADESK_LOCAL=1 corepack pnpm run package:desktop:mac:arm64:unsigned -- --dir` | 0 | `4m24s`, `CODESIGN_OK` |

## 独立后端实测（`verify-m46-backend.mjs`）

- 持久化委托队列（`cycle-queue-engine.ts`）：
  - `evt-20270102` 重复入队返回 `deduplicated: true, skipped: true`，队列仍为 1 项。
  - 步骤 1 推进（`stepsUsed=1`），步骤 2（`requiresHeroGate: true`）停在 `awaiting_hero_gate`；未批准前额外 `tick` 不推进。
  - 批准后推进至步骤 3（`stepsUsed=3, gpuUsed=45, sideEffects=3`），步骤 4 因超出 `maxSteps=3` 停在 `budget_exhausted` 且零新增副作用。
  - 失败重试达上限 `maxRetries=2` 转 `failed_exhausted` 并拒绝继续重试。
  - 模拟硬崩溃遗留 `running` 任务后调用 `recover`，安全转为 `interrupted_recoverable`（`recoveredCount=1`），未静默重放。
  - `cancel` 写入永久墓碑，后续 `enqueue` / `tick` / `retry` / 同 `planId` 重配均被拒绝，`sideEffectLog` 零新增。
- 按账号记忆隔离（`delegated-cycle.ts`）：
  - 邮箱与 `sk-...` 密钥文本均被拦截。
  - 停用 `acc-a` 规则后，`resolveAccountMemory(小红书, acc-a)` 返回 1 条，`(抖音, acc-b)` 返回 1 条，严格零串用。
- 授权反馈导入与复盘：
  - `consent: false` 拒绝导入。
  - 仅播放量（`views: 3200, attempts: 0`）明确标 `comprehension.status = 'unknown'`（「仅凭播放量无法判断受众理解程度，结论为未知。」）。
  - 含理解尝试记录（`attempts: 20, successes: 14`）返回 `rate: 70%`，`inferences[]` 仅引用有实测证据的 `obsComp.id` 并附带「推断待验证，不代表因果结论」。
  - `revokeFeedbackBatch` 原子清除观察与推断，保留作品版本引用。

## 独立隔离客户端实测（`verify-m46-client.cjs`）

隔离 `--user-data-dir=/Volumes/AlcaFieldQA/m46-verify`，两轮会话 `INDEP_M46_CLIENT_PASS`（`13s`）：
- 确认启用桌面持久化模式（`QA_ROOT/cycle-queues/` 写入 1 份哈希命名 JSON 文件）。
- 保存含 3D 静图停点的预算计划，入队 `evt-m46-01` 并验证重复去重、3D 停点暂停、批准后推进 1 步。
- 账号记忆隔离：小红书 `acc-a` 新增 2 条停用 1 条显示 `1 条`，切至抖音 `acc-b` 显示 `0 条` 零串用。
- 导入授权隔离反馈 JSON：验证 `未知 · 仅凭播放量无法判断受众理解程度`、`已测量` 与 `反馈推断` 列表。
- `overflow360=false`；重启后 `副作用记录 1 条` 与 `去重键 1 个` 完整保留；点击 `取消委托` 建立永久墓碑后再点 `执行下一步`，`副作用记录` 仍为 `1 条`（零新增副作用）。
- 说明：仓库外脚本初跑因字段名误写（`createdAt`/`isolatedSampleOnly`）及断言未预期墓碑抛错而调整脚本，产品代码未改动。

## 目视截图复核与已知观察（待收尾 Computer Use 专项验收）

- `m46-cycle-top-920.png`（SHA-256 `1ac375d2a845bcb9eb471c5b5ff23712a498b5181821108534c1fc734023c398`）：单层 sticky 顶栏含五模式切换，计划 JSON 与预算字段清晰。
- `m46-cycle-review-920.png`（SHA-256 `d5cacdb7dbc3985765bdf2c6f5ad2e421ef8d5fad9eef437f352991347127721`）与 `m46-cycle-360.png`（SHA-256 `8d4fea1345ac8421e92008b7940d4d7ee9d61150380fb696f2321ff3b42d5293`）：**UX 问题（MAJOR）**——`观察（实测数字）` 表格 9 列挤入右侧窄栏及 360px 视口，虽 `overflow360=false` 但文字竖排逐字折行严重影响可读性，已列入 M42–M46 收尾 Computer Use 跨功能交互专项验收报告。

## 局限与未验项

- 反馈复盘仅使用隔离示例 JSON（已标明不替代真实反馈），未接真实平台数据、无长期留存或真人采纳结论。
- 本回执仅构成 `local_artifact` 本地产物验收，不代表产品级通过。
