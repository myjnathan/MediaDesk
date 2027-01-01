# M44 技术与执行计划

基线 `main` = `8c4237ac244e4f68f3d9b43321caffcf7b6c0fb7`。Claude Code 单工位写入与自测，Antigravity 只读审查与独立验收（严禁代改产品代码）。每切片最多两轮返修；若 Blender 5.3.1 `METAL` 实测崩溃或回归无法两轮修复则暂停重评。回退至 `8c4237ac24` 无持久化迁移。

## 模块与接口边界

1. **`apps/desktop/src/studio-editor.ts`（最小改动）**：
   - 在 `known` 映射新增 `['Blender', ['/Applications/Blender.app']]`（保留既有全部应用校验与 `studio-editor.test.mjs` 行为不变）。
2. **`apps/desktop/src/pro-handoff-engine.ts`（新模块，复用 `event-engine.ts` 导出的 `runProcess`、`eventTempRoot`、`tempDir`、`tool`、`probe`、`allowed`、`ffmpeg`）**：
   - `PRO_LICENSE_REGISTRY`：只读导出已核验的开源许可与策略数组（`hyperframes` `Apache-2.0`、`mcp-for-blender` `MIT`、`cinema-skill` `MIT`、`ReelCue` `MIT`、`Cash-OneTake/onetake` `PolyForm-Noncommercial-1.0.0` `blocked_commercial`、`Muse Video 2.0` `opt_in_user_credentials_only`）。
   - `probeProEnvironment(control?)`：探测签名应用、CLI 工具、Blender 二进制（优先 `/Applications/Blender.app/Contents/MacOS/Blender`，其次 `/opt/homebrew/bin/blender`）、版本与 `CYCLES` `METAL` 设备 / `BLENDER_EEVEE` 可用性、许可清单以及 M35.1 `T042` 阻塞状态（`blocked: !jianyingInstalled || !photoshopInstalled`）。
   - `renderProTimeline(spec, control?)`：Zod 校验 `clips[]`（路径/start/end/subtitle）、`aspect`（`16:9` `1280x720` | `9:16` `720x1280`）、`burnSubtitles`；用输入 `-ss <start> -i` + `atrim=duration=<len>,asetpts=PTS-STARTPTS` 逐段重编码并拼接（保证双轨时长差 `<= 0.1s`），字幕通过 `tempDir` 内 `textfile=` + `/System/Library/Fonts/Hiragino Sans GB.ttc`（回退 `/System/Library/Fonts/STHeiti Medium.ttc`）绘制；同步返回 `srt`、`fcpxml`、`probe` 与 `video: Uint8Array`。
   - `renderBlenderHero(spec, control?)`：固定安全 Python 模板渲染带可选透明背景的主体 3D 场景与铭牌/标题方块（避免 Blender 内置文本在 `.ttc` 字体下崩溃；使用几何底座/发光强调条/文字牌面 + 若加载 `.ttf`/安全字体失败则退回干净几何铭牌并记录 `textMode`）。显式设置 `CYCLES` `GPU` + `METAL`（若 `metal` 设备为空直接报错，不退 CPU）或 `BLENDER_EEVEE`；保存 `.blend` 并返回 `blendBytes`、`heroPng`、`blenderVersion`、`renderDevice`、`frustum`（8 顶点包围盒投影 `world_to_camera_view`，安全边界 `[0.04, 0.96]`）、`elapsedMs`。
   - `renderBlenderSequence(spec, control?)`：强制校验 `heroApproved === true`（否则抛出明确错误）；按 `4–24` 帧、`12` fps 渲染旋转/推镜序列 PNG 并由 FFmpeg 编码 MP4 返回 `{ video, frames, fps, renderDevice, blenderVersion, elapsedMs }`。
   - `renderCodeVideo(spec, control?)`：运行服务端共享的确定性预检（唯一 ID、仅 `transform`/`opacity`、`<= 6` 层、静态背景预渲）；FFmpeg 合成 3 层（底板视频 + 顶部/底部 `drawtext` CJK 大字与可选 `heroPng` RGBA 透明叠层 + 可选本地绿幕前景 `chromakey`+`despill` 保持原声零偏移）→ `{ video, lint, probe }`。
3. **IPC 与桥接**（最小改动 `event-service.ts`、`event-access.ts`、`preload-app.ts`）：
   - 沿用 `DESKTOP_IPC.eventProduction` / `eventProductionCancel`（同一 `owner + project` 隔离与 `requestId` 取消），新增操作：`pro-probe`、`pro-render-edit`、`pro-blender-hero`、`pro-blender-seq`、`pro-codevideo`。所有输入文件均经 `selected()` / `openGrant()` 校验，禁止渲染端传任意输出路径。
4. **`packages/client/ui-layout/src/client/pro-handoff.ts`（纯函数，无 DOM）**：
   - 时间线版本化创建 `createProTimeline`、`.alca-edit.json` 序列化与严格解析 `serializeProCopy` / `parseProCopy`、`buildFcpxml`、`buildSrt`、逐段差异 `diffProTimeline`、非破坏冲突保留合并 `reconcileProContinueEdit`、`resolveProConflict`、`reconcilePhotoHandoff`、`lintCodeVideoSpec`（与后端预检规则严格一致）。
5. **`packages/client/ui-layout/src/client/ProHandoffDesk.tsx` + `ProHandoffDesk.module.css` + `event-bridge.ts` + `EventDesk.tsx`**：
   - `EventDesk` 顶栏模式切换新增第三项 `专业续剪`（默认仍为 `粗剪与三端`），不改动 Studio 主右侧卡。
   - 四个清晰区块：环境探测/T042 阻塞/开源许可审计、非破坏副本续剪与冲突保留（含 `.alca-edit.json` 导出与外部改稿重导、导出 MP4 与转入抖音草稿）、Blender 5.3.1 真 3D 单帧定妆门禁、三层夹心代码剪辑预检与草稿渲染。状态按 `scope` 存入 `localStorage`（`alca.pro.1.<scope>`）。

## 风险与验证分层
- 后端集成：`apps/desktop/tests/pro-handoff-engine.test.mjs`（含真实 `probeProEnvironment`、Blender 5.3.1 `METAL` 与 `BLENDER_EEVEE` 单帧 RGBA、视锥出框反例、`heroApproved: false` 拒绝、代码剪辑预检拒绝、绿幕去色溢 `chromakey`/`despill` 合成、取消杀进程与 `ALCA_EVENT_TMPDIR` 清理）+ 既有 `studio-editor.test.mjs`、`event-*.test.mjs`、`radio-engine.test.mjs`。
- L1 纯函数：`packages/client/ui-layout/tests/pro-handoff.client.spec.ts`（副本序列化/解析、手改差异、非冲突合入、同字段冲突双候选保留与解决、图片续修状态机、代码剪辑预检反例）。
- L2 组件与回归：`packages/client/ui-layout/tests/pro-handoff-desk.client.spec.tsx` + 全量 `ui-layout/tests`（2× `--maxWorkers=4` 与 `--maxWorkers=1`）。
- L3 独立实机验收：真实 M42 CC 素材 + 真实 Blender 5.3.1 `METAL` + 隔离打包 `Alca.app` 全流程、独立 `ffprobe` 与目视核验 PNG/帧截图。
- 风险：`drawtext` 字体路径在无 `.ttc` 环境可能报错，先探测 `Hiragino Sans GB.ttc` 再回退 `STHeiti Medium.ttc`；Blender 5.x 无头 `CYCLES` 需显式刷新 `prefs.get_devices()` 并断言 `d.type == 'METAL'`。
