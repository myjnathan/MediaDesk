# M45 技术与执行计划

基线 `main` = `d1e889f8747bead6510ed2432e05e0b472b7bfb8`。Claude Code 单工位写入与自测，Antigravity 只读审查与独立验收（严禁代改产品代码）。每切片最多两轮返修；回退至 `d1e889f874` 无持久化迁移。

## 模块与接口边界

1. **`apps/desktop/src/multi-platform-engine.ts`**（新模块，复用 `event-engine.ts` 导出的 `runProcess`、`tempDir`、`tool`、`probe`、`ffmpeg`、`toolError`、`interrupted`）：
   - `renderParameterizedVariants(spec, control?)`：Zod 严格校验 `masterHash`、`sourceClip: { path, start, end }`、`rows[]`（1–8 行；唯一 `rowId`；唯一 `(platform, accountId, rowId)`；`aspect: '16:9' | '9:16'`；`variables: { title, badge, hook, cta }`；`platform === 'x'` 时合计码点 `<= 280`）。逐行在 `tempDir()` 内渲染独立 MP4（输入 `-ss` + `atrim=duration=<len>,asetpts=PTS-STARTPTS` 音视频对齐，`1280x720` 或 `720x1280` scale/crop，`drawtext=textfile=...` macOS CJK 字体，`borderw=2`），计算真实 `sha256`、`probe` 与 `manifestJson`。支持 `active()` + `signal` 取消杀进程与清临时目录。
2. **IPC 与桥接**（最小改动 `event-service.ts`、`event-access.ts`、`preload-app.ts`）：
   - 新增 `multi-render-batch`，沿用 `DESKTOP_IPC.eventProduction` / `eventProductionCancel`；`event-access.ts` 通过 `resolve()` / `sameScope()` 校验 `sourceClip.file`；`preload-app.ts` 暴露 `alcaEvent.multiRenderBatch`。
3. **`packages/client/ui-layout/src/client/multi-platform.ts`**（纯函数，无 DOM）：
   - `PLATFORM_SUPPORT_MATRIX`（7 端只读支持矩阵）
   - `buildFactMaster`、`updateMasterFacts`
   - `derivePlatformEdition`、`editEdition`、`setAccountStatus`、`prepareLocalEdition`、`retryAffectedEditions`
   - `parseVariantRows`、`serializeVariantRows`、`buildCompositionVariablesHtml`、`buildDeliveryManifest`
4. **`packages/client/ui-layout/src/client/MultiPlatformDesk.tsx` + `MultiPlatformDesk.module.css`**：
   - 无第二层 sticky 顶栏，表格 `overflow-wrap: break-word`。
   - 四区块：事实母版、七端支持层级矩阵与多账号隔离、独立派生稿与发布前准备（含转入创作台本地草稿与导出清单）、参数化批量变体模板（`rows.json` + `data-composition-variables` + 真实批量渲染 MP4 + 取消）。
   - 状态持久化至 `localStorage`（`alca.multi.1.<scope>`，不存 MP4 字节）。
5. **最小接线**：
   - `packages/client/ui-layout/src/client/event-bridge.ts`：新增 M45 类型与 `multiRenderBatch`。
   - `packages/client/ui-layout/src/client/EventDesk.tsx`：顶栏新增第四项 `多端交付`，`Props['onDraft']` channel 放宽为 `Channel`（与 `Studio.tsx` 对齐）。
   - `packages/client/ui-layout/src/client/Studio.tsx`：仅 1 行放宽 `eventDraft` 的 channel 参数类型至 `Channel`（`小红书 | 抖音 | 公众号 | 视频号 | 哔哩哔哩 | 快手 | X 英文 | TikTok | Instagram | YouTube`），不影响已有调用与测试。

## 风险与验证分层
- 后端集成：`apps/desktop/tests/multi-platform-engine.test.mjs`（实测 `16:9` + `9:16` 变体 MP4、音视频对齐、重复 ID / X 超 280 拒绝、取消清理）。
- L1 纯函数：`packages/client/ui-layout/tests/multi-platform.client.spec.ts`（母版哈希、7 端原生派生、改一端不污染另一端、母版更新/改稿变 stale、账号过期隔离、账号不匹配拒绝、仅重试受影响项、`rows.json` 与 `data-composition-variables`）。
- L2 组件与回归：`packages/client/ui-layout/tests/multi-platform-desk.client.spec.tsx` + 全量 `ui-layout/tests`（2× `--maxWorkers=4` + `--maxWorkers=1`）。
- L3 独立实机验收：真实 M42 中文素材 + 隔离打包 `Alca.app` 全旅程、独立 `ffprobe` 与目视核验截图和变体视频帧。
