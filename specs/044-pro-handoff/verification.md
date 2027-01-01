# M44 · 专业软件接管与续剪独立验收记录

- 被测实现提交：`f1c928c8de`（`feat(pro): implement M44 pro handoff probe, non-destructive reconcile, Blender METAL gate and 3-layer code-video`）
- 基线：`8c4237ac244e4f68f3d9b43321caffcf7b6c0fb7`
- 实现者：`claude-code-m44`（Claude Code 单工位写入与自测）
- 独立只读验收方：`antigravity-m44-verifier`（未修改 `apps/` 或 `packages/`）
- 验收等级：`local_artifact`（`product` 为 `NOT_VERIFIED`）
- 隔离候选包：`/Volumes/Lenovo PS10/Alca-Work/builds/m44-f1c928c8de/Alca.app`
  - `Contents/Resources/app.asar` SHA-256：`424fc74fce0e05d7693eef327b01785888dd26e66616596850a551d24a98b6b9`
  - `codesign --verify --deep --strict`：`CODESIGN_OK`
  - `/Applications/Alca.app` 未覆盖；`~/Library/Application Support/Alca` 未读写；无真实平台上传或发布

## 工程验证（独立复跑，全部退出码 0）

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node --test apps/desktop/tests/event-*.test.mjs apps/desktop/tests/radio-engine.test.mjs apps/desktop/tests/studio-editor.test.mjs apps/desktop/tests/pro-handoff-engine.test.mjs` | 0 | 53/53 passed (`30.43s`) |
| `node_modules/.bin/tsc -p apps/desktop/tsconfig.host.json --noEmit` | 0 | host typecheck clean |
| `node_modules/.bin/tsrs -p tsconfig.client.json` | 0 | client aggregate typecheck clean |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 1) | 0 | 71/71 files, 787/787 tests (`22.09s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 2) | 0 | 71/71 files, 787/787 tests (`20.71s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=1` | 0 | 71/71 files, 787/787 tests (`51.66s`) |
| `MEDIADESK_LOCAL=1 corepack pnpm run package:desktop:mac:arm64:unsigned -- --dir` | 0 | `4m45s`, `CODESIGN_OK` |

## 独立后端实测（`verify-m44-backend.mjs`）

- 真实只读环境探测：Blender `5.3.1`（`Apple M3 (GPU - 10 cores)` `METAL` 可用，`BLENDER_EEVEE` 可用）、中文字体 `/System/Library/Fonts/Hiragino Sans GB.ttc`、`剪映专业版`与`Adobe Photoshop` 本机未安装（**M35.1 `T042` 诚实保持 `t042Blocked: true`**）、开源许可表 `Cash-OneTake/onetake` 标为 `PolyForm-Noncommercial-1.0.0` / `blocked_commercial`。
- 非破坏工作副本续剪与冲突保留（真实 M42 `mcdc-ama-mandarin-20m.webm`）：
  - 模拟外部磁盘修改（缩短 A 终点 `608 -> 605`、改写 B 字幕为 `作者手改字幕`），AI 续剪提出冲突变更与非冲突新增片段 C。
  - 2 处冲突全部保留双候选且未覆盖手改，非冲突 C 片段正常合入。
  - 渲染 `pro-reconciled-16x9.mp4`（SHA-256 `32d335847e6a95d10d859b9d4e2d70b6b56897984c79767cfb1d9ba01eeadeb2`）：`ffprobe` 实测 `1280×720`、视频 `14.96s` / 音频 `15.00s`。
- Blender 5.3.1 `CYCLES_METAL` 真 3D 单帧定妆门禁：
  - `pro-blender-hero-16x9.png`（SHA-256 `ae7106140f4bc9efeaace82231369b525af098433aee650e925e0d45def33103`）：`CYCLES_METAL` 实测 `3763ms`、`rgba` 透明通道、视锥 `[0.2991..0.6908, 0.1319..0.7898]` 安全未出框。
  - `.blend` 检查点 `pro-blender-hero.blend`（`102,682 B`，SHA-256 `ad4bac11fa4d075c318e572a26c57665b6c83994cda8f086d715c27a8b998338`）。
  - 负向出框反例（距离 `2.2`、`BLENDER_EEVEE`）：`clipped: true`（`minY: -1.2361`）。
  - 负向序列门禁（`heroApproved: false`）：拒绝启动。
  - 通过门禁后渲染 6 帧短序列 `pro-blender-seq.mp4`（`13658ms`，SHA-256 `10e0b538ce18dfeb514c11265a5ee7caf29384c7e18ea7ff4b229ffe6f312a78`）。
  - 主动取消 Blender 进程：`358ms` 终止，零残留进程与临时目录。
- 三层夹心代码剪辑与预检：
  - 负向预检全部拒绝（重复 `<video>` ID、非法动画属性 `left`、7 层超上限）。
  - `pro-codevideo-16x9.mp4`（`1280×720`、音频 `4.01s`，SHA-256 `f8c5f1141d5e720a52ffc50b67e682d3fb85eab75be8460c81cbdf5a297cd928`）与 `pro-codevideo-9x16.mp4`（`720×1280`，SHA-256 `0d1548be2da9f9b570f77b5d07effdef5319b5f67524c28b8da980015c463ab9`）真实合成 M42 底板 + Blender 3D RGBA 静图 + 中文 `drawtext` + 绿幕 `chromakey`/`despill` 去色溢前景。
- M42 原始 CC BY-SA 4.0 素材 SHA-256 核对未变；零残留 `ffmpeg`/`Blender` 进程与 `alca-*` 临时目录。

## 独立隔离客户端实测（`verify-m44-client.cjs`）

隔离 `--user-data-dir=/Volumes/AlcaFieldQA/m44-verify`，两轮会话 `INDEP_M44_CLIENT_PASS`（`32s`）：
- 实时环境探测、T042 诚实阻塞提示、`Cash-OneTake` `PolyForm-Noncommercial-1.0.0` 阻断可见。
- 副本手改（片段 1 终点 `603.5`、片段 2 字幕 `作者手改字幕`）、AI 续剪冲突双候选保留与「保留手改」裁决、导出 `client-pro-reconciled.mp4`（`1280×720`、视频 `12.48s` / 音频 `12.52s`，SHA-256 `f5852672209072302a58d60e679d48795c7a3cf1160839fc7cf505fed0210eed`）。
- Blender 单帧定妆门禁：定妆前「渲染短序列」禁用；`CYCLES_METAL` 实机 `4935ms` 渲染出图且视锥安全；勾选通过后解锁。
- 三层代码剪辑预检通过并导出 `client-pro-codevideo.mp4`（`4.01s`，SHA-256 `cc012b8859b12bfc27478c32ba6866de190711f960ec0222f32ca04a7cdf0b0a`）。
- `overflow360=false`；重启后片段 1 终点 `603.5`、片段 2 字幕与中文大字完整恢复。

## 目视截图复核与已知观察（非阻断）

- 渲染帧 `pro-blender-hero-16x9.png`、`pro-reconciled-frame.png`、`pro-codevideo-16x9-frame.png`、`pro-codevideo-9x16-frame.png` 均目视确认：3D 透明通道无黑底、绿幕前景零绿边、中文字幕与大字正确渲染、`9:16` 中心裁剪正常。
- 客户截图 `m44-pro-top-920.png`、`m44-pro-blender-920.png`、`m44-pro-360.png` 均目视确认清晰无横向溢出。
- **已知观察（MINOR，待收尾 Computer Use 交互验收统一评估）**：
  - `drawtext` 默认 `borderw=4`（字幕）/ `0.06×fontSize`（大字）配合深色底框，白字视觉略显粗描边/镂空感。
  - 环境探测表格长路径列在 920px 下存在词中断行（如 `Pre/view.app`、`Blen/der`）。
  - 360px 下双层 sticky 顶栏叠加略高。
  - Blender 3D 标题为几何铭牌（`textMode: 'geometric_badge'`），中文大字由 FFmpeg `drawtext` 安全绘制。
  - 首次冷启动 Metal Shader 编译耗时约 `128s`（热态 `2.5–5s`）。

## 局限与未验项

- 本机未安装剪映专业版、Adobe Photoshop、Premiere Pro、Final Cut Pro、DaVinci Resolve，因此真实剪映/PS 窗口接管与 M35.1 `T042` 实机摄影链路仍未验证（保持阻塞标注）。
- 本机未安装 `hyperframes` / `reelcue` CLI；Blender MCP 在线连接与云端数字人未接入。
- 本回执仅构成 `local_artifact` 本地产物验收，不代表产品级通过。
