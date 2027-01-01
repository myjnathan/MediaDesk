# M43 · 广播节目制作独立验收记录

- 被测实现提交：`ee34bc1cf1`（`feat(radio): implement M43 multi-track radio program mix, blind style previews and audio QC`）
- 基线：`0920906abe1f272bca090574cbe8ea02363a33c6`
- 实现者：`claude-code-m43`（Claude Code 单工位写入与自测）
- 独立只读验收方：`antigravity-m43-verifier`（未修改 `apps/` 或 `packages/`）
- 验收等级：`local_artifact`（`product` 为 `NOT_VERIFIED`）
- 隔离候选包：`/Volumes/Lenovo PS10/Alca-Work/builds/m43-ee34bc1cf1/Alca.app`
  - `Contents/Resources/app.asar` SHA-256：`75bfc6f9b237043b603217b0e5383c13a9c911e255d74d7ba123b5003602a68d`
  - `codesign --verify --deep --strict`：`CODESIGN_OK`
  - `/Applications/Alca.app` 未覆盖；`~/Library/Application Support/Alca` 未读写；无真实平台上传或发布

> 仅对应参考指标（`-14 LUFS ± 1.0 LU`、`<= -1.0 dBTP`、`48 kHz 24-bit WAV pcm_s24le` / `48 kHz 192 kbps MP3`），不声称达到任何广播电台播出认证；机器质检不替代人工耳机试听。

## 工程验证（独立复跑，全部退出码 0）

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node --test apps/desktop/tests/event-*.test.mjs apps/desktop/tests/radio-engine.test.mjs` | 0 | 45/45 passed (`11.83s`) |
| `node_modules/.bin/tsc -p apps/desktop/tsconfig.host.json --noEmit` | 0 | host typecheck clean |
| `node_modules/.bin/tsrs -p tsconfig.client.json` | 0 | client aggregate typecheck clean |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 1) | 0 | 69/69 files, 764/764 tests (`15.67s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 2) | 0 | 69/69 files, 764/764 tests (`16.27s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=1` | 0 | 69/69 files, 764/764 tests (`49.95s`) |
| `MEDIADESK_LOCAL=1 corepack pnpm run package:desktop:mac:arm64:unsigned -- --dir`（首次因 npm 瞬断失败，重试通过） | 0 | 12/12 build gates passed, strict codesign OK |

## 独立后端实测（`verify-m43-backend.mjs`）

- 真实 M42 中文 CC BY-SA 4.0 素材（`mcdc-ama-mandarin-20m.webm`、`eduwiki-ai-chinese-106m.webm`）及独立偏移音轨（`standalone-audio-offset.wav`），原件 SHA-256 核对未变：
  - `eduwiki-ai-chinese-106m.webm`：`f8fe097808955c5704cb8d2c3bf8b913a114c8201f51f52f21244eecc7b7b022`
  - `mcdc-ama-mandarin-20m.webm`：`d8f1444722fa6fd175bd6bf095bfdab8f71a130949c2632c5e10bbf0718f5888`
- **无主持录音 24-bit WAV**（`radio-master-24bit.wav`，SHA-256 `74aa5cb14cca43b1580fffc9c714a9b34eeb81192f52d8ab65f962ba00de6337`）：
  - `hostStatus: missing_host_recording`
  - 独立 `ffprobe`：`pcm_s24le` / `48000 Hz` / `24-bit` / `2 ch` / `2304 kbps` / `16.000s`
  - 引擎 QC 与独立 `ebur128` 实测完全一致：**`-14.3 LUFS / -1.5 dBTP`**，`lra: 5.3`，`vocalClarityDb: -8.6 dB`
  - 频谱图 `radio-master-spectrum.png`（280,442 B，有效 PNG，SHA-256 `ac96a1784e3f248f15acba681ea66197d938cc53148819287a1ba78a65437947`）
- **含主持录音 192k MP3**（`radio-with-host-192k.mp3`，SHA-256 `6e0e9742d1c00dcfa0d2115afb53af18476c5466375625e9e127749539832f46`）：
  - `hostStatus: present`
  - 独立 `ffprobe`：`mp3` / `48000 Hz` / `192 kbps` / `16.032s`
  - 引擎 QC 与独立 `ebur128` 实测完全一致：**`-14.7 LUFS / -1.8 dBTP`**，`lra: 7.9`，`vocalClarityDb: -8.1 dB`
- **负向反例必拒**：
  - 削波音频（`-9.1 LUFS`）：`passed: false`
  - 错误采样率音频（`22050 Hz` / `-35.7 LUFS`）：`passed: false`
- **参考风格提取**（`mcdc-20m`）：`low 12% / mid 86.6% / high 1.4%`，`silence 37.0%`，`LRA 9.1`，`suggestedLabel: "清晰播讲"`，未存储原波形。
- **三套盲听预览 A/B/C（含人声叠加）**：SHA-256 互异（`39e571f8...`、`614f0790...`、`5cfe6882...`）。
- **主动取消与清理**：取消在 `529ms` 内终止 `ffmpeg`，无残留进程与 `alca-*` 临时目录。

## 独立隔离客户端实测（`verify-m43-client.cjs`）

隔离 `--user-data-dir=/Volumes/AlcaFieldQA/m43-verify`，`ALCA_EVENT_TMPDIR=/Volumes/Lenovo PS10/Alca-Work/tmp`。两轮会话 `INDEP_M43_CLIENT_PASS`：
- 缺主持横幅精确可见：`主持录音缺失 · 仅交付采访分件与串词`
- 跳过含「更正」「不是」的第二句时，风险审计准确提示上下文风险
- 轨锁保护：采访轨设 `2.5 dB` 并锁定后执行「自动平衡（保留锁定轨）」，增益保持 `2.5` 不变
- 盲听方案 A 试听、切换 B 广播参考处理、导出 `client-radio-24bit.wav`（`pcm_s24le` / `48000 Hz` / `24-bit` / `12.000s` / **`-14.0 LUFS` / `-1.5 dBTP`**，SHA-256 `382f4badc08ecb8450980d52ea15e592bdc37e00713459b51d30a4e12b0f1585`）与 `client-radio-192k.mp3`（`mp3` / `48000 Hz` / `192 kbps` / `12.024s`，SHA-256 `ab2b7d19bcbe2c9d99cb0caeeb75bc06e5b936dca3a6cbb29176d97eb0210797`）
- 360px 视口无横向溢出（`overflow360=false`）
- Session 2 退出重启恢复：导语文本、`采访 增益 = 2.5`、`采访 锁定 = true` 完整保留
- 清理核对：无残留 `ffmpeg` / `whisperkit` / `Alca.app` 进程，无残留 `alca-*` 临时目录
- 说明：首次客户端脚本运行在截图定位器处命中 Playwright strict-mode（`仅对应参考指标` 匹配 3 处）；改用 `getByLabel('实测质检')` 后整组复跑全过（仅修改仓库外测试脚本，未改产品代码）。

## 目视截图复核与已知观察（非阻断）

- `m43-radiodesk-top-920.png`（SHA-256 `fd3e88d9b7e50be4acacb3e5a931631753980ae8d23d69afcf31604c4638d605`）：顶栏双模式切换清晰，左侧小雀未增密，缺主持横幅、导语/串词/结束语与播出顺序可读。
- `m43-radiodesk-qc-920.png`（SHA-256 `60be24ba2cf802cdfdee917a498d0e923f769d2b0c68fd04904c3592c9ff7704`）：实测质检指标、告警与频谱 PNG 清晰可读（实测 `-14.2 LUFS / -1.8 dBTP`）。
- `m43-radiodesk-360.png`（SHA-256 `17d50e080b589a4583b3c56a1d44139a7d697cfa7ead34709da9fe25ab888ea7`）：窄栏换行规整，无横向溢出。
- **已知启发式限制**：抽吸检测（窗口 RMS 突降方差）在自然普通话停顿处会触发提示（后端 `7 / 9` 处、客户端 `7` 处），当前仅作为人工耳机复核提示，不代替主观听感。
- **收尾 Computer Use 交互验收观察项（MINOR）**：质检头部出现 `mp3 · mp3` 重复标签；免责声明在质检卡片内与卡片底部各出现一次；播出顺序时间按钮占满整行略高；以上纳入 M42–M46 全部完成后的专项交互走查统一评估。

## 局限与未验项

- 无广播电台播出认证、无真人耳机主观盲评、无多轮真实主持人录音联调、未接真实平台账号或发布。
- 本回执仅构成 `local_artifact` 本地产物验收，不代表产品级通过。
