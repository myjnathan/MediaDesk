# M44 · 专业软件接管与续剪

基于 M42/M43 已核验的本地原片、字幕、音轨与授权票据，M44 在活动制作台新增「专业续剪」模式，打通本机专业软件只读探测、开源生态许可登记、非破坏工作副本续剪（含手改差异与冲突双候选保留）、本机 **Blender 5.3.1**（`CYCLES` `METAL` GPU / `BLENDER_EEVEE`）单帧静图验收门禁与 **三层夹心代码剪辑**（预检 + FFmpeg `chromakey`/`despill` + CJK `drawtext`）。所有处理仅在本机完成，不强绑定付费云端、不自动安装商业软件、不覆盖 `/Applications/Alca.app`、不外发发布。

## 用户旅程

```mermaid
flowchart LR
  A[只读探测本机软件/CLI与开源许可] --> B[从选段创建非破坏工作副本]
  B --> C[作者手改时长/字幕或导入外部已改副本]
  C --> D[AI 续剪比对差异]
  D --> E{同字段与手改冲突?}
  E -->|是| F[保留双候选由作者选保留/采纳/撤销]
  E -->|否| G[应用非冲突改动并导出 16:9/9:16 MP4]
  F --> G
  G --> H[Blender 5.3.1 METAL 渲染单帧定妆 RGBA + 视锥校验]
  H --> I[人工通过单帧定妆门禁 -> 渲染短序列]
  I --> J[三层夹心代码剪辑预检 + 绿幕去色溢合成草稿 MP4]
```

## 行为规格与硬性不变量

1. **只读探测与诚实阻塞标注**：
   - 只读探测 macOS 签名应用（`剪映专业版`、`CapCut`、`Adobe Photoshop`、`Final Cut Pro`、`DaVinci Resolve`、`Adobe Premiere Pro`、`预览`、`QuickTime Player`、`Blender`）及 CLI 工具（`ffmpeg`、`ffprobe`、`whisperkit-cli`、`hyperframes`、`reelcue`）。
   - 未安装剪映或 Photoshop 时，如实标记未安装，并明确展示 M35.1 `T042` 实机摄影链路仍处于阻塞状态；禁止伪造连接成功。
   - 实时探测本机 Blender 版本、`CYCLES` `METAL` GPU 设备与 `BLENDER_EEVEE` 引擎标识（优先 `/Applications/Blender.app/Contents/MacOS/Blender`，回退 `/opt/homebrew/bin/blender`）。
2. **开源生态许可审计登记**：
   - 内置并展示五项外部参考生态许可状态：`heygen-com/hyperframes`（`Apache-2.0`，`allowed_adapter`）、`ahujasid/mcp-for-blender`（`MIT`，`allowed_adapter`）、`cinema-skill` / `cinematic-skills`（`MIT`，`allowed_adapter`，引入前核对具体 commit）、`bmz404/ReelCue` 核心（`MIT`，`allowed_adapter`，样本与商业伴侣工具另算）、`feitangyuan/onetake`（`Cash-OneTake`，`PolyForm-Noncommercial-1.0.0`，**`blocked_commercial`，严禁拷贝或并入商业 Alca 代码，仅作流程概念参考**），以及可选云端数字人（如 `Muse Video 2.0`）仅限用户自有凭据且默认未配置。
3. **非破坏工作副本、差异回读与冲突保留**：
   - 从活动制作台选段创建独立 `.alca-edit.json` 工作副本，同时生成配套 `.srt` 与 `.fcpxml` 交换文本，严禁修改原件。
   - 支持界面手改或重新导入外部已修改的 `.alca-edit.json` 副本，计算逐段差异（`start`、`end`、`subtitle`、`order`、`removed`）。
   - AI 续剪时，非冲突改动正常合入（如追加新片段 C）；凡与作者手改同段同字段冲突（如缩短 A 时长或修改 B 字幕），**禁止静默覆盖手改**，必须同时保留 `authorValue` 与 `aiValue` 供作者选择「保留手改」「采纳 AI」或撤销。
   - 另提供图片续修纯状态机 `reconcilePhotoHandoff`，保护作者手改图不被 AI 候选静默覆盖。
   - 渲染续剪 MP4（`16:9` `1280x720` 或 `9:16` `720x1280`）沿用 M42 `-ss <start> -i` + `atrim=duration=<len>,asetpts=PTS-STARTPTS` 音频完整性约束，杜绝长视频音轨丢失。
4. **Blender 5.3.1 真 3D 单帧定妆门禁**：
   - 仅使用受 Zod 严格校验参数驱动的固定安全 Python 模板，禁止执行渲染端传入的任意 Python 代码。
   - `cycles_metal` 模式显式锁定 `CYCLES` + `GPU` + `METAL`（若本机无 `METAL` 设备则明确报错退出，**禁止静默退回 CPU**）；`eevee` 模式使用 Blender 5.x 标识符 `BLENDER_EEVEE`。
   - 每次单帧渲染保存 `.blend` 检查点并计算 8 顶点包围盒视锥投影（`world_to_camera_view`），超出安全框 `[0.04, 0.96]` 时如实标记 `clipped: true`。
   - 序列渲染必须要求 `heroApproved: true`；未通过单帧定妆前拒绝启动序列渲染。
5. **三层夹心代码剪辑与预检**：
   - 渲染前强制执行确定性预检：拒绝重复 `<video>`/层 ID、拒绝 `top`/`left`/`width`/`height` 等布局属性动画（仅允许 `transform`/`opacity`）、拒绝超过 6 层、拒绝未预渲动态全屏模糊。
   - 使用 FFmpeg 真实合成三层 MP4（`16:9` 或 `9:16`）：底板视频层 + 居中/底部动态中文大字（`drawtext` `textfile=` + macOS CJK 字体）与可选透明 Blender 3D RGBA 静图叠加 + 可选本地绿幕前景（`chromakey` + `despill` 去色溢，原声零偏移）。
6. **隔离、取消与项目边界**：
   - 所有文件输入经 `selected()` / `openGrant()` 校验，临时文件统一落入 `eventTempRoot()`（`ALCA_EVENT_TMPDIR`），支持 `requestId` + `active()` 取消并 `SIGKILL` 清理子进程（含 Blender 与 FFmpeg）与临时目录；切换项目不抢焦点；状态按 `scope` 持久化至 `localStorage`（仅存参数与元数据，不存大视频/PNG）。
