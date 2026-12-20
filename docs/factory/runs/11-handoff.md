# #11（B01）执行交接：HyperFrames 0.10.56 vs MediaDesk 本地渲染器

- 结论状态：**执行完成，待独立验收**（本文件不声称验收通过；不更新 `.ai/features.json` / `.ai/PROJECT.md`）。
- 基线：`origin/main` `124e2cf`，分支 `codex/l0-11-hyperframes`；仅本地提交，未 push/合并/关闭 Issue/安装/发布。
- 证据文件：
  - 详细对比：`docs/factory/runs/11-comparison.md`
  - 结构化 JSON：`docs/factory/runs/11-artifacts/11-{assets,probe,render-metrics,decode-verification,failures}.json`
  - 大产物（不入 git）：`/Users/beansmac/Documents/Codemylife/MediaDesk-runs/b01-artifacts/`
    - `scheme-a/out.mp4`（265,539 B）、`scheme-a/out.srt`
    - `scheme-b/out.mp4`（556,632 B）
    - `scheme-b-offline/out.mp4`（551,484 B，断网 sandbox 复测；目录内另有初步探测件 `localgsap.mp4`、`sandbox-offline.mp4`，与最终件同名内容近似，勿混用）
    - `preview/at-*.png`（HyperFrames `snapshot` 的 27 个预览帧）
  - 临时环境：`/tmp/md-b01-hyperframes`（隔离安装与探针工程）、`/tmp/md-b01-work`（素材、日志、验证脚本）；不保证重启后保留。

## 1. 素材（两方案同一份）

- 选择 **1080×1440 @25fps、15.000s、4 镜各 3.75s**。原因：现有 `encodeVideo` 硬校验 1080×1440/25fps/375 帧，可直接复用而不改产品源码；卡片允许 1080×1920 或 1080×1440。
- 4 张合成 PNG（ffmpeg gradients + Hiragino Sans GB 中文）、真实 macOS `say -v Tingting` 中文 WAV（4 句置于 0.25/4.00/7.75/11.50s，补静音至 15.000s，44.1kHz mono pcm_s16le）、SRT（4 条，带留白便于测边界）、`script.txt`。SHA-256 见 `11-assets.json`。
- 方案 A：`encodeVideo` 出 MP4 + 独立 SRT sidecar（不烧录字幕）。
- 方案 B：同一批素材写 HTML 时间轴（4 `<img>` + 4 字幕 `<div>` + `<audio>`，25fps），字幕烧录进画面。

## 2. 执行命令与退出码

| # | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 1 | `cd /tmp/md-b01-hyperframes && npm install hyperframes@0.10.56 --no-audit --no-fund` | 0 | added 81 packages，`node_modules` 128.8 MiB |
| 2 | `npx hyperframes doctor`（隔离目录） | 0 | Node/FFmpeg 通过；`Chrome Not downloaded yet: render downloads chrome-headless-shell 158.0.8127.107 first.` |
| 3 | 默认 Chrome 路径 `render -o scheme-b/out.mp4` | **1** | 需下载 chrome-headless-shell 158.0.8127.107，下载失败（TLS 断开），无输出 |
| 4 | `node /tmp/md-b01-work/render-a.mjs`（直接 import `apps/desktop/src/main/video-encoder.ts` 的 `encodeVideo(pages, 3.75, audio)`） | 0 | 产出 `scheme-a/out.mp4` + `out.srt` |
| 5 | `HYPERFRAMES_BROWSER_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node .../hyperframes.mjs render -o scheme-b/out.mp4`（auto workers=4） | 0 | 产出 `scheme-b/out.mp4` |
| 6 | `sandbox-exec` 断网(仅 localhost) + 系统 Chrome + 本地 vendored GSAP + `HYPERFRAMES_CHROME_SANDBOX=0` + `--workers 1` render（`/tmp/md-b01-hyperframes/projects/b01-hf-offline`） | 0 | 产出 `scheme-b-offline/out.mp4`（7.4s） |
| 7 | `hyperframes snapshot --at 0,0.16,0.2,0.24,3.48,…,14.96 --keep -o .../preview` | 0 | 27 张预览帧 |
| 8 | `hyperframes lint . --json` / `check --json`（正常工程） | 0 / 0 | lint 0 error、1 warning（`timeline_track_too_dense`）；check `ok:true`（lint/runtime/layout/motion/contrast 均真） |
| 9 | 失败场景（损坏/缺失图片、缺字体、strict、旧输出）见第 5 节 | 混合 | 详见 `11-failures.json` |
| 10 | `./scripts/verify.sh` | 0 | 见第 7 节 |

方案 A 渲染在外部 sandbox-exec 里复测时报 EPIPE（嵌套 sandbox-exec 不支持），未计为通过证据；其内置 ffmpeg/ffprobe sandbox profile 为 `(deny default)` 且无 network 允许项，离线由构造保证。

## 3. ffprobe JSON 摘要（`-count_frames`，完整见 `11-decode-verification.json`）

```json
// A: scheme-a/out.mp4
{"format":{"duration":"15.080000","size":"265539","bit_rate":"140869"},
 "streams":[
  {"codec_type":"video","codec_name":"h264","width":1080,"height":1440,"r_frame_rate":"25/1","avg_frame_rate":"25/1","start_time":"0.080000","duration":"15.000000","nb_read_frames":"375"},
  {"codec_type":"audio","codec_name":"aac","sample_rate":"44100","channels":1,"start_time":"0.000000","duration":"15.080000","nb_read_frames":"647"}]}
// B: scheme-b/out.mp4（scheme-b-offline/out.mp4 流参数相同，size=551484）
{"format":{"duration":"15.000000","size":"556632","bit_rate":"296870"},
 "streams":[
  {"codec_type":"video","codec_name":"h264","width":1080,"height":1440,"r_frame_rate":"25/1","avg_frame_rate":"25/1","start_time":"0.000000","duration":"15.000000","nb_read_frames":"375"},
  {"codec_type":"audio","codec_name":"aac","sample_rate":"48000","channels":2,"start_time":"0.000000","duration":"15.000000","nb_read_frames":"704"}]}
// 源 narration.wav: pcm_s16le 44100Hz mono 15.000000s
```

独立解码（逐帧 27×25 签名 + 字幕带 27×11 签名 + 音频 10ms RMS 能量段）：

- 尺寸/帧率/总帧数：A、B 均 1080×1440 / 25fps / 375 帧 @15.000s；B 容器视频/音频 start_time 均 0，A 视频 start_time 0.08s。
- 镜头切换帧（0 基）：B = 0/94/188/282（PTS 0/3.76/7.52/11.28s）；A = 0/94/188/**281**（PTS 0.08/3.84/7.60/11.32s；第 4 镜提前 1 帧且整体有 80ms 容器偏移）。
- 字幕边界（B）：实测字幕带 MAE 突跳帧 **5–87、97–181、190–274、284–367**，与 SRT 在 25fps 网格上的开/关帧完全一致；A 全程无烧录字幕（SRT 独立）。
- 音轨起点：B 的 7 个语音段与源逐段一致（0.25/1.62/4.01/… s）；A 全部 +0.03s（AAC priming/解码口径）。峰值 RMS：源 7455.7、A 7509.8、B 7454.4。
- 首尾帧：首帧第 1 镜、末帧(374)第 4 镜，A/B 皆符合。
- A vs B 非字幕区逐帧 MAE：平均 0.696、最大 21.16（仅帧 281 因 A 提前切镜）；剔除后平均 0.641、最大 1.16（0–255）。B vs B_offline：平均 0.037、最大 0.06。
- 预览对齐：`snapshot` 25 个帧网格时间点 vs 成片对应帧，字幕状态零偏差，108×144 缩略 MAE 平均 2.329、最大 2.993；非网格时刻 3.85s/11.35s 预览已在精确时刻换字幕，而 25fps 成片下一帧（3.88s/11.36s）才显示（40ms 帧量化）。

## 4. 耗时、资源、体积、许可证

| 指标 | A 本地渲染器 | B HyperFrames 主渲染（4 workers） | B 离线（1 worker） |
| --- | --- | --- | --- |
| 渲染内部耗时 | 1.067 s | 10.8 s（首次 16.9 s） | 7.4 s |
| 墙钟 | 1.151 s | 11.756 s（首次 18.01 s） | 8.4 s |
| 进程树峰值 RSS | 492.8 MB（2 进程） | **2910.7 MB（31 进程）** | 1488.1 MB（10 进程） |
| 输出大小 | 265,539 B（+SRT 285 B） | 556,632 B | 551,484 B |
| 依赖体积 | 仓库源码 3137 B + 系统 FFmpeg 53 MiB（外置） | `node_modules` 128.8 MiB + Chrome.app 2.19 GiB 或另下载 headless-shell（约 28.4 MB 解包的 hyperframes 包在 128.8 MiB 内） | — |

许可证：

- HyperFrames：**Apache-2.0**（`hyperframes@0.10.56`，heygen-com/hyperframes；npm 包内无 LICENSE 文件，仅 package.json 声明）。
- 依赖安装 78 个包：MIT 57、Apache-2.0 9、ISC 6、BSD-3-Clause 2、CC0-1.0 1、0BSD 1、**LGPL-3.0-or-later 1**、Apache-2.0 AND LGPL-3.0-or-later AND MIT 1（sharp/@img/libvips 链，optionalDependencies sharp）。
- 本地路径：Homebrew FFmpeg 7.1.1（`--enable-gpl --enable-libx264`，系统外置，不随仓库/应用打包）；仓库 `package.json` 未增改。

离线能力：

- A：内置 ffmpeg/ffprobe sandbox `(deny default)`，无 network 许可，天然离线。
- B：默认首次渲染会联网下载 `chrome-headless-shell 158.0.8127.107`（本机下载失败 exit 1）；指定系统 Chrome（2.19 GiB）后可运行；仅允许 localhost + 本地资源 + 本地 vendored GSAP（包内 3.15.0）+ 关闭 Chrome 沙箱的外层断网 sandbox 下成功（7.4s，exit 0）。页面网络限制测试日志有 13 条公开地址被拒（`CaptureProxy:REFUSED`），合成素材本身全本地。

## 5. 失败对照（损坏素材 / 缺字体 / 旧预览）

- **A 损坏图片**（slide-03 截断 64B 或非 PNG）：`encodeVideo` 抛 **`视频帧校验失败。`**（0.62–0.65s），**不指名镜头/文件**，不返回输出；工程文件未改。缺文件在调用方读取时 `ENOENT` 指名路径；字体不在 `encodeVideo` 输入范围。
- **B 损坏 PNG（64B）**：`lint` exit 0、`check` exit 0、`render` **exit 0 即使 `--strict`**，产出 508,576 B MP4；第 3 镜全黑（帧 188 起，帧 200 平均 RGB 2,2,3），仅 stderr 内部 `[WARN] drawElement blank-frame suspect … frame 188`。**未指出镜头/文件、未阻断 → 不可接受**。
- **B 缺文件（删 slide-03.png）**：`lint` exit 1 `missing_local_asset` 指名 `assets/slide-03.png`；默认 render exit 0 仍产缺画面 MP4（507,507 B，warning `media_load_failed` 指名 source URL）；`--strict` exit 1、不写新输出（旧 `stale-b.mp4` sha256 不变；调用方须查退出码）。
- **B 缺字体（`"B01 No Such Font"`）**：`lint`/`check`/render 全 exit 1，`font_family_without_font_face` 定位 `index.html:25:9` 与字体族，不产生输出，工程保留；不是镜头号语义。
- 两边都未完全达到 B01“指出具体镜头 + 保留工程 + 不以旧预览冒充输出”；B 的 `--strict` 可覆盖缺文件/字体但**漏掉损坏 PNG**。

## 6. 选用建议与淘汰理由

**建议：本轮保留现有本地 `encodeVideo` 路径为默认；不把 HyperFrames 设为默认发行依赖；保留中立工程格式与按项目切换能力。** 需独立验收与调度方确认。

- 淘汰 B 作为默认的理由：默认需下载固定版本 headless-shell（本机首发失败）；依赖/体积大（129 MiB npm + 2.19 GiB Chrome 或下载，另有 LGPL sharp 链）；峰值内存约为 A 的 6 倍、耗时约 9–10 倍；坏图在 strict 下仍静默产出黑屏 MP4；缺文件默认 best-effort exit 0；离线复测需自托管 GSAP 与关 Chrome 沙箱。
- B 的可用条件（若后续需要 HTML 场景/动效/内联排版）：随包或离线缓存匹配 Chrome/headless-shell；自托管 GSAP；锁定 `hyperframes@0.10.56`（Apache-2.0，注明来源/替换条件）并评估 LGPL；默认 `--strict` + 低 workers + 内存上限；接入前置逐镜素材/字体预检并输出镜头号；不能沿用旧输出文件。
- 同时需另案核查现有 A 的时序：视频容器 `start_time=0.08s`、第 4 镜提前 1 帧、解码音频 +30ms；这些问题影响“预览/导出/成片同一时刻对照”，本任务未改产品源码。

## 7. 仓库验证与改动

- 新增文件（均在本卡可写边界内）：
  - `docs/factory/runs/11-comparison.md`
  - `docs/factory/runs/11-handoff.md`
  - `docs/factory/runs/11-artifacts/11-assets.json`
  - `docs/factory/runs/11-artifacts/11-probe.json`
  - `docs/factory/runs/11-artifacts/11-render-metrics.json`
  - `docs/factory/runs/11-artifacts/11-decode-verification.json`
  - `docs/factory/runs/11-artifacts/11-failures.json`
  - 未新增 `scripts/compare-video-renderers.mjs`（可选；全部命令与 JSON 已记录，验证脚本在 `/tmp/md-b01-work/{make-assets.sh,render-a.mjs,verify.py,measure.py,fail-a.mjs}`）。
- 未修改：`package.json`、`package-lock.json`、`.ai/PROJECT.md`、`docs/prd/*`、`scripts/verify.sh`、`acceptance/*`、产品源码。
- `./scripts/verify.sh`：提交前运行，结果见提交说明/本会话记录（要求 ALL VERIFY CHECKS PASSED 后本地提交）。

## 8. 未测项

- 未做独立验收/留出新样本回测；未测内容准确性、审美、平台交付与公开发布。
- 未测 `hyperframes preview` Studio 交互、`play`、`benchmark`、`transcribe`、`tts`、`capture`、`share`/`cloud`/`lambda`/`cloudrun`、Docker 模式。
- 未测 electron-builder 打包体积/签名、Windows/Linux、真实断网安装流程。
- 未测非 15s、非 4 镜、非 25fps、转场动画/复杂 CSS/WebGL/动效、其他字体。
- 未在 CLI 进程级完全断网下验证全部遥测/更新检查网络行为（已 `telemetry disable`、`HYPERFRAMES_NO_UPDATE_CHECK=1`，并做页面网络限制与外层 sandbox 断网复测）。
