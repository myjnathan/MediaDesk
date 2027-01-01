# M43 技术与执行计划

基线 `main` = `0920906abe1f272bca090574cbe8ea02363a33c6`。Claude Code 单工位写入与自测，Antigravity 只读审查与独立验收（严禁代改产品代码）。每切片最多两轮返修，同一要求复发即暂停重评方案。回退至 `0920906abe` 无持久化迁移。

## 模块与接口边界

1. **`apps/desktop/src/radio-engine.ts`**（复用 `event-engine.ts` 导出的 `runProcess`、`eventTempRoot`、`tool`、`probe`、`publish` 与 `allowed` 白名单）：
   - `measureAudioQc(path, options?)`：实测 FFmpeg `ffprobe`（codec/sampleRate/channels/bitDepth/bitRate/duration）+ `ebur128=peak=true`（`integratedLufs`、`truePeakDbtp`、`lra`）+ 1–4 kHz 带通 vs 全频 RMS（`vocalClarityDb`）+ 动态抽吸启发式（窗口 RMS 突降方差）+ `showspectrumpic` PNG（返回 `{ metrics, checks, spectrumPng, passed, warnings, disclaimer }`）。目标参考：`-14 LUFS ± 1.0`、`<= -1.0 dBTP`、`48000 Hz`。明确对削波（`> -1.0 dBTP`）、错误采样率或静音文件标红告警。
   - `analyzeReferenceStyle(path, options?)`：只读取频段（低 60–250 Hz / 中 250–2500 Hz / 高 2500–8000 Hz）相对能量、衰减/静音占比（空间密度）与动态范围（LRA），输出脱敏数值特征，禁止输出或缓存原音频样本。
   - `synthesizeStylePreview(spec, options?)`：按 `direction: 'A' | 'B' | 'C'` 与切点/停顿时间点，本地 FFmpeg `aevalsrc` 合成原创低干扰铺底与柔和过渡音（三组和声/音色/脉冲密度明显不同）；可选混入用户已授权采访片段（`withVoice: boolean`）并按温和 `sidechaincompress` 避让，导出 48kHz WAV 字节。
   - `mixRadioProgram(spec, options?)`：支持 `interview`（必需）、`host`（可选）、`ambience`（可选）、`music`（可选路径或程序化方向）四轨独立 `gainDb`、`fadeInSec`、`fadeOutSec`、`muted`、`locked`；支持 `processing: 'raw' | 'broadcast_ref'`（处理链：`highpass=f=80,afftdn=nr=8,equalizer=f=2600:t=q:w=1.2:g=2,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180,sidechaincompress`（仅当存在铺底或音乐轨）, `loudnorm=I=-14:TP=-1.2:LRA=11` 并做二次实测微调或限幅以稳落 `<= -1.0 dBTP`）；支持 `format: 'wav' | 'mp3'`（WAV 强制 `pcm_s24le` 48kHz stereo；MP3 强制 `libmp3lame -b:a 192k -ar 48000`）。返回 `{ audio, qc, hostStatus, disclaimer }`。
2. **IPC 与桥接**（最小改动 `event-service.ts`、`event-access.ts`、`preload-app.ts`、`event-bridge.ts`）：
   - 沿用 `DESKTOP_IPC.eventProduction` 与 `eventProductionCancel`（同一 `owner + project` 隔离与 `requestId` 取消），新增操作：`radio-qc`、`radio-style`、`radio-preview`、`radio-mix`。所有文件输入均经 `selected()` / `openGrant()` 校验，禁止渲染端传入任意输出路径。
3. **`packages/client/ui-layout/src/client/radio-plan.ts`**（纯函数，无 DOM）：
   - `buildRadioRundown(title, cues, options?)`：按来源与主题间隔分组问答、生成导语/串词/结束语、总时长与节目单、`hostStatus`（无主持录音时固定 `'missing_host_recording'`）。
   - `auditRadioCuts(allCues, selectedIds)`：检测被跳过/截断的相邻否定更正撤回句、孤立问句或答句、未填说话人；返回 `{ id, kind, severity, cueId, contextCueIds, message }[]`。
   - `applyScopedTrackUpdate(tracks, targetId, patch)`：尊重 `locked: true` 轨道，批量/自动更新时绝不覆盖已锁定轨道。
   - `formatRadioPackage(rundown, qc, sources)`：输出文字稿、节目单、来源授权表与实测质检摘要（附免责声明）。
4. **`packages/client/ui-layout/src/client/RadioDesk.tsx` + `RadioDesk.module.css`**：
   - 嵌入 `EventDesk` 顶栏模式切换（`粗剪与三端` | `广播节目`），不改 Studio 主右侧卡布局。
   - 包含：主持录音状态提示、导语/串词/结束语编辑、风险列表与「回听上下文」、四轨增益/淡入淡出/静音/锁定与「自动平衡（保留锁定轨）」、参考风格分析与三套盲听预览（A/B/C + 人声开关）、原声 vs 处理 A/B 切换与恢复原声、导出 48kHz 24-bit WAV / 192k MP3 / 节目单来源包、真实 QC 指标与频谱图预览、取消入口。状态按 `scope` 持久化至 `localStorage`（仅存参数与文案，不存大音频）。

## 风险与验证分层
- L1 纯函数单测：`radio-plan.client.spec.ts`。
- 后端集成单测：`radio-engine.test.mjs`（含真实 FFmpeg 编解码、`pcm_s24le`/48kHz、削波/22050Hz 反例必被 QC 拒绝、频谱 PNG 头、三套盲听 SHA-256 互异、取消杀进程与 `ALCA_EVENT_TMPDIR` 清理）。
- L2 组件与并发测试：`radio-desk.client.spec.tsx` + 全量 `ui-layout/tests`（`--maxWorkers=4` 连跑与 `--maxWorkers=1`）。
- L3 独立实机验收：使用 M42 真实 CC 中文录像在隔离打包 `Alca.app` 走查导出、独立 `ffprobe` + `ebur128` 校验、视觉检查 360/920 截图与频谱图。
- 风险：`loudnorm` 单次动态模式对极短音频偶有真实峰值偏高，采用两遍测量或 `loudnorm=I=-14:TP=-1.5:LRA=11:linear=true` + 实测回读确保 `<= -1.0 dBTP`。
