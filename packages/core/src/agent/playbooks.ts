// Structured creator task playbooks for the Pi Agent sidebar. Each pill shows a
// clean Chinese intent label and sends a dense, DeepSeek-Harness-style brief:
// fixed output sections, Markdown tables, scoring criteria and optional
// mediadesk_cli actions. Rewrite playbooks route through studio:edit when a
// draft is open; everything else stays on the grounded agent loop.

export interface CreatorPlaybook {
  id: string;
  tab: "today" | "workshop" | "schedule" | "accounts";
  /** Short Chinese pill text. */
  label: string;
  /** Clean, concise user-facing message shown in the chat log. */
  displayPrompt: string;
  /** Structured brief sent to the model or studio rewrite pipeline. */
  instruction: string;
  /** Route to studio:edit rewrite when a workshop draft is selected. */
  rewriteInStudio?: boolean;
}

export const CREATOR_PLAYBOOKS: readonly CreatorPlaybook[] = [
  {
    id: "pick-viral",
    tab: "today",
    label: "挑爆款选题",
    displayPrompt: "挑爆款选题：结合我的账号方向，给 5 个可直接开写的爆款选题。",
    instruction: [
      "你是资深中文内容主理人。请基于实时工作区快照，为用户挑 5 个本周可直接开写的爆款选题。",
      "### 输出结构",
      "1. `### 选题对比表`，使用标准 Markdown 表格，列固定为：选题 | 目标读者 | 核心冲突 | 预估热度 | 制作难度 | 建议平台。",
      "2. 评分标准：热度按搜索与讨论潜力 1–5 分；制作难度按素材与采访成本 1–5 分（越低越易写）。",
      "3. 表格后给出一句结论（优先写哪个、为什么），并用 `>` 引用块提炼一个可立即使用的标题。",
      "如需了解已写内容，可调用 `mediadesk_cli status` 或 `mediadesk_cli draft list`；不要编造草稿或灵感 ID。",
      "首句直接进入表格，禁止任何客套开场白。",
    ].join("\n"),
  },
  {
    id: "workspace-status",
    tab: "today",
    label: "工作台状态",
    displayPrompt: "查看工作台状态：汇总当前草稿、灵感、排期与写作目标。",
    instruction: [
      "请基于实时工作区快照，用一张 Markdown 表格汇总工作台状态，列固定为：模块 | 现状 | 风险或下一步。",
      "覆盖：草稿数量与最近更新、灵感收件箱、未来 7 天排期、今日字数与连续达标、当前模型。",
      "如快照缺失细节，可调用 `mediadesk_cli status` 补齐；不要臆造数据。",
      "表格后用 `>` 引用块给出今天最该做的一件事。",
    ].join("\n"),
  },
  {
    id: "today-plan",
    tab: "today",
    label: "今日计划",
    displayPrompt: "今日计划：根据目标与排期，安排今天最值得做的 3 件事。",
    instruction: [
      "请根据实时工作区快照，为今天安排 3 件最有价值的事。",
      "### 输出结构",
      "1. 使用 Markdown 表格：优先级 | 任务 | 预计耗时 | 完成标准。",
      "2. 任务必须可执行（例如：写完某草稿的开头、把某灵感转为草稿、排期某篇）。",
      "3. 结合今日字数目标与未来 7 天排期排优先级；如需要可调用 `mediadesk_cli goals summary` 或 `schedule list`。",
      "结尾用 `>` 引用块给出第一件事的启动动作。",
    ].join("\n"),
  },
  {
    id: "polish-opening",
    tab: "workshop",
    label: "润色开头",
    displayPrompt: "润色开头：把当前草稿开头改得更抓人，保留原意。",
    instruction: [
      "只改写当前选中草稿的开头 2–3 段：用一个有张力的场景或冲突抓住读者，保留原始观点、事实与作者口吻。",
      "输出改写后的开头正文，不要输出整篇草稿；不要新增未经证实的数据。",
      "结尾用 `>` 引用块用一句话说明最关键的一处改动。",
    ].join("\n"),
    rewriteInStudio: true,
  },
  {
    id: "more-colloquial",
    tab: "workshop",
    label: "改更口语",
    displayPrompt: "改更口语：把当前草稿改写成自然口语，保持信息完整。",
    instruction: [
      "把当前选中草稿改写成自然、顺口的中文口语表达：多用短句与第二人称，删掉书面化套话，但保留全部关键信息与结构。",
      "输出改写后的正文，不要解释过程；不要改变原意或新增事实。",
      "结尾用 `>` 引用块列出 2–3 条文风调整要点。",
    ].join("\n"),
    rewriteInStudio: true,
  },
  {
    id: "title-ideas",
    tab: "workshop",
    label: "提炼标题",
    displayPrompt: "提炼标题：给当前草稿 5 个高点击标题备选。",
    instruction: [
      "请为当前选中草稿生成 5 个高点击中文标题备选。",
      "### 输出结构",
      "1. 使用 Markdown 表格：标题 | 类型（数字型/悬念型/利益型/对照型/身份型） | 预估点击分（1–5） | 适合平台。",
      "2. 评分标准：点击分综合好奇心、明确收益与平台调性；避免夸张标题党。",
      "3. 可调用 `score_headline` 为候选标题打分，或 `mediadesk_cli draft title-score \"标题\"` 核验。",
      "最后用 `>` 引用块推荐一个首选标题并说明理由。",
    ].join("\n"),
  },
  {
    id: "compliance-check",
    tab: "workshop",
    label: "文风体检",
    displayPrompt: "文风体检：检查当前草稿的文风与平台合规风险。",
    instruction: [
      "请对当前选中草稿做全文文风与平台合规体检。",
      "### 输出结构",
      "1. 使用 Markdown 表格：问题类型 | 位置或示例 | 严重度（高/中/低） | 修改建议。",
      "2. 覆盖：可读性、口语度、敏感词/极限词、外链与字数限制。",
      "3. 优先调用 `run_style_check` 与 `run_guardrail`（或 `mediadesk_cli draft check <id>` / `draft guardrail <id>`）读取真实检测结果，不要臆造。",
      "结尾用 `>` 引用块给出最该先修的一处。",
    ].join("\n"),
  },
  {
    id: "plan-week",
    tab: "schedule",
    label: "规划本周排期",
    displayPrompt: "规划本周排期：把现有草稿与灵感排进本周发布节奏。",
    instruction: [
      "请根据实时工作区快照，为未来 7 天规划发布节奏。",
      "### 输出结构",
      "1. 使用 Markdown 表格：日期 | 平台 | 内容（草稿/灵感标题） | 建议时段 | 状态。",
      "2. 结合已有排期避免撞车；优先使用 `mediadesk_cli schedule next-slot --platform <p>` 给出的空档。",
      "3. 明确所有动作仅写入本地排期，绝不自动发布（Draft-First）。",
      "结尾用 `>` 引用块说明本周最关键的一篇。",
    ].join("\n"),
  },
  {
    id: "best-times",
    tab: "schedule",
    label: "推荐发布时段",
    displayPrompt: "推荐发布时段：给出各平台本周最佳发布时间。",
    instruction: [
      "请给出各平台本周最佳发布时间建议。",
      "使用 Markdown 表格：平台 | 推荐时段 | 理由 | 建议频次。",
      "理由需结合目标读者的作息与内容类型；可调用 `mediadesk_cli schedule next-slot --platform <p>` 查看真实空档。",
      "结尾用 `>` 引用块给出一个统一的发布节奏建议。",
    ].join("\n"),
  },
  {
    id: "optimize-style",
    tab: "accounts",
    label: "优化写作风格",
    displayPrompt: "优化写作风格：提炼我的个人文风并给出 STYLE.md 建议。",
    instruction: [
      "请阅读当前 STYLE.md 与最近草稿（可调用 `read_style`、`list_drafts` 或 `mediadesk_cli style get`），提炼用户的个人文风。",
      "### 输出结构",
      "1. 使用 Markdown 表格：文风维度 | 现状 | 目标 | 示例。",
      "2. 维度覆盖：语气、句长、人称、常用结构、禁用表达。",
      "3. 最后给出可直接粘贴进 STYLE.md 的 ```markdown 代码块。",
      "结尾用 `>` 引用块说明最关键的一条风格约束。",
    ].join("\n"),
  },
  {
    id: "check-llm",
    tab: "accounts",
    label: "检查模型配置",
    displayPrompt: "检查模型配置：核验当前 AI 模型与供应商是否就绪。",
    instruction: [
      "请检查当前 AI 模型配置是否就绪。",
      "使用 Markdown 表格：项目 | 现状 | 建议，覆盖供应商名称、模型、Base URL、密钥是否已配置。",
      "可调用 `mediadesk_cli llm list` 获取真实配置；绝对不要输出任何密钥内容，只说明是否已配置。",
      "结尾用 `>` 引用块说明是否需要切换模型。",
    ].join("\n"),
  },
];

export function getPlaybooksForTab(tab: string): CreatorPlaybook[] {
  return CREATOR_PLAYBOOKS.filter((playbook) => playbook.tab === tab);
}

export function findPlaybookById(id: string): CreatorPlaybook | undefined {
  return CREATOR_PLAYBOOKS.find((playbook) => playbook.id === id);
}
