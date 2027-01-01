# M45 一份事实，多平台独立交付工作包

- [x] T081 [US1] Claude Code 实现 `apps/desktop/src/multi-platform-engine.ts` 并接入 `event-service.ts`、`event-access.ts`、`preload-app.ts`，补 `apps/desktop/tests/multi-platform-engine.test.mjs`（参数化 `16:9`/`9:16` 批量变体渲染、M42 `atrim` 音轨完整性、`borderw=2` CJK `drawtext`、重复键/X 超 280 拒绝、取消杀进程与 `ALCA_EVENT_TMPDIR` 清理）。
- [x] T082 [US2] Claude Code 实现 `packages/client/ui-layout/src/client/multi-platform.ts` 与 `multi-platform.client.spec.ts`（事实母版与哈希、七端支持层级矩阵、七端原生表达派生、改稿/母版更新 stale 失效、账号过期隔离、账号核对拒绝、仅重试受影响项、`rows.json` 与 `data-composition-variables`）。
- [x] T083 [US3] Claude Code 实现 `MultiPlatformDesk.tsx`、`MultiPlatformDesk.module.css`、`event-bridge.ts` M45 方法、`EventDesk.tsx` 第四模式 `多端交付` 及 `Studio.tsx` `eventDraft` 类型放宽，补 `multi-platform-desk.client.spec.tsx`（无二层 sticky 顶栏、360/920 零溢出、全隔离交互与零回归）。
- [x] T084 [US4] Antigravity 独立验收：基于真实 M42 中文素材在隔离打包 `Alca.app` 验证多平台独立派生、账号过期与改一端不污染另一端、仅重试受影响项、`16:9`/`9:16` 批量变体 MP4 实测与帧检查、重启恢复及 `pai-gate4 --require-ui-parity`。
