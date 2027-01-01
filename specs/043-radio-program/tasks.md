# M43 广播节目制作工作包

- [x] T073 [US1] Claude Code 实现 `apps/desktop/src/radio-engine.ts` 并接入 `event-service.ts`、`event-access.ts`、`preload-app.ts`，补 `apps/desktop/tests/radio-engine.test.mjs`（实测 48kHz 24-bit WAV / 192k MP3、EBU R128、削波/错采样率反例必拒、频谱 PNG、参考风格、三套盲听预览、温和避让、取消与临时目录清理）。
- [x] T074 [US2] Claude Code 实现 `packages/client/ui-layout/src/client/radio-plan.ts` 与 `radio-plan.client.spec.ts`（主题问答节目单、否定更正/孤立问答/未核实说话人审计、锁定轨保护、缺主持录音分件标注、来源表与免责声明）。
- [x] T075 [US3] Claude Code 实现 `RadioDesk.tsx`、`RadioDesk.module.css`、`event-bridge.ts` 广播方法与 `EventDesk.tsx` 顶栏双模式切换，补 `radio-desk.client.spec.tsx`（A/B 原声对比、上下文回听、轨锁、盲听人声开关、QC 与频谱展示、取消保稿、360/920 无溢出且零回归）。
- [x] T076 [US4] Antigravity 独立验收：基于真实 M42 中文素材（`mcdc-20m`、`eduwiki-106m`、`standalone-audio-offset.wav`）在隔离打包 `Alca.app` 验证 48kHz 24-bit WAV/MP3、独立 `ffprobe`/`ebur128` 核验、反例拒绝、盲听与缺主持标注、重启恢复与 `pai-gate4 --require-ui-parity`。
