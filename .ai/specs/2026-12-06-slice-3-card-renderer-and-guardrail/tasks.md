# Tasks (Gate 1): Draft-First、3:4 卡片与公众号渲染、左聊右改与合规预检

- Spec: `./spec.md`
- Rule: 每步严格 **RED（先写失败测试）→ GREEN（最小实现）→ VERIFY（该文件测试 + `npm run lint`）**；同一时刻只推进一个任务。
- Rule: 零新增依赖；TS 仅可擦除语法；renderer 仅 `textContent`/`createElement`；不联网、不启动 GUI、不读真实 secret。
- Rule: 所有颜色只来自 `design-tokens.css`；`packages/core/src/studio` 与 `apps/desktop/src/main` 不得出现颜色字面量。

- [x] Task 0: 记录基线
  - RED: 无。
  - GREEN: 记录当前 `npm test`（应 146 通过）、`npm run lint`、`npm run typecheck`、`npm run build`、18 channel / 16 错误码基线；确认无新增 dirty 文件。
  - VERIFY: 四条命令退出码 0；把实际数字写入完成记录。

- [x] Task 1: Markdown 子集与 design-token 解析
  - RED: 新建 `tests/studio-core.test.ts`：标题/段落/列表/引用/围栏代码/分隔线、CRLF、段内换行；`renderInlineHtml` 的粗体/代码/合法链接与 `<script>`、`javascript:` 转义；`countChars` 按码点；`parseDesignTokens` 解析 `:root` + `.studio-theme-*`，`resolveStudioTheme` 展开 `var()` 且循环引用不抛。
  - GREEN: 新建 `packages/core/src/studio/markdown.ts`、`tokens.ts`；导出 Spec §3.1 全部 API；零颜色字面量。
  - VERIFY: `node --test tests/studio-core.test.ts && npm run lint`。

- [x] Task 2: 小红书 3:4 卡片渲染
  - RED: 同文件新增：`buildCardPages` 对已知 Markdown 的页数与分页位置严格匹配权重规则；每页 1080×1440；`renderCardPageHtml` 含主题类、`var(--studio-`、CSP `default-src 'none'`、无 `<script`/远程 URL；三主题 HTML 不同；颜色值 ⊆ `design-tokens.css`。
  - GREEN: 新建 `packages/core/src/studio/card-renderer.ts`；实现常量、分页、逐页自包含 HTML；布局 CSS 仅用 token 变量。
  - VERIFY: `node --test tests/studio-core.test.ts && npm run lint`。

- [x] Task 3: 公众号富文本主题转换
  - RED: 同文件新增：全部块类型转 HTML；粗体/代码/链接；XSS 转义；`javascript:` 不生成 `<a>`；内联样式颜色来自 token map；三主题可区分；源文件无颜色字面量。
  - GREEN: 新建 `packages/core/src/studio/wechat-theme.ts`；实现 `renderWechatHtml`。
  - VERIFY: `node --test tests/studio-core.test.ts && npm run lint`。

- [x] Task 4: 合规预检纯函数
  - RED: 同文件新增：敏感词 term/offset/severity 与顺序、50 条上限；三平台外链策略；标题/正文字数码点上限；1080×1440 通过、1000×1000 报 `CARD_ASPECT_RATIO`；`ok` 与 block 数量一致；finding 不含注入 token。
  - GREEN: 新建 `packages/core/src/studio/guardrail.ts`；导出 `runGuardrail`、词表、平台上限、链接策略与类型。
  - VERIFY: `node --test tests/studio-core.test.ts && npm run lint`。

- [x] Task 5: Draft-First 推送与 runtime 持久化
  - RED: 新建断言（`studio-core.test.ts` + `subagents-and-runtime.test.ts`）：三平台各调用 fake transport 一次且无 publish；未知平台拒绝；模块无 `publish*` 导出；`getDraft/saveDraft` 更新 `updatedAt`；`pushDraftToDrafts` 经新 `FileStorageDriver` 重开为 `pushed` + `pushMode:"drafts"`；缺 transport 抛 `push_not_configured`；原 `pushDraft` 行为不变。
  - GREEN: 新建 `draft-first.ts`；扩展 `media-desk-runtime.ts`（`draftTransport`、`getDraft`、`saveDraft`、`pushDraftToDrafts`、`DraftRecord` 字段）。
  - VERIFY: `node --test tests/studio-core.test.ts tests/subagents-and-runtime.test.ts && npm run lint`。

- [x] Task 6: 撤销栈、编辑会话与 STYLE.md 注入
  - RED: `studio-core.test.ts` 新增：undo 上限 100、push 清空 redo、边界；draft-A/draft-B 隔离；未 ensure 抛 `edit_context_missing`；`maxSessions` 淘汰；`buildStyleSection` 空/截断；`buildEditPrompt` 固定顺序与各长度上限。
  - GREEN: 新建 `undo-stack.ts`、`edit-session.ts`；新建 `studio/index.ts` 汇总导出。
  - VERIFY: `node --test tests/studio-core.test.ts && npm run lint`。

- [x] Task 7: IPC 契约扩展（23 channel / 21 错误码）
  - RED: `tests/electron-ipc.test.ts` 改通道断言为 23 并列出新 5 个 channel；新增 5 个错误码与 studio 请求/响应形状断言；`isIpcChannel` 拒绝未知值。
  - GREEN: 扩展 `apps/desktop/src/shared/ipc-contract.ts`；仅 type-only 依赖 core studio。
  - VERIFY: `node --test tests/electron-ipc.test.ts`。

- [x] Task 8: Studio IPC handlers、guardrail 子代理与推送门禁
  - RED: 同文件新增：`studio:edit` save/undo/redo/rewrite（fake LLM 捕获 STYLE + 草稿 prompt；缺 Key/空 completion 错误）；`studio:render-card`（fake capture 返回 data URL；无 capture 时 `captured:false`）；`studio:wechat-theme`；`studio:guardrail` 与 `guardrail` 子代理报告等价；`studio:push-drafts` 外链阻断且 transport 0 次、干净草稿 1 次；草稿缺失/非法输入错误；响应 JSON 无秘密。
  - GREEN: 新建 `apps/desktop/src/main/studio.ts`（5 handler + `registerGuardrailSubagent`）；`main/index.ts` 合并 handlers、保留 `llmClient`、注册子代理、补 `draftTransport`/`captureCardHtml`/`rendererDir` 可选依赖与错误映射。
  - VERIFY: `node --test tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 9: Electron 离屏 PNG 捕获
  - RED: 同文件新增 fake Electron：`createElectronCardCapture` 窗口含 `offscreen:true` + 四安全标志，`loadURL` 为 data URL，逐页顺序捕获；`renderCardPagesToPng` 对 fake capture 返回 N 个 `data:image/png;base64,`；`launchDesktopApp` 未注入 capture 时自动注入。
  - GREEN: 新建 `apps/desktop/src/main/card-capture.ts`；`launchDesktopApp` 接线；窗口销毁与捕获失败错误映射。
  - VERIFY: `node --test tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 10: 设计 token 主题块与颜色门禁
  - RED: `renderer-shell.test.ts`/`studio-core.test.ts` 断言 `design-tokens.css` 含 8 个 `--studio-*` 与三主题块；`packages/core/src/studio` 无 `#hex`/`rgb(`/`rgba(`/`hsl(`；先让 `scripts/check-erasable.mjs` 对新规则失败。
  - GREEN: 扩展 `design-tokens.css`（apple/paper/ink，零橙色）；扩展 `check-erasable.mjs` 扫描 studio 目录并校验 token。
  - VERIFY: `node scripts/check-erasable.mjs && node --test tests/studio-core.test.ts tests/renderer-shell.test.ts`。

- [x] Task 11: 工坊静态骨架与 ui-state 纯函数
  - RED: `renderer-shell.test.ts` 新增：`#draft-editor`、`#draft-title`、`#btn-editor-save/undo/redo`、`#editor-context`、`#chat-context`、`#card-theme`、`#card-preview`、`#btn-render-card`、`#wechat-output`、`#btn-render-wechat`、`#guardrail-platform/report`、`#push-platform`、`#btn-push-drafts`；CSP `img-src 'self' data:`；无发布按钮/文案；channel 白名单含 `studio:`；fake DOM 测 `selectDraft`、`applyStudioEditResult`、`renderDraftList`、`renderCardPages`、`renderGuardrailReport`、`guardrail` 类型文案。
  - GREEN: 扩展 `index.html`（无内联样式/脚本）、`ui-state.mjs`（§5 纯函数）、`styles.css` 基类（仅 token）。
  - VERIFY: `node --test tests/renderer-shell.test.ts && npm run lint`。

- [x] Task 12: app.mjs 左聊右改与渲染/预检/推送接线
  - RED: 同文件静态断言：`studio:edit`、`studio:render-card`、`studio:wechat-theme`、`studio:guardrail`、`studio:push-drafts` 字面量均在白名单；无 `innerHTML`/`eval`/`new Function`/内联样式写入；`beforeunload` 清理轮询；脏编辑不覆盖；存在 `btn-push-drafts` 且无发布入口。
  - GREEN: 重写相关 `app.mjs` 交互：草稿选择/编辑/保存/撤销/重做、左聊上下文改稿、卡片预览（`data:` img）、公众号源码复制、预检报告、推送前保存与预检、错误中文映射；补 `styles.css` token 样式。
  - VERIFY: `node --test tests/renderer-shell.test.ts tests/electron-ipc.test.ts && npm run lint`。

- [x] Task 13: 全量门禁、视觉证据与独立复核
  - RED: 无。
  - GREEN: 对照 Spec §8 逐条执行；`npm run build` 后启动 Electron（`npx electron .`），验证选择草稿→改稿→撤销/重做→三主题 3:4 PNG（1080×1440）→公众号 HTML→预检阻断→推入草稿箱且无发布入口；Windows 缩放/960px 最小宽度检查。
  - VERIFY: `npm run lint && npm run typecheck && npm test && npm run build && ./scripts/verify.sh` 全部退出码 0；报告测试数量、无新增依赖、secret 扫描无命中；在全新只读上下文完成 Gate 1.5 Anti-Slop Review；若未启动 GUI 明确标注视觉证据未采集。

## Completion Evidence（实现后填写）

- `npm test`：195 通过 / 0 失败（含 `studio-core`、`electron-ipc`、`renderer-shell`、`subagents-and-runtime`）。
- `npm run lint`：通过（62 个 TS、9 个 `packages/core/src/studio` 文件、5 个 renderer 文件；零颜色字面量、8 个 studio token 与三主题块校验）。
- `npm run typecheck`：通过。
- `npm run build`：通过（`Built dist/desktop and dist/packages cleanly.`）。
- `./scripts/verify.sh`：`ALL VERIFY CHECKS PASSED.`（lint、typecheck、195 tests、build、secret scan）。
- Cycle-2 复核修复：`--studio-quote`/`--studio-code` 全量更名为 `--studio-quote-bg`/`--studio-code-bg`（`design-tokens.css` apple/paper/ink、`check-erasable.mjs`、`renderer-shell.test.ts`、`electron-ipc.test.ts`），与 Spec §3.1 及 `STUDIO_TOKEN_NAMES` 对齐；`studio-core.test.ts` 新增两项读取真实 `apps/desktop/src/renderer/design-tokens.css` 的回归测试，断言三主题下 8 个 studio token 全部解析为非空合法值，且卡片 HTML 与公众号 HTML 的引用/代码背景色均为非空。
- 视觉证据（macOS / Windows）：未采集（headless 环境未启动 GUI）。离屏截图路径已由 fake Electron 单测覆盖：`createElectronCardCapture` 安全 webPreferences、`data:` URL、逐页捕获与销毁；`launchDesktopApp` 自动注入 capture 与 `rendererDir`。真实 1080×1440 PNG 与 960px 缩放仍需人工桌面运行确认。
- Gate 1.5 复核结论：独立只读复核提出的 5 项阻断（UI 契约、离屏捕获、生产主题 token、IPC 请求类型、任务/证据状态）已全部修复并通过全量门禁；最终独立复核尚待新只读上下文执行。
