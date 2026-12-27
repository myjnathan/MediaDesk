# M1 基线验证记录（2026-12-25）

> 范围：MediaDesk on DSH Desktop 的 M1 / W1 / H1，仅验证固定上游源码可在本机构建为真实 Electron 应用并启动。**不是 MediaDesk 品牌、插件、UI 或产品验收。**

## 1. 基线与分支

| 项目 | 值 |
|---|---|
| 开发仓库 | `~/Documents/Codemylife/mediadesk-dsh-desktop` |
| 上游 | `https://github.com/deepseek-ai/deepseek-harness.git`（MIT） |
| 固定基线 | `e018ed8b99eca2bef24d5299146e4e9ab002c4`，tag `dsh-v0.4.0-alpha.1`，仓库版本 `0.4.0-alpha.1` |
| 开发分支 | `mediadesk/desktop-client`（自基线创建；未推送、未向官方 upstream 写） |
| 分支首个提交 | `8fb09ffa` docs: adopt MediaDesk on DSH Desktop development plan |
| 产品源码改动 | 无；应用显示构建标签 `0.4.0-alpha.1-8fb09ff`。变更仅本分支的规划、状态与本节证据文件。 |

## 2. 本机工具链与环境处置

| 项 | 结果 |
|---|---|
| 系统 Node | `/usr/local/bin/node` 24.15.0，低于仓库 `^24.22.3 || >=26.13.1`，未用于最终构建 |
| 构建 Node | 官方独立发布 `node-v24.22.3-darwin-arm64`，官网包 SHA-256 `1d64136c8a43d648d1b3bad10797a4c995b1ca032d2bde8799de43b37f058fe5`；放在临时目录 `/tmp/dsh-m1-node-download/node-v24.22.3-darwin-arm64` |
| pnpm | Corepack 缓存固定 `pnpm@11.28.5`，用 Node 24.22.3 运行；`--frozen-lockfile` 安装成功 |
| 首次构建失败与修正 | 最初借用已安装 Electron 的 RunAsNode 作为 Node，被 `native/system` 正确拒绝：其发行包目录缺少 `include/node` 开发头；换为官方独立 Node 24.22.3（含头文件）后通过。未改上游源码或安装包绕过检查 |
| 依赖 | `pnpm install --frozen-lockfile` 完成，476 workspace projects / 1515 packages；koffi/lefthook/subprocess-local 安装脚本完成，exit 0 |
| 磁盘 | 清理旧仓库/失败副本/旧临时验收产物后约 8 GiB 可用；完成安装、运行时与 .app 后约 3–4 GiB 可用。构建仅写被忽略的 `node_modules`、构建库 `apps/desktop/.desktop-build` 等生成物 |

## 3. 构建命令与下载边界

最终成功构建为未修改上游的本地无签名目录构建：

```sh
PATH="/tmp/dsh-m1-node-download/node-v24.22.3-darwin-arm64/bin:$PATH" \
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" \
ELECTRON_CUSTOM_DIR="{{ version }}" \
ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/" \
pnpm run package:desktop:mac:arm64:unsigned -- --dir
```

- 本机到 GitHub 直链不稳定/限速：原 Electron 下载曾停在约 2.4 MiB，`electron-builder` 的 icons toolset 曾 `ETIMEDOUT`。使用上游支持的镜像环境变量后，Electron 44.11.5 与 icons-bundle 均完整下载并由工具自身校验。
- 主运行时准备的首轮 `fetch failed`：由锁定的 Python 归档 GitHub 直链限速导致；改为用 curl 经可达镜像续传，仍以 `scripts/primary-runtime/lock.json` 中的 SHA-256 校验。最终缓存包括 Node、Python、全部 wheels、Electron 归档；下载缓存位于被忽略的 `apps/desktop/.desktop-build/downloads`。
- 这些镜像与临时工具链只用于本机构建环境，**未写入源码或发布配置**，不代表生产发布/更新通道。

## 4. 构建结果与实际产物

| 项 | 值 |
|---|---|
| 最终 packaging run | `apps/desktop/.desktop-build/packaging-runs/2026-12-25T06-31-51.394Z-I7s4Sg`；`result.json` `success: true`，exit 0，耗时约 322 s（含完整重建） |
| 构建门 | `build --profile local` 11/11 通过；Host/Client TypeScript、Host/Desktop/Client bundle、Web build、native addon、Computer Use animator 等 |
| 原生产物 | 主进程、Electron 44.11.5、Node 24.22.3、pnpm 11.28.5；koffi/sharp/html/pty/pnpm/grep/glob 运行能力检查通过 |
| 运行时 smoke | Electron RunAsNode 下 CLI 离线插件安装/移除通过；Office skills 列表/加载通过；DOCX/XLSX/PPTX→PDF、渲染、转换、重算通过；打包后 ASAR 验证与 Office smoke 再次通过 |
| 应用目录 | `apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/mac-arm64/DeepSeek Harness.app`，约 1.0 GiB，Mach-O 64-bit arm64 |
| Bundle 信息 | `CFBundleIdentifier=com.deepseek.harness`、`CFBundleShortVersionString=0.4.0-alpha.1`、`CFBundleExecutable=DeepSeek Harness` —— 仍是上游本地构建身份，**尚未改 MediaDesk 品牌** |
| 签名 | ad-hoc（identity `-`），`codesign --verify --deep --strict --verbose=2` 通过；未使用 Apple Developer ID/公证，不具正式分发资格 |
| 哈希 | 主可执行文件 SHA-256 `8cfd0b13a58284985777f370c91eafdf79b754a211934ae5dba4b09ba6429a00`；`Contents/Resources/app.asar` SHA-256 `6bc890be0ee5ceaf97a936ae37b15fb89a1bf54a92befe621f98840e65942b78` |

## 5. 真实桌面启动/关闭/重开

- 启动使用隔离 `DSH_HOME=/tmp/mediadesk-m1-home` 和 Chromium `--user-data-dir=/tmp/mediadesk-m1-userdata`；官方正在运行的 `/Applications/DeepSeek Harness.app` 及其 profile 未被修改或覆盖。打包版通过命令行 `--user-data-dir` 隔离，而非仅依赖开发模式的 `DSH_DESKTOP_USER_DATA_DIR`。
- 首次成功启动为独立进程，出现真实打包窗口；DSH Host 由该应用内的 Electron RunAsNode 子进程启动，渲染器连接应用内 `dsh-app://app/`，未打开用户浏览器。
- 隔离运行创建了 `/tmp/mediadesk-m1-home/{profiles/desktop,storages/...,.credentials.yaml,...}` 与 `/tmp/mediadesk-m1-userdata/{desktop/settings.json,Preferences,Cache,...}`；未写正式 `~/.dsh`。
- 通过应用本地渲染器调试端点只读检查（临时、仅回环）：
  - 欢迎窗口：600×700，`visibility=visible`，`readyState=complete`，文本“欢迎使用 DeepSeek Harness / 登录 / 添加 API Key”；截图 `docs/plans/evidence/m1-upstream-welcome.png`。
  - 主工作区：1280×820，`visibility=visible`，`readyState=complete`，URL `dsh-app://app/`，标题“DSH 本地构建”，显示版本 `0.4.0-alpha.1-8fb09ff`，左侧“新会话/插件/自动化任务/工作区”，中央“探索未至之境”输入区；截图 `docs/plans/evidence/m1-upstream-workspace.png`。
- 主 UI 显示的是 **上游官方 DSH 本地构建界面**，正证明 M1 基线可用，也再次说明尚未做 MediaDesk M2 品牌/布局改造。
- 首次验证后向该自建测试实例主进程发 SIGTERM，应用/子 Helper/Host 全部退出且无残留；使用同一隔离目录再次启动成功，欢迎与主工作区重新加载。随后正常结束测试实例。
- 因 CUA 获取该新应用需用户授权而超时，没有绕过权限控制去操作用户应用；使用隔离启动、进程/数据目录检查与应用自身回环渲染器调试只读取证完成 H1。未验证真实模型调用、登录、业务交互或产品级体验。

## 6. H1 结论与未完成项

- **H1 通过（仅上游基线）**：固定 `e018ed8` 的未修改 DSH Desktop 已在本机成功安装依赖、完整构建未签名 `.app`、真实启动、隔离持久化、关闭并重开。M1 目标完成。
- **H2 未开始**：尚无 MediaDesk 品牌、图标、恢复/更新标识、专属 userData/appId、包名或安装器改造；无四导航/三栏工作区插件尖刺。
- **H3+ 未开始**：无领域 Host 插件、结构化成稿、资料库、作品版本或真实交付。
- 当前 `.app` 是本地调试产物（ad-hoc、未公证、上游官方外观/名称），不得作为正式 MediaDesk 安装包交付；M2 需单独批准与验收。
