---
created: 2026-12-21
updated: 2026-12-21
---

# P6 · 调研索引

2026-12-21 · [架构决定](README.md) · [执行讨论稿](harness.md)。用于定位实现依据，链接随上游更新。实际引入前固定版本、复核维护状态、依赖树、许可证和样本，本文不批准复制源码。

| 编号与入口 | 借鉴点 | MediaDesk 的取舍 |
|---|---|---|
| A01 [Electron 进程](https://www.electronjs.org/docs/latest/tutorial/process-model) · [安全](https://www.electronjs.org/docs/latest/tutorial/security) · [维护表](https://releases.electronjs.org/schedule) | 工作进程与隔离边界 | 现有 35 系列已过维护期。升级验证 IPC、网页隔离和打包 |
| A02 [Codex App Server](https://developers.openai.com/codex/app-server/) · [源码说明](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) | 会话、轮次、执行事件、插话与中断 | 学交互协议，作品和交付状态由本机保管 |
| A03 [AI SDK 循环控制](https://ai-sdk.dev/docs/agents/loop-control) · [ToolLoopAgent](https://github.com/vercel/ai/blob/main/packages/ai/src/agent/tool-loop-agent.ts) | 按步选择工具、模型与停止条件 | 候选模型适配器。SDK 停止不代表交付完成 |
| A04 [LangGraph 持久化](https://docs.langchain.com/oss/javascript/langgraph/persistence) · [中断](https://docs.langchain.com/oss/javascript/langgraph/interrupts) · [SQLite 实现](https://github.com/langchain-ai/langgraphjs/blob/main/libs/checkpoint-sqlite/src/index.ts) | 步骤重入与持久检查点 | 同题对照。外部动作须单独防重 |
| A05 [SQLite 事务](https://www.sqlite.org/transactional.html) · [FTS5](https://www.sqlite.org/fts5.html) · [Graphiti](https://github.com/getzep/graphiti/blob/main/graphiti_core/edges.py) | 事务、检索、事实有效期 | 先测中文检索、纠错与遗忘，暂不要求图数据库 |
| A06 [Ghost](https://docs.ghost.org/admin-api/posts/updating-a-post) · [ProseMirror](https://github.com/ProseMirror/prosemirror-state/blob/master/src/transaction.ts) | 写入冲突、选区与局部事务 | 手改保护延伸至媒体和平台修订 |
| A07 [MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk) · [Playwright](https://github.com/microsoft/playwright/blob/main/docs/src/browser-contexts.md) · [UI-TARS](https://github.com/bytedance/UI-TARS-desktop) | 工具接入、浏览上下文、桌面操作 | 能力声明与用户授权分开，账号和任务隔离 |
| A08 [HyperFrames](https://github.com/heygen-com/hyperframes) · [FFmpeg](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md) | HTML 场景与媒体编码 | 复核具体构建，保留统一工程与可替换渲染器 |
| A09 [Cherry Studio](https://github.com/CherryHQ/cherry-studio) · [许可证](https://github.com/CherryHQ/cherry-studio/blob/main/LICENSE) | 桌面多模型与工具配置 | 参考交互与模块组织，代码复用单独评估 |
| A10 [Zotero 附件](https://www.zotero.org/support/attaching_files) · [源码](https://github.com/zotero/zotero/blob/main/chrome/content/zotero/xpcom/attachments.js) | 区分外部链接和内部副本 | 资料库默认原地引用，保存副本需在授权内 |
| A11 [Kdenlive 工程归档](https://docs.kdenlive.org/en/project_and_asset_management/file_management/archiving.html) · [源码](https://github.com/KDE/kdenlive/blob/master/src/project/dialogs/archivewidget.cpp) | 收集工程依赖、更新引用路径 | 归档前列出缺失项与空间开销，低清预览不能代替原片 |
| A12 [SQLite 在线备份](https://www.sqlite.org/backup.html) | 创建一致的数据库副本 | 另按快照清单保护和验证媒体，数据库副本不包含外部目录 |
| A13 [Hermes Agent](https://github.com/NousResearch/hermes-agent/blob/main/tools/memory_tool.py) | 用户档案与 Agent 工作笔记分开 | 按作者、来源、工作方法限定写入用途 |
| A14 memU 62b8d2a · [输入分类](https://github.com/NevaMind-AI/memU/blob/62b8d2aa2f5cc113d883ce9c10268a8cbeecf173/src/memu/app/memorize/input.py) · [文件变化](https://github.com/NevaMind-AI/memU/blob/62b8d2aa2f5cc113d883ce9c10268a8cbeecf173/src/memu/app/memorize/lifecycle.py) | 工具记录与对话区分，处理期间比对文件状态 | 后台学习提交前再核对源版本和权限 |
| A15 [SQLite FTS5 trigram](https://www.sqlite.org/fts5.html#the_trigram_tokenizer) · [仓库检索样本](../discovery/library-research/retrieval.md) | 三字符切分的全文匹配有短词限制 | 短词及专名另测，分开衡量词法、同义与跨语召回 |
| A16 [Codex 沙箱与审批](https://developers.openai.com/codex/agent-approvals-security/) · [sandbox-runtime](https://github.com/anthropics/sandbox-runtime) | 授权决策与操作系统强制隔离分开 | 按系统验证文件、进程和网络边界，隔离不足时禁用对应执行路径 |
| A17 [MCP Registry](https://modelcontextprotocol.io/registry/about) · [工具规范](https://modelcontextprotocol.io/specification/latest/server/tools) | 发现元数据、工具描述和实际调用 | 目录收录不表示可信，工具自述不产生权限 |
| A18 [Agent Skills](https://agentskills.io/specification) | 分层加载说明、脚本和资源 | 读取方法不附带执行脚本或访问数据的许可 |
| A19 [npm ci](https://docs.npmjs.com/cli/v11/commands/npm-ci/) · [签名核验](https://docs.npmjs.com/cli/v11/commands/npm-audit/) | 锁定依赖、限制安装脚本、核验来源 | 限定可信构建路径，验证完整性后仍需隔离试调 |
| A20 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security) · [Computer Use](https://developers.openai.com/api/docs/guides/tools-computer-use/) · [UI-TARS](https://github.com/bytedance/UI-TARS-desktop) | 网页隔离与界面执行 | 区分阅读、浏览器操作和桌面控制，最后一步重验目标 |
| A21 [Tiptap Editor 源码](https://github.com/ueberdosis/tiptap/blob/main/packages/core/src/Editor.ts) · [ProseMirror 事务](https://github.com/ProseMirror/prosemirror-state/blob/master/src/transaction.ts) | 结构化文档、选区与变更 | 试用核心编辑器。稳定段落 ID、证据与锁定归 MediaDesk |
| A22 [Sharp](https://github.com/lovell/sharp) · [合成](https://sharp.pixelplumbing.com/api-composite/) · [ECharts 源码](https://github.com/apache/echarts/blob/master/src/core/echarts.ts) | 图片变换、分层合成、SVG 图表 | 测原生依赖打包、字体及图例映射。原数据与导出图分开保存 |
| A23 [Satori](https://github.com/vercel/satori) · [Playwright 截图](https://playwright.dev/docs/screenshots) | Satori 自有排版实现与浏览器可有差异 | 首选同一 Chromium 预览与导出，Satori 用固定模板同题对照 |
| A24 [Diffusers](https://github.com/huggingface/diffusers) · [ComfyUI 工作流示例](https://github.com/Comfy-Org/ComfyUI/blob/master/script_examples/websockets_api_example.py) | 生成与局部修补、队列和结果查询 | 作为可选独立服务。工作流、节点、模型权重和素材分别审核 |
| A25 [HyperFrames](https://github.com/heygen-com/hyperframes) · [Remotion 许可](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md) · [本地对照](../factory/runs/11-comparison.md) | HTML 场景和 React 视频方案 | 先与内置基线比较成片、依赖与失败表现，复用前核对当期商业条款 |
| A26 [Seedance 创建任务](https://docs.volcengine.com/docs/ark/create-video-generation-task-api?lang=zh) · [ComfyUI](https://github.com/Comfy-Org/ComfyUI) | 云端异步生成与自管图像、视频工作流 | 按具体模型、账户与任务类型探测可用输入，单镜头接回时间轴 |
| A27 [FFmpeg 滤镜](https://ffmpeg.org/ffmpeg-filters.html) · [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | 编码、响度、黑帧和静音提示、语音转写与时间定位 | 对照实听与解码检测；转写不能单独证明口播正确 |
| A28 [OpenTimelineIO](https://github.com/AcademySoftwareFoundation/OpenTimelineIO) · [Clip 源码](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/main/src/opentimelineio/clip.h) | 剪辑顺序、源区间和外部素材引用 | 交换候选，按目标软件验证轨道、效果与字幕损失。另见 A11 |
| A29 [pyJianYingDraft](https://github.com/GuanYixuan/pyJianYingDraft) · [现有交接](../../apps/desktop/src/main/jianying.ts) | 第三方草稿工具明确区分操作系统和功能范围 | macOS 不能据此承诺自动导出；草稿生成、打开、可编辑和成片回收分别取证 |
| A30 [Postiz 排期活动](https://github.com/gitroomhq/postiz-app/blob/3ef501655284ba5a8289f8c7cf2c8289fff19850/apps/orchestrator/src/activities/post.activity.ts#L67-L94) | 过期的重复计划可能被重新唤醒，区分初次排队与后续周期 | 每次计划有独立编号，过期先判断时效。桌面端先复用本地任务记录 |
| A31 [Mixpost 批次](https://github.com/inovector/mixpost/blob/41f3dcc4b7d6a2141db7b1112efde33d2d19df2f/src/Actions/PublishPost.php#L18-L37) | 按账号派发独立作业 | 聚合时保留逐端证据，重试不清空历史，不以作业结束推断公开 |
| A32 [Wechatsync 微信适配](https://github.com/wechatsync/Wechatsync/blob/f6ff0b05675a532f5e9b6dbb24d29cb6d7d19e3b/packages/core/src/adapters/platforms/weixin.ts#L145-L192) | 正文图、代码块和封面分开转换 | 借鉴转换顺序，单独验证授权路径与平台回读，不沿用登录态写入假设 |
| A33 [Mastodon 发帖服务](https://github.com/mastodon/mastodon/blob/404178eb7d9a31ea55464c1811dff2eb26fcafe5/app/services/post_status_service.rb#L47-L76) | 服务端按请求标识防重 | 先查各端是否支持及有效期。本地去重无法排除远端已受理 |
| A34 [既有小红书交接](../../apps/desktop/src/main/xhs-draft.ts#L49-L68) · [恢复分支](../../apps/desktop/src/main/xhs-draft.ts#L101-L121) | 本地先记意图，但恢复时同名可进入 verified | P04/P05 加同名旧版与图片错序反例。平台许可另查 [CQ67–80](../discovery/content-quality.md#delivery) |
| A35 [Spec Kit 任务模板](https://github.com/github/spec-kit/blob/ef49c03881f773da55019f50bc41156a6334ec43/templates/tasks-template.md#L75-L99) | 按用户故事组织独立测试与检查点 | 把入口、结果和失败样本放入现有 Issue，复用 P5 编号，不另建一套规格 |
| A36 [Symphony 调度规范](https://github.com/openai/symphony/blob/be10a1b79df723d6d7612b5651c8522704dafb2e/SPEC.md) | 领取、工作区、并发、重试和状态对账 | 借鉴机制，保留 GitHub 任务源和可替换执行者。规范不能证明本项目已能无人值守 |
| A37 [VS Code 桌面冒烟](https://github.com/microsoft/vscode/blob/7c72ad73f2ddda8ff3036e6e7ec7d6e1e5e7295e/test/smoke/README.md#L12-L22) | 指定实际构建路径运行 | 区分开发包、候选安装包与安装位置，分别留证 |
| A38 [Playwright 截图比较源码](https://github.com/microsoft/playwright/blob/ba4fc3602541909f603dd18c3eef8d82c4935b81/packages/playwright/src/matchers/toMatchSnapshot.ts) · [环境差异](https://playwright.dev/docs/test-snapshots) | 截图基线、差异和更新策略 | 固定环境比较布局，独立复核基线变化。不能据像素相似判定内容优秀 |
| A39 [Promptfoo 断言](https://github.com/promptfoo/promptfoo/blob/974ae7774a2c245226003a6322ba4eef5cb2bd73/src/assertions/index.ts) · [模型评审](https://www.promptfoo.dev/docs/configuration/expected-outputs/model-graded/) | 区分确定性检查和模型评分 | 对风格、复述和完整度定位疑点，按真实采用校准，模型无放行权 |
| A40 [本仓库 CI](../../.github/workflows/ci.yml) · [验证脚本](../../scripts/verify.sh#L62-L94) · [冒烟入口](../../scripts/smoke-e2e.sh) | 系统间覆盖差异，本机缺依赖可能跳项 | 报告实际执行项、平台和构建。另见 [GitHub 并发控制](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)，只取消可安全重跑的旧检查 |
| A41 [构建入口](../../electron.vite.config.ts) · [打包规则](../../electron-builder.yml) · [发布依赖](../../.github/workflows/release.yml#L42-L59) | 桌面构建与旧配套归档目标不一致 | 先在干净检出验证产物清单，保留独立检查，移除过期归档及下游引用 |
| A42 [Electron 维护表](https://releases.electronjs.org/schedule) · [本地锁文件](../../package-lock.json) | 35 系列已于 2025-09-02 结束维护 | 保留桌面架构，在受支持版本核实内置 Node、SQLite、会话、打包和升级 |
| A43 [Knip](https://github.com/webpro-nl/knip) · [现有配置](../../knip.json) | 区分入口、依赖和未引用导出 | 补核构建时注入、测试、动态资源和外部入口，报告不能直接驱动批量删除 |
| A44 [MCP 官方 SDK](https://github.com/modelcontextprotocol/typescript-sdk) · [本地传输](../../packages/core/src/mcp-client/transports.ts) | 以官方客户端对照现有自管协议代码 | 对齐稳定版本、连接兼容、取消与迁移，保留本地授权、隔离和凭据边界 |
| A45 [Readability](https://github.com/mozilla/readability) · [正文入口](../../apps/desktop/src/main/article.ts) · [Ajv](https://github.com/ajv-validator/ajv) | 复用正文提取，按需验证结构化输入 | 提取结果仍是不可信资料。只有多处重复校验且收益可证时引入结构校验依赖 |
