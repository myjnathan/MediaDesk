# B01 渲染器对照：MediaDesk 本地 ffmpeg 路径 vs HyperFrames 0.10.56

- 任务：#11（B01 短片预览与导出）｜基线 `124e2cf`（origin/main）｜工作树 `codex/l0-11-hyperframes`
- 依据：`docs/prd/B01.md`、`docs/prd/rules.md`、`docs/factory/phase-a.md`、`docs/product.md`
- 状态：**执行证据与选用建议，尚未独立验收**。本文件不声明通过，不更新 `.ai/features.json`。
- 原始数据：`docs/factory/runs/11-artifacts/*.json`；大文件（MP4/PNG/探针工程）在 `/Users/beansmac/Documents/Codemylife/MediaDesk-runs/b01-artifacts/`，不入 git。
- 临时环境：`/tmp/md-b01-hyperframes`（npm 安装与 HyperFrames 工程）、`/tmp/md-b01-work`（合成素材与验证脚本）。未改动仓库 `package.json`、`package-lock.json` 或任何产品源码。

## 1. 对照素材（两方案共用同一份）

- 规格选择：**1080×1440（3:4 竖屏）@25fps、15.000s、四镜各 3.75s**。选 1080×1440 是因为现有 `apps/desktop/src/main/video-encoder.ts` 固定校验 `1080×1440`、`25fps`、`nb_read_frames === seconds*100`，可直接复用 `encodeVideo`，不改产品代码；卡片允许 1080×1920 或 1080×1440。
- 4 张合成 PNG（ffmpeg gradients + 系统中文字体 Hiragino Sans GB 绘制标题/编号）、真实 macOS `say -v Tingting` 逐句生成的中文 WAV（4 句分别放在 0.25/4.00/7.75/11.50s，补静音到 15.000s，44.1kHz mono pcm_s16le）、通用脚本 `script.txt`、SRT 字幕（4 条，带 0.2–0.35s 前后留白，便于检验字幕边界帧）：
  - 1：00:00:00,200 → 00:00:03,500 雨天拍照，先找窗边的柔光。
  - 2：00:00:03,850 → 00:00:07,250 手机放低，倒影也能讲故事。
  - 3：00:00:07,600 → 00:00:11,000 把雨伞当作前景的框架。
  - 4：00:00:11,350 → 00:00:14,700 最后一张，留白让画面呼吸。
- 素材 SHA-256、脚本行与时间轴见 `11-artifacts/11-assets.json`。
- 方案 A 输出 `out.mp4` + 独立 `out.srt`（MediaDesk 现有形态：字幕为 sidecar，不烧录进画面）。
- 方案 B 用同一批 PNG/WAV/SRT 文本与同一时间轴写成 HTML 合成（4 个 `<img class="clip">` + 4 个字幕 `<div class="clip">` + `<audio>`，25fps，根 `data-duration="15"`）；输出 MP4 把字幕烧录进画面（HTML 场景即渲染源），SRT 时间与文本逐条一致。

## 2. HyperFrames 安装与能力探测（隔离目录）

| 项目 | 结果 |
| --- | --- |
| 包 | `hyperframes@0.10.56`，来源 `github.com/heygen-com/hyperframes`（packages/cli） |
| 许可证 | **Apache-2.0**（package.json 声明；npm 包内无 LICENSE 文本文件）。78 个安装包许可分布：MIT 57、Apache-2.0 9、ISC 6、BSD-3-Clause 2、CC0-1.0 1、0BSD 1、**LGPL-3.0-or-later 1**、Apache-2.0 AND LGPL-3.0-or-later AND MIT 1（sharp/@img/libvips 原生链） |
| 安装命令/退出码 | `cd /tmp/md-b01-hyperframes && npm install hyperframes@0.10.56 --no-audit --no-fund` → exit 0，`added 81 packages in 2m` |
| 体积 | npm 解包 28,415,211 B（826 files）；实际 `node_modules` 128.8 MiB（131,848 KB，含平台可选包）；`hyperframes` 包 32.0 MiB；系统 Chrome.app 2.19 GiB（2,292,336 KB）；Homebrew FFmpeg 目录 53 MiB |
| 运行时要求 | Node ≥22.19（本机 v24.15.0）；FFmpeg/FFprobe 系统外置（本机 7.1.1，Homebrew 构建含 `--enable-gpl --enable-libx264`）；渲染需 Chrome/Chromium 与本地 HTTP 服务（Chrome CDP） |
| 浏览器默认行为 | `hyperframes doctor` 提示 `Chrome Not downloaded yet: render downloads chrome-headless-shell 158.0.8127.107 first.` **默认 render 在隔离目录直接失败 exit 1**：下载 `chrome-headless-shell 158.0.8127.107` 失败（`DefaultProvider: Client network socket disconnected before secure TLS connection was established`） |
| 可用替代 | `HYPERFRAMES_BROWSER_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"`（本机 Chrome 159.0.8154.108）→ render exit 0；CLI 明确说任何 Chrome 可用于 screenshot 路径，fast capture/beginframe 路径需匹配的 headless-shell |
| 离线可用性 | ① `PRODUCER_RESTRICT_PAGE_NETWORK=1`（仅允许本地/白名单）下渲染成功，但日志 13 条 `[CaptureProxy:REFUSED] class=reserved`；把模板 CDN `gsap@3.15.0` 换为包内 vendored 本地文件后仍成功且有同样的公开地址请求被拒日志（来自 Chrome 后台/404 等，非合成素材请求）；② 全量断网（sandbox-exec `deny network*`，仅放行 localhost 与 unix socket）+ 系统 Chrome + 本地 vendored GSAP + `HYPERFRAMES_CHROME_SANDBOX=0` 渲染成功（exit 0，7.4s），证明合成素材本身可离线；③ 但**不设 `HYPERFRAMES_BROWSER_PATH` 时默认路径会先联网下载浏览器**，外层沙箱下还需关闭 Chrome 自身沙箱（正式环境不应如此）；④ 仅 `deny network*` 不允许 localhost 时报 `listen EPERM 127.0.0.1`（需本地监听） |
| 遥测/外部服务 | 首次运行提示遥测（伪匿名），已执行 `hyperframes telemetry disable`；未登录 HeyGen，未使用 cloud/lambda/cloudrun/share 等外部服务 |
| 本地渲染器对照 | `video-encoder.ts`（3137 B）用 `/usr/bin/sandbox-exec` `(deny default)` 启动 ffmpeg/ffprobe，只允许 process-exec 与系统只读目录，无任何 network 许可 → 天然离线；FFmpeg 为系统外置依赖，不随仓库打包。外层再套 sandbox-exec 复测因不支持嵌套 sandbox-exec 报 EPIPE，未计为通过证据 |

CLI 实际使用到的子命令：`doctor`、`lint --json`、`check --json`、`snapshot`、`render`（`--workers`、`--strict`、`--no-browser-gpu` 等）。完整探测数据见 `11-artifacts/11-probe.json`。

## 3. 渲染命令、耗时与峰值资源

| 指标 | 方案 A 本地渲染器 | 方案 B HyperFrames（主） | 方案 B 离线复测 |
| --- | --- | --- | --- |
| 命令 | `node /tmp/md-b01-work/render-a.mjs` → 直接 import 并调用 `encodeVideo(pages, 3.75, audio)` | `HYPERFRAMES_BROWSER_PATH=... node .../hyperframes.mjs render -o .../scheme-b/out.mp4`（auto workers=4） | 同上 + `PRODUCER`/sandbox 断网 + `--workers 1`，使用本地 GSAP 工程副本 |
| 退出码 | 0 | 0（首次默认路径为 1，浏览器下载失败） | 0 |
| 渲染内部耗时 | 1067 ms（`encodeVideo`） | 10.8 s（compile 0.2s/capture 7.3s/encode 1.1s/audio 1.3s/setup 1.7s） | 7.4 s（compile 0.2s/capture 6.1s/audio 1.0s/setup 0.6s） |
| 端到端墙钟（采样） | 1.151 s | 11.756 s（首次 18.01 s） | 8.4 s |
| 进程树峰值 RSS | 492.8 MB（2 进程：node+ffmpeg/ffprobe 峰值） | **2910.7 MB（31 进程，4 个 Chrome worker 及子进程）** | 1488.1 MB（10 进程，1 worker） |
| 根进程峰值 RSS | 72.1 MB（`/usr/bin/time -l` max RSS 421.2 MB，含子进程口径） | 195.6 MB（`/usr/bin/time -l` 309.0 MB） | 290.3 MB |
| 输出体积 | 265,539 B | 556,632 B | 551,484 B |
| 输出形态 | H.264/AAC(44.1k mono) MP4 + 独立 SRT | H.264/AAC(48k stereo) MP4，字幕烧录 | 同主输出（不同采集路径，逐帧差异极小） |
| 字幕处理 | SRT sidecar，不烧录 | HTML 叠加烧录 | 同主输出 |

说明：方案 B 默认 auto workers 在 8 核机器上取 4，每个 worker 启动独立 Chrome 进程（CLI 自述约 256 MB/个）；峰值按 ps 每 50 ms 汇总进程树 RSS 得到。两次主输出（4 worker 在线 screenshot 路径 vs 1 worker 断网 drawelement 路径）内容一致：B 与 B_offline 非字幕区逐帧 MAE 平均 0.037、最大 0.06（0–255 标度）。

## 4. 独立解码验证（ffprobe + 逐帧/音轨/预览比对）

### 4.1 ffprobe 摘要

```json
// 方案 A (scheme-a/out.mp4)
{"format":{"duration":"15.080000","size":"265539","bit_rate":"140869"},
 "streams":[
  {"index":0,"codec_type":"video","codec_name":"h264","width":1080,"height":1440,"r_frame_rate":"25/1","avg_frame_rate":"25/1","start_time":"0.080000","duration":"15.000000","nb_read_frames":"375"},
  {"index":1,"codec_type":"audio","codec_name":"aac","sample_rate":"44100","channels":1,"start_time":"0.000000","duration":"15.080000","nb_read_frames":"647"}]}
// 方案 B (scheme-b/out.mp4)
{"format":{"duration":"15.000000","size":"556632","bit_rate":"296870"},
 "streams":[
  {"index":0,"codec_type":"video","codec_name":"h264","width":1080,"height":1440,"r_frame_rate":"25/1","avg_frame_rate":"25/1","start_time":"0.000000","duration":"15.000000","nb_read_frames":"375"},
  {"index":1,"codec_type":"audio","codec_name":"aac","sample_rate":"48000","channels":2,"start_time":"0.000000","duration":"15.000000","nb_read_frames":"704"}]}
```

### 4.2 画面与时间轴（ffmpeg 逐帧解码，`-fps_mode passthrough` 保持 375 帧；27×25 缩略签名与源图比对）

| 检查 | 方案 A | 方案 B | 方案 B 离线 |
| --- | --- | --- | --- |
| 帧数/帧率/尺寸 | 375 / 25fps / 1080×1440 | 375 / 25fps / 1080×1440 | 375 / 25fps / 1080×1440 |
| 视频流 `start_time` | **0.080 s**（缘于 B 帧/fragmented 输出，首帧 PTS 0.08） | 0.000 s | 0.000 s |
| 四镜切换帧（0 基） | 0 / 94 / 188 / **281**（第 3 镜 93 帧，第 4 镜提前 1 帧） | 0 / 94 / 188 / **282** | 0 / 94 / 188 / 282 |
| 四镜切换容器 PTS | 0.08 / 3.84 / 7.60 / **11.32 s** | 0.00 / 3.76 / 7.52 / **11.28 s** | 同 B |
| 画面与源 PNG 的非字幕区 MAE | 0.286（max 0.515） | 0.506（max 0.681） | 0.494（max 0.661） |
| 字幕边界帧（方案 B 检测） | 无烧录字幕；SRT 独立文件 | **精确匹配预期**：5–87、97–181、190–274、284–367 | 同 B |
| 字幕带 MAE 低/高分离 | 0.018–0.66（全程无字幕） | 无字幕 ≤0.824 / 有字幕 ≥7.446（阈值 4.135） | 0.184 / 9.893 |
| A vs B 非字幕区逐帧 MAE | — | 平均 0.696、最大 21.16（仅第 281 帧，因 A 提前切到第 4 镜）；剔除该帧后平均 0.641、最大 1.16 | B vs B_offline 平均 0.037、最大 0.06 |
| 音轨语音起点（10ms RMS，源 vs 输出） | 4 句 7 个能量段整体 **+0.03 s**（AAC 编码器 priming/解码延迟口径） | **0.000 s**（与源逐段一致） | — |
| 首尾帧 | 首帧=第 1 镜，末帧(374)=第 4 镜 | 同左 | 同左 |

关键观察：

1. **HyperFrames 的帧网格对齐**：25fps 下“开始时间在帧网格上的第一帧”出现——镜切换 3.76/7.52/11.28s（相对 3.75/7.5/11.25 最多 +40ms 的固有量化），字幕按 SRT 精确开/关（例如 cue1 应出现帧 5=0.20s、消失帧 88=3.52s，实测一致）。预览 `snapshot` 在 25 个帧网格时间点与成片对应帧逐帧比对：字幕有无与预期零偏差，108×144 缩略 MAE 平均 2.329、最大 2.993（编码/缩放差异）；非网格时间 3.85s、11.35s 的预览在精确时刻已显示新字幕，而 25fps 视频要到下一帧（3.88s/11.36s）才更新——属 40ms 帧量化，需在 UI 标注或走更高帧率。
2. **现有本地渲染器的时序偏差（仅记录，未修改产品代码）**：`encodeVideo(pages, 3.75, audio)` 产出 375 帧，但容器视频 `start_time=0.08s`，第 4 镜从索引 281 开始（容器 PTS 11.32s，目标 11.25s），且解码音频语音起点比源晚约 30ms。A 与 B 非字幕区仅在过渡帧 281 出现大差异。该偏差可能影响 B01“预览、导出帧和成片同一时刻对齐”，建议另开任务核查 x264 B 帧/`frag_keyframe+empty_moov` 与 AAC priming。
3. 方案 A 的 SRT 与画面未做烧录绑定（设计如此），因此“字幕边界帧”只能验证 SRT 文本与时间，不能验证画面内字幕；方案 B 把字幕烧录进画面后可逐帧验证。若产品最终让两方案并存，需明确统一的字幕承载方式（sidecar 或烧录）和 25fps 量化规则。

## 5. 失败对照（损坏素材 / 缺字体）

| 场景 | 方案 A（`encodeVideo` / 文件读取） | 方案 B HyperFrames（默认 / `--strict`） |
| --- | --- | --- |
| 损坏图片（slide-03 截为 64B，或非 PNG 字节） | `encodeVideo` 抛 `视频帧校验失败。`（约 0.62–0.65s），**不指名镜头/文件**；不返回输出；工程文件未被修改 | `lint` exit 0、`check` exit 0；render **exit 0（即使 `--strict`）**，产出 15s MP4（508,576 B），第 3 镜帧 188 起全黑（帧 200 平均 RGB 2,2,3），仅 stderr 内部 warning `drawElement blank-frame suspect … frame 188`。**未定位到具体镜头/文件，未阻断** |
| 缺失图片文件（删除 slide-03.png） | 读取阶段 `ENOENT` 指名缺失路径（由调用方读取文件时产生）；`encodeVideo` 自身不接收路径 | `lint` exit 1：`missing_local_asset`，指名 `assets/slide-03.png`（可由命名映射到第 3 镜，但不是镜头号字段）；默认 render exit 0 产出缺画面 MP4（507,507 B，warning `media_load_failed` 指名 source URL）；`--strict` exit 1、不写新输出 |
| 缺失字体（CSS 改 `"B01 No Such Font"`） | 不属于 `encodeVideo` 输入；页面栅格化阶段问题 | `lint`/`check`/render 全部 exit 1：`font_family_without_font_face`，定位到 `index.html:25:9` 与字体族名，拒绝渲染，不产生输出；可编辑工程保留 |
| 旧输出/旧预览 | `encodeVideo` 失败时无新缓冲写出（由调用方原子提交决定） | 预置旧 `stale-b.mp4` 后 strict 渲染失败：exit 1，旧文件哈希不变；必须由调用方依据退出码丢弃旧文件，不能以存在性判定成功 |

证据见 `11-artifacts/11-failures.json`。结论：目标要求（指出具体镜头、保留工程、不以旧预览冒充输出）目前**两边都没有完全达到**——A 的错误不指名镜头；B 缺字体/缺文件(strict) 可定位但仍是文件名/HTML 行而非镜头号，且损坏 PNG 在 strict 下仍静默产出黑屏 MP4，属于发布阻断级缺陷（需在接入前补预检层）。

## 6. 选用条件与淘汰理由

**建议（待独立验收确认）：本轮不把 HyperFrames 设为默认渲染路径；保留 MediaDesk 现有本地 `encodeVideo` 路径和“中立工程格式 + 可按项目切换”的方案。** HyperFrames 只作为需要 HTML 场景/富交互排版时的候选分支，并须满足下列前置条件。

保留现有路径的理由：

1. 现有路径离线天然成立、1.15s/0.49GB 峰值即可完成同素材 15s 渲染，输出 266KB；依赖仅是用户已有 FFmpeg。
2. HyperFrames 默认安装后**首次渲染需联网下载**固定版本 `chrome-headless-shell`（本机下载失败直接 exit 1）；不下载就得依赖系统 Chrome（2.19 GiB）加环境变量；离线断网复测还必须自托管 GSAP 并在外层沙箱时关闭 Chrome 沙箱。
3. 体积与运行成本高：`node_modules` 128.8 MiB + Chrome 2.19 GiB（或 headless-shell 下载）；依赖树含 LGPL-3.0-or-later 原生库（sharp/libvips）；4 worker 峰值约 2.9 GB RSS，渲染耗时约 10.8–18s（A 为 1.15s）。
4. 失败恢复不达标：损坏 PNG 在 `--strict` 下仍 exit 0 产出黑屏第 3 镜；缺文件默认也是 exit 0 best-effort，必须强制 `--strict` 且仍需外层预检才能做到“指出具体镜头、禁止冒充输出”。
5. 方案 B 的强项：HTML 场景便于可编辑预览与排版，烧录字幕边界在帧网格上精确，容器/音频零偏移，`snapshot` 预览与成片帧可对齐；`check` 能报缺失资源/字体。若产品下一步确认需要 HTML 场景编辑、动效或内联排版，可作为候选接入。

若将来接入 HyperFrames，应同时满足的条件：

- 锁定 `hyperframes@0.10.56`（Apache-2.0，注明来源/版本/替换条件），**随包或离线缓存**匹配的 Chrome/headless-shell，自托管 GSAP（包内 vendored 3.15.0），禁用遥测；评估 LGPL 原生依赖的合规或裁剪 sharp 可选链。
- 接入前置预检：逐镜解码 PNG/探测 WAV/检查字体，失败时输出镜头号与可恢复操作（补图/补字体后只重做受影响镜头），并默认使用 `--strict`、把退出码非 0 视为失败、禁止沿用旧文件。
- 默认限制 workers（如 1–2）并设置内存/时长上限；在 25fps 预览与成片间明确 40ms 量化说明或提升导出帧率。
- 修复/另案处理现有本地渲染器观测到的 `start_time=0.08s` 与音频 +30ms 偏差，保证切换方案不改变时间基准。
- 保留原渲染器与中立工程格式，允许按项目切换（B01 范围要求）。

## 7. 未测项与边界

- 未做独立验收：本报告是执行方自测与证据，需调度方指定独立验收方复测（含新留出样本）。
- 未测 `hyperframes preview` 交互式 Studio UI、`play`、`benchmark`、`transcribe`、`tts`、`capture`、`share`/`cloud`/`lambda`/`cloudrun`、`--docker` 模式。
- 未测真实安装包分发（electron-builder 打包 HyperFrames/Chrome 的体积、签名、首次联网下载策略）与 Windows/Linux。
- 未做字幕/画面内容正确性、审美、可读性评估；未测内容质量或平台交付（本任务不含平台上传/发布）。
- 未测其他分辨率/帧率/超过 15s 或更多镜头的长片；未测中文外字体与复杂动效/转场（本素材是硬切；A 的 `encodeVideo` 本身不支持转场）。
- 未在真正断网的 CLI 进程层面验证 HyperFrames 的全部遥测/更新检查行为（已 `telemetry disable`、`HYPERFRAMES_NO_UPDATE_CHECK=1`，并用页面网络限制与 full sandbox 验证页面/素材离线）。
