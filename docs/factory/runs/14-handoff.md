# B04 配音 · 执行交接（#14）

- 日期：2026-12-20
- 分支 / 起点：`codex/l0-14-voice` ← `origin/main` `0db0685`
- 实现提交 SHA：`cde73348c6adc64c4cb025dc615cf8fe7893e111`（本地提交，未 push、未合并、未关闭 Issue）
- 本交接文件另行文档提交，不改变实现提交。
- 缺口检查：`docs/factory/runs/14-gap.md`

## 差异

- `apps/desktop/src/shared/voice.ts`（新增）：两档语速 `standard=205` / `slow=170`、已授权声音 `Tingting` 与校验。
- `apps/desktop/src/main/narration.ts`：
  - `narrate(folder, lines, {speeds, voice, cacheDir, synth, timeoutMs, force})` 保留旧返回字段并新增 `totalSeconds/segments/subtitles/reused/synthesized/voice`；
  - 内容寻址片段缓存（声音+语速+清洗后文本摘要），复用未改段字节、起点移动仍复用；逐段 `segmentAudio` 供单段试听/强制重合成；
  - `buildNarrationSubtitles` 由段 `startSec/endSec` 生成 SRT，校验段数、起止、相邻重叠、音轨越界；
  - `NarrationError` 携带 `segment` 与 `reason`（`offline`/`timeout`/`invalid`/`subtitle-bounds`），报错点名段号并说明保留已有音轨；未授权音色直接拒绝，不降级无声。
- `apps/desktop/src/main/story-delivery.ts`：`prepare("voice")` 接受逐段语速；写入 `中文配音/旁白.json`（声音、语速、逐段起止/摘要、整轨摘要）；同语速只读复用；换语速时只重合成变化段并原子替换交付目录，失败保留旧目录；`readVoiceState`/`scriptLines` 供 IPC 读取。
- `apps/desktop/src/main/works.ts`：`studio:works` 新增 `voice-state`、`voice-segment`；`prepare` 接收 `speeds` 并透传段级失败信息；缓存位于 `<dataDir>/.voice-cache`。
- `apps/desktop/src/renderer-react/story/Voice.tsx`（新增）、`Delivery.tsx`、`StoryDesk.tsx`、`studio.css`：逐段语速下拉、试听（必要时单段合成并播放）、重合成（强制单段）、声音授权说明；应用配音传逐段语速；重开从 `旁白.json` 恢复语速。
- `tests/narration-voice.test.ts`（新增）：跨平台确定性回归（注入合成器）与受平台守卫的真实 `say` 用例。
- `scripts/smoke-voice.mjs`（新增）：macOS 真实 `say` 三段稿实测脚本，独立 WAV 解析 + `afinfo`/`ffprobe` 读取器、字幕对齐、波形首尾与单段重合成校验，并生成产物。
- `docs/factory/runs/14-artifacts/**`：实测产物。
- 未修改：`.ai/**`、`docs/prd/**`、`scripts/verify.sh`、任何 `acceptance/` 目录。未改旧测试断言。

## 命令与退出码

| 命令 | 退出码 | 结果摘要 |
| --- | --- | --- |
| 基线 `./scripts/verify.sh` | 127 | 本地 `node_modules` 软链目标 `MediaDesk-build-0db0685` 已不存在导致 `oxlint` 缺失；将本地软链改指向依赖版本一致的 `MediaDesk-Agy/node_modules`（未入库） |
| 基线 `./scripts/verify.sh`（修复软链后） | 1 | lint/typecheck/273 tests/build 通过；E2E 在 `smoke-side` 因并行窗口抢占失焦失败（改动前已存在） |
| `npm run lint` | 0 | 182 TS + 1 studio + 50 renderer 检查通过 |
| `npm run lint:dead` | 0 | knip 无未用导出/未列二进制度 |
| `npm run typecheck` | 0 | tsc 通过 |
| `npm test` | 0 | 281 tests / 281 pass / 0 fail（基线 273 + 新增 8） |
| `node scripts/smoke-voice.mjs` | 0 | 真实 `say` 三段稿、两档语速、独立读取器、字幕对齐、单段重合成通过 |
| `./scripts/verify.sh`（最终代码后） | 0 | 8/8 门禁，281 tests，Electron 构建与三段 E2E 全通过，`ALL VERIFY CHECKS PASSED.` |
| 临时 Playwright UI 走查 | 0 | 选择第 2 段慢速 → 试听（已重新合成，4.46s）→ 再试听（复用已有片段）→ 生成配音（配音视频已入库，未上传） |

首轮 E2E 失焦为环境并发窗口问题；单独重跑 `node scripts/smoke-side.mjs` 通过（exit 0），最终全量 `verify.sh` 通过。

## 实测产物位置与摘要（真实 `say`，合成文本）

根目录：`docs/factory/runs/14-artifacts/`

- `report.json` sha256 `4c5e219e88788a95ab1c3bdce0a5cc49a3660f96e7b951ddce534bd803b8166e`
- `standard/旁白.wav`（529244 bytes）sha256 `34e829ce66b81f1f17e6db3840c5a01921423c43785d80a044cfe32a1bb72623`
- `standard/字幕.srt` sha256 `42659a569e0ca11bc34d1c3212ee28c00fec777d7f5d47d047735914e4b6adc3`
- `edited-second-slow/旁白.wav`（793844 bytes）sha256 `46d9cc0751533b75e34815b8583d123e8237c845032bdd0cb205d94913333901`
- `edited-second-slow/字幕.srt` sha256 `6102971b73de074514b1808336a3473f1c1e8f72ad9b63fa3576f94e70952374`

独立读取器：`afinfo`（整轨与逐段槽位 WAV 均为 `1ch/22050Hz/Int16`）；逐段 WAV 在 `分段/`，`分段.json` 记录波形与摘要。文本含数字（2026/3/2/30）、英文缩写（AI/OK）、停顿标点。

| 运行 | 槽位/总长 | 段 | 语速 | 字幕区间 | 实际片段 | 可听区间 | 行为 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| standard | 4s / 12s | 1 | standard | 00:00:00,000 → 00:00:04,000 | 2.887s | 0.0042–2.8547s | 首次合成 |
| standard | | 2 | standard | 00:00:04,000 → 00:00:08,000 | 3.422s | 4.0023–7.3982s | 首次合成 |
| standard | | 3 | standard | 00:00:08,000 → 00:00:12,000 | 2.444s | 8.0106–10.4240s | 首次合成 |
| 改第2段+慢速 | 6s / 18s | 1 | standard | 00:00:00,000 → 00:00:06,000 | 2.887s | 0.0042–2.8547s | 复用，摘要 `a87cebfd…` 不变 |
| 改第2段+慢速 | | 2 | slow | 00:00:06,000 → 00:00:12,000 | 4.754s | 6.0016–10.7332s | 仅此段重合成，摘要变化 |
| 改第2段+慢速 | | 3 | standard | 00:00:12,000 → 00:00:18,000 | 2.444s | 12.0106–14.4240s | 复用，摘要 `1b8f4187…` 不变 |

逐段首尾静音均 ≤0.03s，波形未越槽位；字幕条数与段 `start/end` 完全一致；相邻段首尾相接不重叠；重合成仅第 2 段（`reused=[0,2]`、`synthesized=[1]`），其余两段片段摘要与波形字节不变且起点由 8s 移至 12s。

另做 macOS 临时集成：真实 `prepare("voice")` 生成 `中文配音/{旁白.wav,字幕.srt,旁白.json,视频.mp4,...}`；重开复用 `reused:true`；单段慢速试听后重应用仅更新第 2 段语速，槽位 3s→4s、字幕与 `视频.mp4` 更新。未纳入仓库脚本产物。

## 真实与确定性测试分列

- **真实（macOS 本机）**：`scripts/smoke-voice.mjs`；`tests/narration-voice.test.ts` 中平台守卫的真实 `say` 用例（本次运行通过）；临时 `prepare("voice")` 集成与 Electron UI 走查。
- **确定性（跨平台，注入合成器）**：`tests/narration-voice.test.ts` 7 例覆盖两档语速/时间轴/SRT、改第二段复用、超时/离线/字幕越界（30s 上限与 SRT 越界）、未授权音色拒绝、单段试听缓存与强制重合成、`prepare` 失败不改动已有交付目录；`tests/narration.test.ts` 原有 8 例保持通过。
- **非 macOS CI**：真实 `say` 用例与 `smoke-voice.mjs` 以平台守卫跳过并明示；确定性测试不依赖 `say`。

## 未测项与限制

- 尚未在非 macOS CI 实机执行（本机仅 macOS），平台守卫为静态与本地逻辑验证。
- 独立验收、产品走查未执行；本交接不声称独立验收通过。
- 未评估合成语音的内容准确性、自然度或审美；未连接外部 TTS/未授权音色。
- 未做真实断网环境；离线/超时通过注入合成器与失败保留路径验证。
- 跨版本（改稿保存新作品）复用依赖共享 `<dataDir>/.voice-cache`，未作为 UI 路径单独走查。
- 真实平台上传、剪映工程与公开验收不在本项，未操作。

## 回退

- 回退实现提交 `cde7334` 即可恢复旧行为；既有音轨/字幕在 `中文配音/` 内原子保留，更新失败不改旧版本。
- 本地环境：`node_modules` 软链原目标缺失，已在本工作树改指向 `/Users/beansmac/Documents/Codemylife/MediaDesk-Agy/node_modules`（未提交，可逆）。
