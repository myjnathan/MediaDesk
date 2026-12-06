# Tasks (Gate 1): 实机真实能力落地（BYOK 全链路 + 本地草稿 + Wechatsync/OpenCLI 驱动移植）

- Spec: `./spec.md`
- 规则：每步严格 **RED（先写失败测试）→ GREEN（最小实现）→ VERIFY（目标测试 + `npm run lint`）**。
- 约束：零新增 npm 依赖；`packages/core` 零 `electron`；`adapters/*` 零 `billing`；Node 24 可擦除 TS 语法；渲染层全部色彩来自 `design-tokens.css`；严禁自动点击平台「发布」按钮或求解 CAPTCHA/滑块。

- [x] Task 1: `briefing-engine.ts` 默认上限提升 + `llm-connection.ts` 测活 + `chat-prompt.ts`
  - RED: 新建 `tests/llm-connection.test.ts` 与 `tests/chat-prompt.test.ts`，更新 `tests/briefing-engine.test.ts`：`DEFAULT_MAX_TOKENS === 4096`、`DEFAULT_TIMEOUT_MS === 60000`；`probeLlmConnection` 断言 URL/Bearer/`max_tokens: 8`/延迟计算与报错脱敏；`buildChatPrompt` 断言 `STYLE.md`/简报/快照/草稿/消息确定性截断。
  - GREEN: 更新 `apps/desktop/src/core/briefing-engine.ts`；新建 `apps/desktop/src/core/llm-connection.ts` 与 `apps/desktop/src/core/chat-prompt.ts`。
  - VERIFY: `node --test tests/briefing-engine.test.ts tests/llm-connection.test.ts tests/chat-prompt.test.ts && npm run lint`。

- [x] Task 2: `MediaDeskRuntime` 补充 `saveBriefing` 与 `createDraft`
  - RED: 扩展 `tests/subagents-and-runtime.test.ts`：`createDraft` 默认标题 `未命名草稿`、`source: "local"`、唯一 `draft_<uuid>` 写入 `DRAFTS_KEY`、超长 `>20000` 拒绝；`saveBriefing` 持久化并可在 `latestBriefing()` 读取。
  - GREEN: 更新 `packages/core/src/facade/media-desk-runtime.ts`（零 Electron 导入）。
  - VERIFY: `node --test tests/subagents-and-runtime.test.ts && npm run lint`。

- [x] Task 3: IPC 契约更新与 BYOK/简报/真对话/本地草稿/发帖页 Handler
  - RED: 更新 `tests/electron-ipc.test.ts`：`IPC_CHANNELS` 42→45（`drafts:create`、`llm:test-connection`、`x:open-composer`），`IPC_ERROR_CODES` 35→34（移除 `PRO_PLAN_REQUIRED`，新增 `COMPOSER_UNAVAILABLE` 如需并严格对齐 §7）；free tier + BYOK `briefing:generate` 成功、持久化且不消耗 `ledger`；`chat-reply` 真实调用 `llmClient.complete`（缺 Key 引导文案、永无 `收到：`）；`drafts:create` 与 `x:open-composer` 校验与截断。
  - GREEN: 更新 `apps/desktop/src/shared/ipc-contract.ts` 与 `apps/desktop/src/main/index.ts`。
  - VERIFY: `node --test tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 4: Session `evaluateInPage` Page-Context Executor（`session-capture.ts` + `base-adapter.ts`）
  - RED: 扩展 `tests/session-capture.test.ts`：`pageOrigin` 匹配执行成功；不匹配抛 `PageContextError("origin_not_allowed")`；导航后出现挑战/验证码触发 `show()/focus()` + `HumanActionRequiredError` 且脚本 0 次执行；超时抛 `timeout`；未认证抛 `SessionNotReadyError`；隐藏窗口按 `keepOpen` 控制。
  - GREEN: 扩展 `apps/desktop/src/adapters/base-adapter.ts` 与各平台定义补充 `pageOrigin`；扩展 `apps/desktop/src/main/session-capture.ts` 增加 `SessionWindow.evaluate` 与 `evaluateInPage`。
  - VERIFY: `node --test tests/session-capture.test.ts && npm run lint`。

- [x] Task 5: 微信公众号驱动移植（`apps/desktop/src/adapters/weixin-driver.ts`）
  - RED: 新建 `tests/weixin-driver.test.ts`：覆盖基准正则 `extractWechatAuthMeta`（5 字段）、`WECHAT_ERROR_CODES` 精确 22 项（含 `-6/-8/200003/64507`）、`buildWechatFiletransferUrl`、`buildWechatMaterialUploadScript`（6 表单字段）、`stripWechatExternalLinks`、`buildWechatOperateAppmsgForm` 精确 44 key、`parseWechatCreateDraftResponse` 映射 3 类错误。
  - GREEN: 新建 `apps/desktop/src/adapters/weixin-driver.ts`（纯函数 + 页面脚本，无 billing/electron）。
  - VERIFY: `node --test tests/weixin-driver.test.ts && npm run lint`。

- [x] Task 6: 小红书与抖音驱动移植（`xiaohongshu-driver.ts`、`douyin-driver.ts`）
  - RED: 新建 `tests/xiaohongshu-driver.test.ts` 与 `tests/douyin-driver.test.ts`：解析 `personal_info` + `note_detail_new`、`media/user/info` + `item/list`（最多 50 条 `metrics.play_count` 求和）；草稿脚本包含基准选择器与存草稿钩子且源码不含发布点击。
  - GREEN: 新建 `apps/desktop/src/adapters/xiaohongshu-driver.ts` 与 `apps/desktop/src/adapters/douyin-driver.ts`。
  - VERIFY: `node --test tests/xiaohongshu-driver.test.ts tests/douyin-driver.test.ts && npm run lint`。

- [x] Task 7: 驱动编排与主进程接线（`apps/desktop/src/main/page-drivers.ts` + `index.ts`）
  - RED: 新建 `tests/page-drivers.test.ts`：fake `evaluateInPage` 测试 `fetchPageContextSnapshot`、`createPageContextDraftTransport`（微信三步、`remoteDraftId` 可选）、`createPageContextMediaUploader`（微信 `filetransfer`）；`runDefaultSync` 在 3 主平台 + `sessions` 在线时优先走页面驱动，无 `sessions` 回退。
  - GREEN: 新建 `apps/desktop/src/main/page-drivers.ts` 并在 `apps/desktop/src/main/index.ts`（`runDefaultSync` 与 `createDesktopServices`）接线。
  - VERIFY: `node --test tests/page-drivers.test.ts tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 8: 渲染端 UI（新建草稿、LLM 预设/测活、`#platform-grid` 真机登录、X 发帖页）与版本 `0.1.102`
  - RED: 扩展 `tests/renderer-shell.test.ts`：检查 `llmPreset`（deepseek/openai/ollama）、`#btn-new-draft`、`#llm-preset-*`、`#btn-llm-test`、`#llm-test-status`；`#platform-grid` 按钮调 `platforms:session-start` 且无 `platforms:qr-login` 死按钮；X 卡片含打开 X 发帖页触发 `x:open-composer`；禁 `innerHTML`/`eval`/硬编码色。
  - GREEN: 更新 `apps/desktop/src/renderer/index.html`、`ui-state.mjs`、`app.mjs`、`styles.css`；更新 `package.json`、`package-lock.json`、`packages/dsh-plugin/src/index.ts` 版本为 `0.1.102`。
  - VERIFY: `node --test tests/renderer-shell.test.ts && npm run lint`。

- [x] Task 9: 全量门禁与验收证据
  - VERIFY: 运行 `./scripts/verify.sh`（lint + `tsc --noEmit` + 全量 `npm test` + `npm run build` + secret scan）退出码 0；填写 Completion Evidence。

## Completion Evidence（实现后填写）

- **Task 1–7**：实现与测试已落地；现有 `tests/briefing-engine.test.ts`、`tests/llm-connection.test.ts`、`tests/chat-prompt.test.ts`、`tests/subagents-and-runtime.test.ts`、`tests/session-capture.test.ts`、`tests/weixin-driver.test.ts`、`tests/xiaohongshu-driver.test.ts`、`tests/douyin-driver.test.ts`、`tests/page-drivers.test.ts`、`tests/electron-ipc.test.ts` 全部通过。
- **Task 8（渲染端 + 版本）**：
  - `ui-state.mjs` 新增纯函数 `llmPreset(name)`：deepseek/openai/ollama 分别返回 `https://api.deepseek.com/v1`+`deepseek-chat`、`https://api.openai.com/v1`+`gpt-4o-mini`、`http://127.0.0.1:11434/v1`+`qwen2.5`+`apiKey: "ollama"`；未知返回 `null`。
  - `index.html` 新增 `#btn-new-draft`（新建草稿）、`#draft-status-line`、`#llm-preset-deepseek`、`#llm-preset-openai`、`#llm-preset-ollama`、`#btn-llm-test`、`#llm-test-status`（`role="status"`）。
  - `app.mjs`：`#btn-new-draft` → `drafts:create` → 刷新快照并选中新草稿（失败写入 `#draft-status-line`）；预设按钮仅填充表单、不写 Vault；`#btn-llm-test` 发送表单 `{ apiKey?, model?, baseUrl? }` → `llm:test-connection`，展示成功延迟或脱敏错误；`#platform-grid` 登录按钮直接 `startSession(platform.id)`（`platforms:session-start`），无 `platforms:qr-login` 主路径；X 卡片新增「打开 X 发帖页」→ `x:open-composer`；保留工坊 X 合规复制按钮。
  - `styles.css` 新增 `.platform-actions`/`.llm-preset-row`，仅使用 design tokens；渲染层零 `innerHTML`/`eval`、零硬编码色、零外部 URL。
  - 版本 `0.1.101 → 0.1.102`：`package.json`、`package-lock.json`（2 处）、`packages/dsh-plugin/src/index.ts`。
  - 测试：`node --test tests/renderer-shell.test.ts` 43/43 通过（含新增 Acceptance 3/4/5 用例）。
- **Task 9（全量门禁）**：`./scripts/verify.sh` 退出码 0 —— lint + `tsc --noEmit` + `npm test`（395/395）+ `npm run build`（dist/desktop & dist/packages）+ secret scan 全绿。
- **视觉证据**：未启动 Electron GUI，故未采集视觉证据；页面行为由渲染层静态断言与 headless 测试覆盖。
