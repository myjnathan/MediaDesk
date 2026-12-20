# B04 配音 · 返修交接（#14 rework）

- 日期：2026-12-20
- 分支：`codex/l0-14-voice`，返修起点：`40d6eab`
- 实现提交：`7cb3d5d`（`Fix B04 voice timing, library controls and error passthrough (#14)`）
- 本文件为文档提交，不改动实现提交。
- 范围：只处理 `../card-14-rework.md` 的 4 项；未 push、未合并、未关闭 Issue、未改 `.ai/**`、`docs/prd/**` 或 `scripts/verify.sh`。

## 修复摘要

1. **字幕、画面切点按逐段音频实长**
   - `apps/desktop/src/main/narration.ts`：`narrate` 改用逐段时长构建音轨（`buildNarrationTimeline`），每段帧数为 `ceil((clipSamples + 0.06s 尾部留白) / 882)`，按 25fps 量化（40ms），实际尾部留白 0.06–0.10s；`startSec/endSec/durationSec` 为逐段实际值，总长仅随变化段增减。保留原有 `buildNarrationTrack` 供既有均匀槽位单测不变。
   - `apps/desktop/src/main/story-delivery.ts`：`prepare("voice")` 写入/校验逐段 `segments`、`totalSeconds`，按段检查 16s 上限；SRT 直接使用逐段起止；复用旧交付时校验段清单与音轨时长一致。
   - `apps/desktop/src/main/video-encoder.ts`：`encodeVideo(pages, seconds | number[], audio?)` 支持逐页时长；`setpts` 按帧边界重排 + `fps=25` 复制帧，仍使用 `sandbox-exec` + `pipe` 白名单与独立 `ffprobe` 帧数校验。无音频普通图文/无声视频仍以固定 `seconds=3` 调用，行为不变。
   - `apps/desktop/src/renderer-react/story/StoryDesk.tsx`、`art.ts`：播放定位使用返回的逐页 `pageDurations`，不再用统一槽位。
2. **作品库重开显示配音控件**
   - `apps/desktop/src/renderer-react/components/WorkShelf.tsx`：作品库读取 `正文.md`（现有 `read` `part:"copy"`），经 `voice-lines.ts` 转成行传给 `Delivery`。
   - `apps/desktop/src/renderer-react/story/Delivery.tsx`：`voice-state` 返回前不渲染 `.md-voice` 且禁用交付按钮，拿到已保存语速后再显示语速下拉、试听、重合成；避免重开后点“生成配音”时用默认语速覆盖已保存档位。
3. **错误原因安全透传**
   - `apps/desktop/src/main/works.ts`：`prepare`/`save-xhs`/`voice-segment` 共用 `deliveryFailure`，白名单覆盖“文案不完整”“配音时长无效”“交接文件已变更”“第 N 段…”等具体原因；拒绝含路径分隔符/疑似密钥的错误文本；目录权限等 `EACCES/EPERM/EROFS/ENOSPC` 归为不含绝对路径的本机写入失败提示。
   - `apps/desktop/src/main/narration.ts`：缓存读取/写入失败转为 `NarrationError`（含段号与“缓存不可用/缓存写入失败”），不泄露临时/缓存绝对路径。
4. **三段稿 / 三段旁白**
   - `story-delivery.ts` 的 `snapshot(..., voice=true)` 与 `scriptLines` 允许 **1–4 段非空行**；`prepare("voice")` 支持 3 段稿（4 页图文与 `video`/`images` 仍严格要求 4 行，4 页图文主链路不变）。
   - `normal StoryDesk` 编辑器仍按 4 页配文生成 4 段旁白（4 页契约未改）；**3 段稿可通过保存 `正文.md` 为 3 行的作品、从作品库打开或在 IPC/模块入口 `prepare("voice")` 执行**。
   - 3 段旁白配 4 页图时，视频总帧数与旁白总时长一致，4 页按总帧数均分（4 段对 4 页时严格逐段切点）；此映射限制在此明示。

## 新增/调整回归测试

- `tests/voice-rework.test.ts`（新增 6 项）：
  - 逐段实长字幕/音轨对齐、留白 0.05–0.15s、剪点 25fps；改第 2 段不拉长第 1/3/4 段。
  - `prepare("voice")` 视频帧数 = 逐段总时长×25；改第 2 段后仅重合成该段，未改段时长/摘要不变。
  - 3 段稿 + 4 页 `prepare("voice")` 成功，SRT 3 条，视频总帧数匹配。
  - 作品库行回传/控件源码接线 + `copy`/`voice-state` IPC 数据路径。
  - `works.ts` 透传“文案不完整”与缓存错误且不含路径/不泛化为“未通过交付检查”。
  - 缓存写入失败点名第 1 段且不泄露路径（非 root POSIX）。
- `tests/narration-voice.test.ts`：既有 B04 断言随逐段实长更新（原均匀槽位断言已被返修要求替代）；其余未改。
- `scripts/smoke-voice.mjs`：新增逐段留白范围、未改段时长不变断言。

## 命令与结果

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npm run lint` | 0 | 199 TS + 1 studio + 55 renderer 检查通过 |
| `npm run lint:dead` | 0 | knip 无未用导出 |
| `npm run typecheck` | 0 | tsc 通过 |
| `npm test` | 0 | 310 tests / 310 pass / 0 fail（原 304 + 新增 6） |
| `node scripts/smoke-voice.mjs /tmp/rework-smoke-final2` | 0 | 真实 `say` 三段稿、两档语速、逐段逐段实长核定通过 |
| `./scripts/verify.sh` | 0 | 8/8 门禁；310 tests；Electron 构建与三段 Playwright E2E 全通过；`ALL VERIFY CHECKS PASSED.` |

## 实测证据（macOS 真实 `/usr/bin/say` + 独立 `afinfo`/`ffprobe`）

`node scripts/smoke-voice.mjs /tmp/rework-smoke-final2`（旧 `docs/factory/runs/14-artifacts` 未覆盖）：

| 运行 | 段 | 起点–终点 | 片段实长 | 留白 | 摘要 |
| --- | --- | --- | --- | --- | --- |
| standard | 1 | 0.00–2.96s | 2.887s | 0.073s | `a87cebfdec62` |
| standard | 2 | 2.96–6.48s | 3.422s | 0.098s | `6957e24273e8` |
| standard | 3 | 6.48–9.00s | 2.444s | 0.076s | `1b8f4187a78a` |
| 改第2段慢速 | 1 | 0.00–2.96s | 2.887s | 0.073s | `a87cebfdec62`（复用，段长不变） |
| 改第2段慢速 | 2 | 2.96–7.80s | 4.754s | 0.086s | `fff25f9edccd`（仅此段重合成） |
| 改第2段慢速 | 3 | 7.80–10.32s | 2.444s | 0.076s | `1b8f4187a78a`（复用，段长不变） |

- 总长：标准 9.00s（原 12s），改第 2 段慢速 10.32s（原 18s）；时长增量仅等于第 2 段增量 1.32s。
- 标准 `字幕.srt`：`00:00:00,000 --> 00:00:02,960` / `00:00:02,960 --> 00:00:06,480` / `00:00:06,480 --> 00:00:09,000`。
- 改第 2 段 `字幕.srt`：`00:00:00,000 --> 00:00:02,960` / `00:00:02,960 --> 00:00:07,800` / `00:00:07,800 --> 00:00:10,320`。
- `report.json` sha256 `e515c81e8334992cb039730ab5d28efdafaa1c3fb661bb3e1f72f168667bc1fa`；
  `standard/旁白.wav` `8ab548a30421ae64a10199c468040b0ed716e589f2bd9b9b8908d2fcf2afe022`；
  `standard/字幕.srt` `941da5983144e16ca444256181217e0f4f4f473608cc439a86cf9ae2bff13f11`；
  `edited-second-slow/旁白.wav` `69355e672b7e647804b0389de90b7d89bbbc8072a1e5b9fae4c65f2e0ac94bf0`；
  `edited-second-slow/字幕.srt` `bde776b692e0c4bf109a52e9ea166e876ec4a9c5d29cbf89e040954608085db0`。

### 隔离 Electron UI 走查（临时脚本，未入库；隔离 HOME/profile/data）

- 真实 UI 保存四页作品后生成配音并设第 2 段慢速：4 段时长 `[4.00, 4.56, 3.96, 3.96]s`（含片段 3.905/4.463/3.894/3.897s），总长 16.48s，视频 412 帧 = 16.48×25；SRT 3 边界一致。
- 从作品库重开：`.work-shelf .md-voice` = 1，4 行；语速恢复 `[standard, slow, standard, standard]`；4 个“试听”与 4 个“重合成”；直接点“生成配音”返回已核对，交付目录哈希完全不变。
- 3 段稿 + 4 页经真实 IPC `story-save`→`prepare("voice")`：成功，3 条 SRT，总长 6.24s，视频 156 帧 = 6.24×25。
- 5 行稿 `prepare("voice")`：返回 `EDIT_FAILED`，`message: "文案不完整"`，不含数据目录绝对路径，未泛化为“未通过交付检查”。

## 未测项与限制

- 未执行独立验收/产品走查；本交接不声称独立验收通过。
- 真实 UI 的“3 段稿”入口仍受四页配文编辑器约束；3 段旁白经库中 3 行 `正文.md` 或 IPC 路径生效。
- 未做非 macOS 实机 `say`；确定性测试与平台守卫保持原有策略。
- 未做真实小红书上传/剪映/公开发布（不在本项范围）。
- 旧 `docs/factory/runs/14-artifacts` 为返修前证据，保持原样。

## 回退

- 回退实现提交 `7cb3d5d` 即可恢复返修前行为（旧交付目录的旧 `旁白.json` 仍可被新校验读取，但回退后按旧逻辑处理）。
