# M45 · 一份事实，多平台独立交付独立验收记录

- 被测实现提交：`61b14866bb`（`feat(multi): implement M45 master fact graph, parameterized variants and multi-platform isolated delivery`）
- 基线：`d1e889f8747bead6510ed2432e05e0b472b7bfb8`
- 实现者：`claude-code-m45`（Claude Code 单工位写入与自测）
- 独立只读验收方：`antigravity-m45-verifier`（未修改 `apps/` 或 `packages/`）
- 验收等级：`local_artifact`（`product` 为 `NOT_VERIFIED`）
- 隔离候选包：`/Volumes/Lenovo PS10/Alca-Work/builds/m45-61b14866bb/Alca.app`
  - `Contents/Resources/app.asar` SHA-256：`d32912652300973a95858a5f8f6f345dbcd2451195dbae70bdb7b0b5989f4b04`
  - `codesign --verify --deep --strict`：`CODESIGN_OK`
  - `/Applications/Alca.app` 未覆盖；`~/Library/Application Support/Alca` 未读写；默认止于发布前，无真实平台登录、上传或发布

## 工程验证（独立复跑，全部退出码 0）

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node --test apps/desktop/tests/event-*.test.mjs apps/desktop/tests/radio-engine.test.mjs apps/desktop/tests/studio-editor.test.mjs apps/desktop/tests/pro-handoff-engine.test.mjs apps/desktop/tests/multi-platform-engine.test.mjs` | 0 | 57/57 passed (`30.96s`) |
| `node_modules/.bin/tsc -p apps/desktop/tsconfig.host.json --noEmit` | 0 | host typecheck clean |
| `node_modules/.bin/tsrs -p tsconfig.client.json` | 0 | client aggregate typecheck clean |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 1) | 0 | 73/73 files, 806/806 tests (`17.83s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=4` (Run 2) | 0 | 73/73 files, 806/806 tests (`18.04s`) |
| `node_modules/.bin/vitest run packages/client/ui-layout/tests --maxWorkers=1` | 0 | 73/73 files, 806/806 tests (`51.69s`) |
| `MEDIADESK_LOCAL=1 corepack pnpm run package:desktop:mac:arm64:unsigned -- --dir` | 0 | `4m37s`, `CODESIGN_OK` |

## 独立后端实测（`verify-m45-backend.mjs`）

- 事实母版与七端支持层级矩阵：7 端 `platformReceived` 均为 `false`，诚实标注未验证缺口。
- 跨账号与跨平台隔离：
  - `prepareLocalEdition` 账号不匹配（`acc-b` 验证 `acc-a` 稿）必拒。
  - 过期 `抖音 acc-b` 仅暂停抖音；`小红书 acc-a` 保持 `prepared_local`，`X 英文 acc-c` 保持 `draft`。
  - 改写 `小红书 acc-a` 正文仅使其变为 `stale`（`edition_modified`）；`哔哩哔哩 acc-d` 内容与准备零变化。
  - `retryAffectedEditions` 仅更新 `小红书 acc-a`，不触碰 `哔哩哔哩 acc-d` 与暂停中的 `抖音 acc-b`。
  - `X 英文` 超过 280 Unicode 码点必拒。
- 参数化批量变体渲染（真实 M42 `mcdc-ama-mandarin-20m.webm`）：
  - `multi-variant-16x9.mp4`（`1280×720`、视频 `4.96s` / 音频 `5.00s`，SHA-256 `eb6feb1d485c2959d2e7c9f16e4514f290b46460de43a48c435cc3f9d37030a6`）
  - `multi-variant-9x16.mp4`（`720×1280`、视频 `4.96s` / 音频 `5.00s`，SHA-256 `d5b2ffb042e469fe262fdb7d090dc0f4aa3a6c20a57d032b18a233dea97c35ac`）
  - 重复 `rowId` 与 X 超 280 码点批量输入均被拒绝。
  - 主动取消批量渲染：`314ms` 终止 `ffmpeg`，零残留进程与临时目录。
- M42 原始 CC BY-SA 4.0 素材 SHA-256 核对未变。

## 独立隔离客户端实测（`verify-m45-client.cjs`）

隔离 `--user-data-dir=/Volumes/AlcaFieldQA/m45-verify`，两轮会话 `INDEP_M45_CLIENT_PASS`（`11s`）：
- 冻结母版并编辑作者观点更新至 `母版 v2`；七端支持矩阵诚实显示 `否（默认）`。
- 新增 `抖音 studio-b`，派生 `小红书 default 9:16`、`抖音 studio-b 9:16` 与 `X 英文 default 16:9` 三份独立稿件。
- 核对账号并本地准备后，过期 `抖音 studio-b` 仅暂停抖音；恢复并手改小红书后，仅小红书变为 `stale` 而抖音标题与正文原封不动；「仅重试受影响项」仅恢复小红书；X 超 280 码点提示拒绝。
- 真实渲染 `client-variant-16x9.mp4`（`4.0s`，SHA-256 `8781a802c3b1f4d8816727264e9a5b3f6950dd250156471852b247d6eb8303f7`）与 `client-variant-9x16.mp4`（`4.0s`，SHA-256 `8bd9c549f18f9287babb42a78c6278421ee5d92c7bb8fb73a6f5dac4a9a766d9`），`ffprobe` 校验分辨率与音轨正常。
- `overflow360=false`；重启后 `母版 v2`、作者观点与小红书手改正文完整保留。
- 说明：首次客户端脚本在 `母版 v2` 定位器处命中严格模式（同时匹配母版标识与 `data-composition-variables` 预览）；限定到 `事实母版` 区域后复跑全过（仅改仓库外脚本，未改产品代码）。

## 目视截图复核与已知观察（非阻断）

- `multi-variant-16x9-frame.png` / `multi-variant-9x16-frame.png`：`badge`、`title`、`hook`、`cta` 四要素清晰、无重叠、`16:9`/`9:16` 构图正确（`borderw=2` 较 M44 清爽；`Hiragino Sans GB.ttc` 默认字重仍偏细，后续可评估 `STHeiti Medium.ttc`）。
- `m45-multi-top-920.png`、`m45-multi-editions-920.png`、`m45-multi-360.png`：单层 sticky 顶栏在 360px 下显著简洁，表格与表单无横向溢出，隔离状态清晰。

## 局限与未验项

- 所有平台均止于本地生成与本地准备（`platformReceived: false`），未做真实登录、上传、平台回执或发布验证。
- 本回执仅构成 `local_artifact` 本地产物验收，不代表产品级通过。
