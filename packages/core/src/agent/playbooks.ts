// Structured creator task playbooks for the Pi Agent sidebar. Each pill shows a
// clean Chinese intent label and sends a dense, DeepSeek-Harness-style brief:
// fixed output sections, Markdown tables, scoring criteria, CreatorProfile and
// platform rule grounding, plus optional multimodal / mediadesk_cli actions.
// Rewrite playbooks route through studio:edit when a draft is open; everything
// else stays on the grounded agent loop.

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
    displayPrompt: "挑爆款选题：结合我的创作者档案与历史数据，给 5 个可直接开写的爆款选题。",
    instruction: [
      "你是资深中文自媒体主理人。请结合创作者档案（内容支柱、目标读者痛点、主攻平台）与实时工作区历史表现反馈，挑出 5 个本周可直接开写、零 AI 腔的爆款选题。",
      "### 输出结构",
      "1. `### 选题对比表`，使用标准 Markdown 表格，列固定为：选题标题 | 平台与支柱 | 切入角度 | 预估热度（≤ 4 列，保证窄栏可读）。",
      "2. 选题须满足反常识、具体痛点或一手实测视角，严禁「赋能/闭环/底层逻辑」等空洞黑话；如有历史高互动样本请复用其有效结构，尚无历史数据时明确说明不编造。",
      "3. 表格后给出一句优先结论（先写哪个、对应哪个内容支柱），并用 `>` 引用块提炼一个符合目标平台字数上限的首选标题。",
      "如需补充上下文，可调用 `mediadesk_cli profile get`、`status` 或 `draft list`；首句直接进入表格，禁止客套开场白。",
    ].join("\n"),
  },
  {
    id: "workspace-status",
    tab: "today",
    label: "工作台状态",
    displayPrompt: "查看工作台状态：汇总当前草稿、灵感、排期与写作目标。",
    instruction: [
      "请基于实时工作区快照，用一张 Markdown 表格汇总工作台状态，列固定为：模块 | 现状 | 风险或下一步。",
      "覆盖：草稿数量与最近更新、灵感收件箱、未来 7 天排期、今日字数与连续达标、创作者档案与当前模型。",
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
      "2. 任务必须可执行（例如：写完某草稿的开头、把某灵感转为草稿、生成配图卡片或排期某篇）。",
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
      "只改写当前选中草稿的开头 2–3 段：用一个有张力的场景、具体痛点或反共识结论抓住读者，保留原始观点、事实与作者声音人格，杜绝“随着……发展”式铺垫和 AI 腔。",
      "输出改写后的开头正文，不要输出整篇草稿；不要新增未经证实的数据。",
      "结尾用 `>` 引用块用一句话说明最关键的一处改动。",
    ].join("\n"),
  },
  {
    id: "more-colloquial",
    tab: "workshop",
    label: "改更口语",
    displayPrompt: "改更口语：把当前草稿改写成自然口语，保持信息完整。",
    instruction: [
      "把当前选中草稿**整篇**改写成自然、顺口的中文口语表达：逐段保留所有段落与原结构，只调整语气和句式，绝不删减、合并或省略任何段落；消除书面翻译腔与 AI 黑话。",
      "输出完整改写后的正文（覆盖全部段落），不要解释过程；不要改变原意或新增事实。",
      "结尾用 `>` 引用块列出 2–3 条文风调整要点。",
    ].join("\n"),
    rewriteInStudio: true,
  },
  {
    id: "title-ideas",
    tab: "workshop",
    label: "提炼标题",
    displayPrompt: "提炼标题：按各平台字数与点击规范，给当前草稿 5 个高点击标题备选。",
    instruction: [
      "请为当前选中草稿生成 5 个高点击中文标题备选，严格遵循对应平台字数与调性规范（小红书 ≤20 字痛点/数字直击、公众号 16–28 字利益/反共识、抖音 ≤55 字冲突钩子、知乎/少数派克制精准零标题党），严禁极限词与 AI 黑话。",
      "### 输出结构",
      "1. 使用 Markdown 表格：标题 | 平台与字数 | 钩子类型 | 点击分（1–5）。",
      "2. 优先调用 `score_headline` 或 `mediadesk_cli draft title-score \"标题\"` 核验候选标题得分。",
      "最后用 `>` 引用块推荐一个首选标题并说明理由。",
    ].join("\n"),
  },
  {
    id: "compliance-check",
    tab: "workshop",
    label: "文风体检",
    displayPrompt: "文风体检：全面检查当前草稿的 AI 腔、个人禁忌与平台合规红线。",
    instruction: [
      "请对当前选中草稿做全文文风、反 AI 腔与 2025–2026 平台合规红线体检。",
      "### 输出结构",
      "1. 使用 Markdown 表格：问题类型 | 位置或示例 | 严重度（高/中/低） | 修改建议。",
      "2. 逐项核查：`run_style_check` 与 `run_guardrail` 真实检测结果、创作者档案 `tabooGuardrails` 禁用词/禁碰话题、中文 AI 腔陈词滥调（赋能/抓手/闭环/综上所述等）、谐音导流与 OCR 风险（如 v❤/薇信/外链/二维码）、广告法极限词、以及《人工智能生成合成内容标识办法》AIGC 标注要求。",
      "3. 优先调用 `run_style_check`、`run_guardrail`（或 `mediadesk_cli draft check <id>` / `draft guardrail <id>`）与 `mediadesk_cli profile get --section taboo` 获取真实结果，严禁臆造。",
      "结尾用 `>` 引用块给出最该先修的一处高危项。",
    ].join("\n"),
  },
  {
    id: "repurpose-multiplatform",
    tab: "workshop",
    label: "多平台改写",
    displayPrompt: "多平台改写：把当前草稿一键拆解为公众号、小红书、抖音口播、知乎与 X 版本。",
    instruction: [
      "请将当前选中草稿按「一鱼多吃」策略改写为多平台适配方案，严格对齐创作者档案与目标平台编辑规范（公众号、小红书、抖音口播、知乎、X Thread；若用户已配置主攻平台则优先覆盖主攻平台）。",
      "### 输出结构",
      "1. 先用 Markdown 表格总览各平台适配策略：平台 | 标题（含字数） | 篇幅与钩子 | 配图/封面建议。",
      "2. 随后分平台输出可直接复制的 Markdown 代码块正文：小红书（≤20 字标题 + 300–700 字短行留白）、抖音（前 3 秒黄金钩子 + 口语分镜转折）、知乎/公众号/X Thread（保留一手事实，零 AI 腔，零违规导流）。",
      "3. 严格遵守各平台合规红线与 Draft-First 原则（仅输出方案，不自动覆盖原草稿或公开发布）。",
      "结尾用 `>` 引用块说明最值得先发的平台及原因。",
    ].join("\n"),
  },
  {
    id: "make-visual-cards",
    tab: "workshop",
    label: "生成配图卡片",
    displayPrompt: "生成配图卡片：为当前草稿直接生成 3:4 信息图卡或公众号双尺寸封面。",
    instruction: [
      "请基于当前选中草稿直接调用多模态视觉工具生成真实图片资产（严禁只画 ASCII 示意图或口头敷衍）：",
      "1. 若当前草稿适合小红书/图文分发，优先调用 `generate_card_images` 生成 3:4（1080×1440）分页信息图卡；若偏向公众号长文，则调用 `generate_cover_images` 生成 2.35:1 首图 + 1:1 方形双尺寸封面；如用户明确要配图插画或分镜短视频，可调用 `generate_ai_image` 或 `compose_video_storyboard`。",
      "2. 工具调用完成后，用标准 Markdown 表格汇报本次视觉产出：序号/尺寸 | 视觉主题 | 适用平台与位置 | 优化建议。",
      "3. 若当前未配置远端生图模型触发本地排版降级，如实说明已用本地排版引擎出图，不编造外部模型结果。",
      "结尾用 `>` 引用块给出最适合做首图的一张及微调建议。",
    ].join("\n"),
  },
  {
    id: "plan-week",
    tab: "schedule",
    label: "规划本周排期",
    displayPrompt: "规划本周排期：结合平台矩阵与历史最佳时段，安排本周发布节奏。",
    instruction: [
      "请结合创作者档案中的主攻平台矩阵、实时工作区历史最佳时段（analytics bestBuckets）与现有排期，为未来 7 天规划可执行发布节奏。",
      "### 输出结构",
      "1. 使用 Markdown 表格：日期 | 平台 | 内容（草稿/灵感标题） | 建议时段（≤ 4 列，保证窄栏可读）。",
      "2. 结合已有排期避免撞车，优先调用 `mediadesk_cli schedule next-slot --platform <p>` 获取真实空档；如有历史最佳时段请显式引用。",
      "3. 明确所有动作仅写入本地排期，绝不自动发布（Draft-First）。",
      "结尾用 `>` 引用块说明本周最关键的一篇核心内容。",
    ].join("\n"),
  },
  {
    id: "best-times",
    tab: "schedule",
    label: "推荐发布时段",
    displayPrompt: "推荐发布时段：给出各平台本周最佳发布时间。",
    instruction: [
      "请结合实时工作区历史数据与目标读者作息，给出各平台本周最佳发布时间建议。",
      "使用 Markdown 表格：平台 | 推荐时段 | 理由 | 建议频次。",
      "可调用 `mediadesk_cli schedule next-slot --platform <p>` 查看真实空档；若尚无历史数据需如实标注为行业基准建议。",
      "结尾用 `>` 引用块给出一个统一的发布节奏建议。",
    ].join("\n"),
  },
  {
    id: "optimize-style",
    tab: "accounts",
    label: "优化写作风格",
    displayPrompt: "优化写作风格：反推我的创作者档案并给出 STYLE.md 与 CLI 配置建议。",
    instruction: [
      "请调用 `mediadesk_cli profile get`、`mediadesk_cli style get`（或 `read_style`）以及 `list_drafts` 读取真实创作者档案、STYLE.md 与近期草稿，提炼用户的个人人设与文风。",
      "### 输出结构",
      "1. 使用 Markdown 表格：文风与人设维度 | 现状 | 目标优化 | 具体示例（覆盖赛道定位、读者痛点、声音锚点、句长节奏、禁用红线）。",
      "2. 给出一条可直接执行的 ```bash 代码块 `mediadesk profile set --json '...'` 结构化创作者档案配置建议。",
      "3. 再给出一段可直接粘贴进 `STYLE.md` 的 ```markdown 代码块。",
      "结尾用 `>` 引用块说明最关键的一条声音与红线约束。",
    ].join("\n"),
  },
  {
    id: "check-llm",
    tab: "accounts",
    label: "检查模型配置",
    displayPrompt: "检查模型配置：核验当前 AI 模型与供应商是否就绪。",
    instruction: [
      "请检查当前 AI 模型配置是否就绪（含文本模型与 BYOK 生图能力）。",
      "使用 Markdown 表格：项目 | 现状 | 建议，覆盖供应商名称、模型、Base URL、密钥是否已配置。",
      "可调用 `mediadesk_cli llm list` 获取真实配置；绝对不要输出任何密钥内容，只说明是否已配置。",
      "结尾用 `>` 引用块说明是否需要切换或补充生图模型。",
    ].join("\n"),
  },
  {
    id: "opponent-scorecard",
    tab: "today",
    label: "对手3硬标准",
    displayPrompt: "对手 3 硬标准：按体格对等、变现信号、单点超越评估对标账号并生成 6 维拆解表。",
    instruction: [
      "你是资深中文自媒体主理人。请对 1–3 个候选对标账号按「对手 3 硬标准」做像素级拆解，严禁臆造数据。",
      "### 3 硬标准",
      "1. 体格对等：单人 1v1 独立运营，赛道与粉丝量级可比；",
      "2. 变现信号：至少 3 个公开信号（直播/橱窗展示、长期品牌标签、公域到私域引流漏斗）；",
      "3. 单点超越：存在一个可复现、你具体能超越的切入点。",
      "### 输出结构",
      "1. 先给 `<= 4` 列 Markdown 评分表：账号 | 3 硬标准得分 | 变现信号 | 单点超越机会。",
      "2. 再给六维像素拆解表：平台载体 / 选题钩子 / 更新频率 / 变现 MVP / 定价梯队 / 私域链路。",
      "若已连接外部 VideoHot MCP 工具（`mcp_*_get_velocity_radar` / `mcp_*_list_accounts`），先调用它们获取真实数据；否则基于用户提供的账号拆解，绝不编造指标。",
      "结尾用 `>` 引用块给出最值得对标的 1 个账号与具体超越动作。",
    ].join("\n"),
  },
  {
    id: "funnel-diagnosis",
    tab: "today",
    label: "漏斗生死诊断",
    displayPrompt: "漏斗生死诊断：用四层漏斗（10000→1000→100→10）与 3% 预售红线定位变现卡点。",
    instruction: [
      "请用四层漏斗模型诊断当前账号的变现卡点：曝光 → 互动（约 10%）→ 关注（约 1%）→ 私域（约 0.1%），并单独核算私域预售转化率。",
      "### 输出结构",
      "1. 使用 `<= 4` 列 Markdown 诊断表：漏斗层级 | 现状估算 | 卡点 | 下一步动作。",
      "2. 严守 `<3%` 预售铁律：若私域预售率低于 3%，直接判定为「产品方向不匹配」，严禁把问题归咎于流量或文案，并建议 1v1 咨询 + 30–50 条样本做频次归因以重建 MVP。",
      "3. 给出一个最该立即执行的下一步动作（具体到平台与内容形式）。",
      "结尾用 `>` 引用块点出真正的生死卡点所在层级。",
    ].join("\n"),
  },
  {
    id: "polish-7day-10x",
    tab: "workshop",
    label: "7天10x打磨",
    displayPrompt: "7 天 10x 打磨：把当前草稿按 7 天精品中长内容 SOP 升级钩子、删 20% 废话并规划视觉分镜。",
    instruction: [
      "请把当前选中草稿按「7 天精品中长内容 SOP」升级为 10x 高密度精品。先调用 `run_style_check` 读取真实的前 ~110 字（≈5 秒）钩子评分与冗余诊断，严禁臆造。",
      "### 输出结构",
      "1. 前 ~110 字（≈5 秒）钩子诊断，并给出 2 版强化开头；",
      "2. 建议删减约 20% 冗余铺垫句的清单（逐句列出，向 20% 精剪目标靠拢）；",
      "3. 静音可懂度 ≥ 70% 的视觉结构卡/分镜建议；",
      "4. 7 天打磨验收表（`<= 4` 列，使用标准 Markdown 表格）。",
      "结尾用 `>` 引用块给出第一天最该动手改的一处。",
    ].join("\n"),
  },
  {
    id: "consult-poster",
    tab: "workshop",
    label: "5分钟咨询海报",
    displayPrompt: "5 分钟咨询海报：生成 1v1 付费诊断海报文案（标价+3痛点+流程）并直接出图。",
    instruction: [
      "请读取 CreatorProfile（赛道 niche、目标读者 audience、变现 MVP monetizationMvp），为 1v1 付费咨询拟一版极简三步海报文案：",
      "① 明确标价：体验价/标准价；② 精准解决的 3 个具体痛点；③ 极简 60 分钟交付流程 + 文字总结清单。",
      "用 Markdown 表格清晰列出 3 个具体痛点与 60 分钟交付流程清单，便于用户核对文案。",
      "文案定稿后，必须直接调用 `generate_card_images`（theme 设为 `\"apple\"`、`maxPages: 1`），让用户在对话内立刻拿到一张真实的 1080×1440 咨询海报 PNG。",
      "工具返回后用一句话说明海报已生成，绝不只输出文字稿或 ASCII 占位图。",
      "结尾用 `>` 引用块给出上线这条海报的下一步引流动动作。",
    ].join("\n"),
  },
];

export function getPlaybooksForTab(tab: string): CreatorPlaybook[] {
  return CREATOR_PLAYBOOKS.filter((playbook) => playbook.tab === tab);
}

export function findPlaybookById(id: string): CreatorPlaybook | undefined {
  return CREATOR_PLAYBOOKS.find((playbook) => playbook.id === id);
}
