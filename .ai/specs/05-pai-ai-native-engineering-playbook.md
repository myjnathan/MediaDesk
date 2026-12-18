# MediaDesk PAI 软件开发方法论与 P0→P1→P2 演进规范

> 沉淀自 Nathan PAI 体系（`LOCAL-AI-DEV-WORKFLOW.md`、`ai-native-engineering.md`、`playbooks.md`）与 MediaDesk 实操审计结论。本文档是后续所有架构规划、Claude Code 编码执行与阶段验收的唯一工程准绳。

---

## 1. PAI 工程方法论核心原则

1. **真实人类视角优先（Human-Emulated Reality Check）**
   - 单元测试全绿 ≠ 用户体验达标。每个阶段必须以真实创作者视角跑通「冷启动 → 配置模型 → 提问/改稿 → 存草稿 → 排期」完整闭环，并实际查看 Electron 运行截图，严禁只凭代码脑补效果。
2. **先立黄金评测集，再改 Harness（Eval-Driven Prompt & Harness Engineering）**
   - 调优 AI 输出绝不靠拍脑袋改几句系统提示词。必须用**真实模型（DeepSeek API）**跑 Golden Eval 场景，量化检验：结论先行（无废话）、Markdown 结构完整（标题/列表/表格/代码块）、`<think>` 零泄漏、工具与 `mediadesk_cli` 正确调用、中文主理人表达密度。
3. **垂直切片与阶段强门禁（Vertical Slices + Hard Gates）**
   - 每个阶段（P0 / P1 / P2）独立成可交付切片：规划 → Claude Code 实现 → 8 道硬门禁 `./scripts/verify.sh` → 真实 DeepSeek API 联调与 Golden Eval → 人类视角 Playwright 截图目视验收 → 干净提交并推送 `origin/main`。
4. **结构化 CLI + 统一 Harness（CLI-First Automation）**
   - 软件全部核心能力必须先 CLI 化（`mediadesk <domain> <action> --json`），再暴露为内置 Harness 的 `mediadesk_cli` 工具，彻底消除「UI 能做但 AI 不能调」的割裂。
   - **Draft-First & Pull-Only 铁律不可动摇**：任何 CLI 或 AI 工具永远禁止公开发布，仅允许本地草稿编辑、本地排期/配置修改与人工确认推送草稿箱。
5. **Craft Floor 工程底线**
   - 源文件 `<= 400` LOC、测试文件 `<= 500` LOC；
   - 渲染层零原始 hex/rgb/hsl 色值（只消费 `design-tokens.css` 变量）、零 JSX `style={{}}`、零嵌套玻璃卡片；
   - `oxlint --deny-warnings` 0 告警、`knip` 0 死导出、`tsc --noEmit` 0 错误、Gate 8 严禁任何密钥进入 git 追踪文件（真实测试 Key 仅存于被 `.gitignore` 忽略的 `.env.local` 与本地加密 Vault）。

---

## 2. 阶段演进路线图与验收标准（DoD）

### Phase P0 — 立刻止血（体验与主链路统一）
**目标**：解决实操中最劝退的 5 个硬伤，并合入已完成的 CLI 化 / DeepSeek 输出清洗 / macOS 拖拽浮窗基础。

1. **统一对话主链路**：
   - 无论当前在哪个 Tab、是否选中草稿，左侧对话栏默认统一走 Pi Agent Harness（共享流式输出、Markdown 排版、`<think>` 折叠、`STYLE.md` 注入、`mediadesk_cli` 自动化、审阅 Diff 提议）。
   - 保持现有 E2E 合约兼容：当用户在工坊选中草稿时，Harness 收到 `selectedDraftId` 上下文，优先用 `propose_draft_edit` 输出审阅 Diff（或支持 `studio:edit` 兼容路径不破坏既有测试，同时确保 `studio:edit` 输出也经过 `normalizeAssistantReply` 与 Markdown 渲染）。
2. **修复侧栏头部竖排折行**：
   - `.chat-header`、`h3`、toolbar 按钮强制 `white-space: nowrap; flex-shrink: 0`，次要操作精简为紧凑图标按钮并带 `title`/`aria-label`，确保 260px 窄栏与选中长标题草稿时零竖排断字。
3. **新消息阅读滚动体验修复**：
   - 当新助手消息到达时，平滑定位到该条助手气泡顶部（用户直接从第一行开始读，不再倒滚），仅在流式追加中且用户位于底部时温和跟随。
4. **宠物区一键折叠为极简状态条（36px）**：
   - 在宠物区右上或侧栏提供折叠/展开开关（持久化到 `layout-store.ts`），折叠后宠物区域变为精致 36px 玻璃胶囊（保留状态点 + 展开按钮），立即把左侧对话可视高度从 `~360px` 提升到 `540px+`。
5. **冷启动中文引导与临时提示自动淡出**：
   - 未配置 LLM API Key 时，聊天气泡显示清晰中文引导 + **「一键去配置 AI 模型」**操作按钮（点击直达 `accounts -> ai`），不再抛出裸英文 `LLM API key is not configured`；
   - 临时状态行（如 `会话已重置。`、`已保存。`）3 秒后自动淡出，不再永久占高度。

**P0 验收门禁**：
- `./scripts/verify.sh` 8/8 全绿；
- Playwright 截图确认：工坊选中长标题草稿时侧栏头部零竖排折行、宠物可一键折叠/展开、冷启动对话出现中文引导与直达按钮、表格与代码块清晰可读；
- 真实 DeepSeek API 导入并实测对话 + `mediadesk_cli` 调用成功；
- 提交并推送 `origin/main`。

---

### Phase P1 — AI 输出质量质变（DeepSeek Harness 深度工程化）
**目标**：让 Pi 助手从「能回复」进化到「像资深主理人一样一针见血、开箱即用」。

1. **零往返实时工作区快照注入（Zero-Roundtrip Context Grounding）**：
   - `handlers-agent.ts` 在每轮构造 System Prompt 时，自动注入精简实时工作区摘要（今日字数/目标、最近 5 篇草稿标题与 ID、最新 5 条灵感、未来 7 天排期、当前激活模型），省去首轮空转工具调用。
2. **结构化任务 Playbook（取代 4 字裸词快捷按钮）**：
   - 在 `packages/core/src/agent/playbooks.ts` 定义创作者高频任务模板（挑爆款选题、润色开头、提炼 5 个高点击标题、规划本周排期、全文文风与合规体检、优化写作风格）；
   - 左侧快捷胶囊点击后直接触发对应 Playbook 提示词（明确结构、表格列、评分维度与可执行 CLI 动作），前端展示简洁中文意图标签、后端发送高质量结构化指令。
3. **助手消息行内行动闭环**：
   - 助手回复中除「复制」「存为草稿」外，增加「记入灵感」一键按钮（调用 `ideas:create`），并在工坊选中草稿时支持「追加到当前草稿」。
4. **模型差异化解码预算**：
   - 在 `agent-bootstrap.ts` / `pi-agent-runtime.ts` 确保 `maxTokens >= 4096` 与合理温度透传，避免长文输出被半路截断。
5. **自动化 DeepSeek Golden Eval 评测脚本（`scripts/eval-deepseek-live.mjs`）**：
   - 覆盖 5 个核心创作者场景（选题表格对比、CLI 查状态与建灵感、草稿改写建议、排期规划、Draft-First 拒发布），用真实 DeepSeek API 跑分并输出结构化报告。

**P1 验收门禁**：
- `./scripts/verify.sh` 8/8 全绿；
- `node scripts/eval-deepseek-live.mjs` 使用本地 `.env.local` 中的真实 DeepSeek API 跑通全部 Golden Eval 场景，得分达到目标阈值（零 `<think>` 泄漏、零废话开场、100% 合法 Markdown、100% 正确 CLI 调用与 Draft-First 拦截）；
- 真实截图目视确认新 Playbook 输出质感；
- 提交并推送 `origin/main`。

---

### Phase P2 — 苹果 macOS 原生级打磨（宽画布、自动保存与 `⌘K` CLI 面板）
**目标**：达到 Apple macOS 原生创作软件（Today / Craft / Raycast）级别的顺滑度与信息秩序。

1. **工坊默认宽画布 + 防抖自动保存**：
   - 工坊无显式打开工具抽屉时默认收起右侧抽屉（或提供清晰默认态，保留 E2E 点击各抽屉图标即可展开），让主编辑器默认宽度达到 `760px+`；
   - 编辑标题或正文后 `700ms` 自动防抖保存，顶部草稿胶囊实时同步最新标题，无需反复手动点「保存」。
2. **全局 macOS Command Palette（`⌘K`）直连 MediaDesk CLI**：
   - 按 `⌘K`（及标题栏搜索按钮）唤出磨砂玻璃命令面板：支持快速跳转页面/打开草稿、一键执行常用动作，也支持直接输入 `mediadesk ...` 或 CLI 子命令并实时查看结构化结果（通过安全 IPC 通道或内置分发器执行，严格遵守 Draft-First）。
3. **界面去噪与去术语**：
   - 替换 `配置 Monid Key` 等底层供应商术语为创作者友好文案（`配置热榜采集源`）；
   - 今日页空状态提供清晰的一步直达主行动按钮；
   - 工坊右抽屉将低频高级排版参数默认收入折叠项，视觉层次清爽聚焦。

**P2 验收门禁**：
- `./scripts/verify.sh` 8/8 全绿；
- Playwright 实操验证：`⌘K` 面板唤出与 CLI 执行、工坊宽画布与自动保存、去术语文案；
- 最终提交推送 `origin/main`，重打 macOS arm64 + x64 `.dmg` 并更新 `/Applications/MediaDesk.app`，跑一次打包后真机应用冒烟检查。
