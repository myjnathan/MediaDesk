---
status: isolated-experiment
date: 2026-12-23
acceptance: not-product
---

# DSH Runtime 随包能力隔离实验

## 假设与边界

- 假设：固定官方 `@deepseek-ai/dsh@0.3.0-rc.4` 发行包能在不携带上游整个 monorepo、不读取现有 DSH 用户配置的独立目录安装，CLI 与 Web Host 可从该安装运行。
- 基线：MediaDesk 已确认固定源码提交 `9e7a095`，但仓库尚无可用随包官方运行时；旧自研 Harness 不计作该证据。
- 隔离：仅在 `/tmp/mediadesk-dsh-spike` 写入依赖与临时 profile；不修改正式 MediaDesk、不连接真实供应商、不接平台账号、不安装系统命令、不提交/推送。
- 停止条件：安装失败、包需要隐式全局安装/外部 DSH、权限或体积超出可分发边界、启动要求真实凭证或写既有用户 profile；出现任一情况只记录证据，不把实验当正式实现。

## 可观察判定

1. 能从官方 npm 固定版本安装并读回实际版本与许可。
2. 发行入口可仅靠该目录依赖运行并给出可使用的启动/配置入口。
3. 若进入启动实验，只绑定回环且使用独立 profile/数据目录，退出后子进程退出；无真实模型证据。

## 当前结果

- 已确认 npm 元数据：`0.3.0-rc.4`、MIT、`bin.dsh=lib/bin.js`；首次下载被用户消息中断，未形成运行证据。
- 2026-12-23 隔离重试：在 `/tmp/mediadesk-dsh-spike` 执行 `npm install @deepseek-ai/dsh@0.3.0-rc.4 --omit=optional --no-audit --no-fund`。npm 报告包要求 Node `^24.22.3 || >=26.13.1`，当前 `/usr/local/bin/node` 是 `v24.15.0`、npm `11.12.1`。安装停在 `node_modules/koffi` 的 `cnoke` 原生重建，arm64 链接出现未解析 Node/libuv 符号，退出 1；npm 未留下完整 `node_modules` 或可执行入口。未启动 Host、未写真实配置、未联网请求模型。
- 结论：假设“当前工具链可直接隔离安装”被证伪；触发工具链不满足的停止条件。需要合格 Node（或经证实的官方自包含发行物）后再实验；不以 `--ignore-scripts` 残缺安装、系统 DSL 或旧自研运行时冒充成功。尚未提升 `acceptance_level`，未修改正式产品代码。
- 随后隔离取得 npm 官方 Node `v24.22.3`（`npx --yes node@24.22.3`，不进系统 PATH）重试。第二次安装因该子环境漏掉已有的 `/opt/homebrew/bin` 而看不到 CMake，是测试环境配置问题；第三次包含 CMake 4.0.1/Ninja 后仍停在 `koffi/cnoke` 自己的 `koffi_unity.cpp` arm64 链接，出现未解析 `_napi_*`/`_uv_*` 符号（`koffi@3.5.1`），未形成正常脚本安装。
- **仅诊断性的残缺安装**：Node `v24.22.3` 下执行 `npm install @deepseek-ai/dsh@0.3.0-rc.4 --omit=optional --ignore-scripts --no-audit --no-fund`，退出 0，得到 656 个包、约 514 MB；`node .../@deepseek-ai/dsh/lib/bin.js --version` 与 `--help` 均退出 0，读回版本 `0.3.0-rc.4`、MIT、`bin.dsh=lib/bin.js`，帮助列出 `--profile`、`--patch`、`--dump-config`、`web`/`headless`/`tui`。安装脚本被跳过，原生绑定未构建，因此**不是可启动证据**，不得打进正式包或据此宣称 G2 完成。
- 下一实验：优先确认官方支持的 Node `26.13.1` 是否具备可加载的 koffi 发行物，或按官方说明只跳过无关桌面绑定；若 Host 核心启动需要完整原生依赖而合法发行物仍不可用，记录为真实环境阻塞，不把 CLI 帮助或 514 MB 残缺目录包装成随包 Runtime。
- **修正（同轮）**：前述正常安装失败是实验命令错误使用了 `--omit=optional`，排除了 `koffi@3.1.1` 的官方平台可选包 `@koromix/koffi-darwin-arm64@3.1.1`；不是已证实的上游缺陷。Node24.22.3 与 Node26.13.1 在缺省该绑定条件下的失败只说明不能裁剪该可选依赖。
- **正常安装成功**：使用隔离 Node **v24.22.3**（不在系统 PATH），不传 `--omit=optional`，执行 `npm install @deepseek-ai/dsh@0.3.0-rc.4 --no-audit --no-fund`，退出 0；737 个包，`node_modules` 约 749 MB；`npm ls koffi --all` 解析到 `koffi@3.1.1`，官方 CLI `--version` 输出 `0.3.0-rc.4`。无全局安装、无正式产品依赖变更。
- **真实隔离 Host 启动**：使用隔离 `HOME`、`DSH_HOME`、XDG 目录 `/tmp/mediadesk-dsh-home`、工作目录 `/tmp/mediadesk-dsh-work`，执行 `dsh --profile web --host 127.0.0.1 --port 0 --no-open`。`lsof` 证实仅 `127.0.0.1:<OS分配端口>` 监听、无通配地址。未授权 `GET /` 返回 401；用启动输出临时令牌经标准 Cookie 重定向，返回 HTTP 200、约 51 KB HTML、DOCTYPE 为真、标题 `DeepSeek Harness`。临时令牌未写入持久报告，结果文件已脱敏。
- **退出清理**：向该 Host PID 发 SIGTERM，退出码 0；随后 `lsof` 同端口无监听。启动不打开浏览器或正式 MediaDesk。此次只证明官方运行时安装、认证服务与正常退出；没有模型配置/请求，没有确定性对话回复、业务工具、插件安装、真实 Electron 或打包验收。
- **A1 隔离模型夹具（R14 / Goal Round12）**：在 `/tmp/mediadesk-dsh-work` 启动官方 `dsh --profile headless --patch <隔离覆盖> --permission-mode read-only`。覆盖仅把自定义 `fixture-local` 路由指向 `http://127.0.0.1:<临时端口>/v1`（`openai-completions`、`fixture-chat`）、选择该默认模型并禁用隔离 profile 的 OTel 与会话标题 LLM；子环境剥除真实供应商变量、HOME/DSH_HOME/XDG 指向临时目录，占位凭据仅 `FIXTURE_API_KEY=local-fixture-not-a-secret`。这是工程夹具，不是供应商/产品质量。
- **单轮**：真实官方内核向回环桩发送 `POST /v1/chat/completions`、Bearer 存在、模型 `fixture-chat`、`stream:true`；请求携带官方 23 个工具声明与含标记 `ALPHA-R14` 的用户文本。桩仅流式返回固定文本，无工具调用；官方进程 stdout 为 `FIXTURE-ECHO:ALPHA-R14`、退出 0。随后两轮脚本固定返回 `CONTEXT-SEEN:ALPHA-R14` 仅用于验证所收上下文。
- **两轮恢复**：第一轮官方 `--json` 事件为 session/status/text/final，退出 0、`final.reason.kind=completed`；第二轮以首轮 `session-…` 调用 `--session-id`，退出 0、同一 Session、终态 completed。首轮模型请求 `roles=[system,user,user]`、`assistant_history_count=0`；第二轮实际为 `roles=[system,user,user,assistant,user]`、`assistant_history_count=1`、`message_count=5`。两轮事件均没有 `tool_call`/`tool_result`，所以这是 A1 的官方 headless 确定性模型切面，未调用任何 MediaDesk 工具。
- **未验边界**：官方 headless 不是 MediaDesk 左栏/Electron；未验证 UI 流、真实供应商质量、官方 Cordis 业务插件、宿主授权/暂停取消/打包。临时会话、凭据和回环脚本不进入产品，不据此提升 `acceptance_level`。
