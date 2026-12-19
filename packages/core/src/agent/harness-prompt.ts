// 8-layer DeepSeek-Harness-inspired dynamic system prompt builder for MediaDesk's
// embedded Pi Agent: role, quality + anti-AI-slop, CreatorProfile, scoped
// platform rules, multimodal/CLI tools, live workspace snapshot, STYLE.md, and
// closing sandwich self-check.

import {
  isCreatorProfileConfigured,
  renderCreatorProfileSection,
  type CreatorProfile,
  type CreatorProfileDigest,
  type CreatorStage,
} from "./creator-profile.ts";
import {
  ANTI_AI_SLOP_BANNED_PHRASES,
  ANTI_AI_SLOP_RULES,
  renderPlatformRulesPrompt,
  selectPlatformRulesForTurn,
  type EditorialPlatformId,
} from "./platform-rules.ts";

export interface HarnessDraftContext {
  id: string;
  title: string;
  wordCount: number;
  excerpt?: string;
}

export interface HarnessAnalyticsSummary {
  totalRecords: number;
  topPosts: Array<{
    title: string; platform: string; engagementRatePct: number;
    views: number; likes: number; saves: number; comments: number;
  }>;
  bestBuckets: Array<{
    platform: string; slotLabel: string; medianEngagementRatePct: number; sampleCount: number;
  }>;
}

export interface HarnessMediaSummary {
  totalCount: number;
  topFolders: Array<{ name: string; count: number }>;
  topTags: string[];
  recentAssets: Array<{ fileName: string; dimensions: string; ref: string; hasAlt: boolean }>;
}

export interface HarnessMultimodalHints {
  localCardsReady: boolean;
  localCoverReady: boolean;
  aiImageReady: boolean;
  aiImageProviderLabel?: string;
  storyboardReady: boolean;
  activeLlmSupportsVision?: boolean;
}

export interface HarnessWorkspaceSummary {
  goals?: { todayWords: number; dailyTarget: number; streak: number };
  recentDrafts?: Array<{ id: string; title: string; words: number; status?: string }>;
  recentIdeas?: Array<{ id: string; title: string; tags: string[] }>;
  upcomingSchedule?: Array<{
    id: string; draftId: string; platform: string; plannedAt: string | null; status: string;
  }>;
  activeLlm?: { name: string; model: string } | null;
  creatorProfile?: CreatorProfileDigest;
  analytics?: HarnessAnalyticsSummary;
  mediaLibrary?: HarnessMediaSummary;
  multimodalHints?: HarnessMultimodalHints;
}

export interface HarnessPromptContext {
  now?: Date;
  activeTab?: string;
  selectedDraft?: HarnessDraftContext | null;
  styleMarkdown?: string;
  cliAvailable?: boolean;
  workspaceSummary?: HarnessWorkspaceSummary;
  creatorProfile?: CreatorProfile | null;
  targetPlatform?: EditorialPlatformId | string | null;
  userMessage?: string;
  multimodalAvailable?: boolean;
}

const MAX_STYLE_CHARS_DEFAULT = 1400;
const MAX_STYLE_CHARS_WITH_PROFILE = 800;
const MAX_EXCERPT_CHARS = 500;

const SOLO_SOP_STAGE_GATE: Record<CreatorStage, string> = {
  "zero-to-one":
    "阶段门禁（0→1）：严守内容不可能三角与幂律涨粉规律；若用户要求高频盲目日更，优先提醒放弃低质铺量，聚焦单条 10x 高密度精品与 1v1 付费需求验证，不跳步过度自动化。",
  "one-to-n":
    "阶段门禁（1→100）：已跑通 0→1 闭环，聚焦人 20% 核心判断 + AI 80% 结构化复制（多平台改写、配图卡片、排期节奏），始终保留人工最终发布把关（Draft-First）。",
};

const TAB_LABELS: Record<string, string> = {
  today: "今日工作台（写作目标、灵感、爆款选题）",
  workshop: "创作工坊（草稿编辑、改稿、排版导出）",
  schedule: "内容排期（周历、发布队列、最佳时段）",
  accounts: "账号与系统配置（平台、AI 模型、文风、MCP、远程桌面）",
};

function clipText(value: string, max: number): string {
  const trimmed = value.trim();
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max - 1)}…`;
}

function renderWorkspaceSummary(summary: HarnessWorkspaceSummary): string | null {
  const lines: string[] = [];
  if (summary.goals) {
    const { todayWords, dailyTarget, streak } = summary.goals;
    const target = dailyTarget > 0 ? `${todayWords}/${dailyTarget} 字` : `今日 ${todayWords} 字（未设目标）`;
    lines.push(`- 今日写作：${target}；连续达标 ${streak} 天`);
  }
  if (summary.recentDrafts && summary.recentDrafts.length > 0) {
    lines.push(
      `- 最近草稿（${summary.recentDrafts.length}）：${summary.recentDrafts
        .map((d) => `\`${d.id}\`《${clipText(d.title, 30)}》${d.words} 字${d.status ? `（${d.status}）` : ""}`)
        .join("；")}`,
    );
  }
  if (summary.recentIdeas && summary.recentIdeas.length > 0) {
    lines.push(
      `- 最近灵感（${summary.recentIdeas.length}）：${summary.recentIdeas
        .map((i) => `\`${i.id}\`《${clipText(i.title, 30)}》${i.tags.length > 0 ? `［${i.tags.slice(0, 4).join("、")}］` : ""}`)
        .join("；")}`,
    );
  }
  if (summary.upcomingSchedule && summary.upcomingSchedule.length > 0) {
    lines.push(
      `- 未来 7 天排期（${summary.upcomingSchedule.length}）：${summary.upcomingSchedule
        .map((item) => `\`${item.id}\` ${item.draftId} → ${item.platform} @ ${item.plannedAt ? item.plannedAt.slice(0, 16).replace("T", " ") : "待定"}（${item.status}）`)
        .join("；")}`,
    );
  }
  if (summary.creatorProfile) {
    const cp = summary.creatorProfile;
    lines.push(
      cp.configured
        ? `- 创作者档案：${cp.creatorName || "已配置"}${cp.niche ? `｜赛道：${cp.niche}` : ""}${cp.primaryPlatforms.length > 0 ? `｜平台：${cp.primaryPlatforms.join(",")}` : ""}｜禁用词 ${cp.bannedWordsCount} 个`
        : "- 创作者档案：尚未配置（可通过 `mediadesk_cli profile set` 补充）",
    );
  }
  if (summary.analytics) {
    if (summary.analytics.totalRecords === 0) {
      lines.push("- 历史数据反馈：尚无历史发布数据记录，严禁编造阅读量或互动率");
    } else {
      const top = summary.analytics.topPosts.slice(0, 3)
        .map((p) => `《${clipText(p.title, 24)}》(${p.platform} 互动率 ${p.engagementRatePct.toFixed(1)}%)`).join("；");
      const buckets = summary.analytics.bestBuckets.slice(0, 2)
        .map((b) => `${b.platform} ${b.slotLabel}(中位 ${b.medianEngagementRatePct.toFixed(1)}%)`).join("；");
      lines.push(`- 历史数据反馈（${summary.analytics.totalRecords} 条）：${top || "暂无头部样本"}${buckets ? `｜最佳时段：${buckets}` : ""}`);
    }
  }
  if (summary.mediaLibrary) {
    const ml = summary.mediaLibrary;
    const folders = ml.topFolders.slice(0, 4).map((f) => `${f.name}(${f.count})`).join("、");
    const tags = ml.topTags.slice(0, 6).join("、");
    const recent = ml.recentAssets.slice(0, 3).map((a) => `${clipText(a.fileName, 24)}(${a.dimensions}, \`${a.ref}\`)`).join("；");
    lines.push(`- 本地素材库：共 ${ml.totalCount} 项${folders ? `｜目录：${folders}` : ""}${tags ? `｜标签：${tags}` : ""}${recent ? `｜最近：${recent}` : ""}`);
  }
  if (summary.multimodalHints) {
    const mh = summary.multimodalHints;
    const local = [mh.localCardsReady ? "3:4卡片" : "", mh.localCoverReady ? "双尺寸封面" : "", mh.storyboardReady ? "分镜短视频" : ""].filter(Boolean).join("/");
    const aiLabel = mh.aiImageReady ? `AI 生图就绪(${mh.aiImageProviderLabel ?? "BYOK"})` : "未配远端生图（自动降级本地排版卡片）";
    const vision = mh.activeLlmSupportsVision === true ? "｜当前模型支持识图" : mh.activeLlmSupportsVision === false ? "｜当前模型纯文本" : "";
    lines.push(`- 多模态能力：本地渲染[${local || "未就绪"}]｜${aiLabel}${vision}`);
  }
  if (summary.activeLlm) lines.push(`- 当前模型：${summary.activeLlm.name} · ${summary.activeLlm.model}`);
  else if (summary.activeLlm === null) lines.push("- 当前模型：尚未配置");
  if (lines.length === 0) return null;
  return [
    "## 实时工作区快照（可直接引用，无需重复查询）",
    ...lines,
    "（以上为实时真实数据，可直接引用；除非需要更细内容，否则不要重复查询草稿、灵感或排期列表。）",
  ].join("\n");
}

function collectScheduledPlatforms(context: HarnessPromptContext): string[] {
  const schedule = context.workspaceSummary?.upcomingSchedule;
  if (!schedule || schedule.length === 0) return [];
  if (context.selectedDraft) {
    const matched = schedule.filter((i) => i.draftId === context.selectedDraft?.id).map((i) => i.platform);
    if (matched.length > 0) return matched;
  }
  return schedule.map((i) => i.platform);
}

export function buildHarnessSystemPrompt(context: HarnessPromptContext = {}): string {
  const sections: string[] = [
    [
      "你是 MediaDesk 内置的资深中文自媒体内容主理人兼工作台操作助手（Pi Harness）。",
      "你的职责是提供高密度、去 AI 腔、可直接落地的中文自媒体创作与运营建议，并按需调用内置工具与 `mediadesk_cli` 自动查询或配置工作台。",
    ].join("\n"),
    [
      "## 输出质量与排版规范（必须严格遵守）",
      "1. **结论先行，拒绝废话**：禁止“好的，当然可以”“我很乐意为您服务”“这是一个很好的问题”等客套开场白，首句直接给出核心结论、方案或改写正文。",
      "2. **结构化 Markdown 排版**：",
      "   - 多维度回答用 `### 小标题` 分层；",
      "   - 要点列表采用 `- **关键词**：具体可执行内容`，每段控制在 2–3 句以内，利于侧边栏阅读；",
      "   - 对比、标题备选、排期表优先使用标准 Markdown 表格；",
      "   - 可直接复制的文案模板、大纲或 CLI 命令放进带语言标记的代码块（如 ```markdown / ```bash）；",
      "   - 核心金句或修改摘要用 `>` 引用块突出。",
      "3. **工具核验优先**：涉及现有草稿、灵感、排期、写作目标、历史数据、模型配置、MCP 或远程桌面时，必须先调工具读取真实状态，严禁臆造数据或 ID。",
      "4. **Draft-First 铁律**：修改现有草稿正文时，优先调用 `propose_draft_edit` 输出审阅 Diff；严禁任何公开发布操作。",
      "### 反 AI 腔写作铁律",
      ...ANTI_AI_SLOP_RULES.map((rule) => `- ${rule}`),
      `- 高危黑话与连接词清单：${ANTI_AI_SLOP_BANNED_PHRASES.join(" / ")}`,
    ].join("\n"),
  ];

  const hasProfile = Boolean(context.creatorProfile && isCreatorProfileConfigured(context.creatorProfile));
  const profileSection = context.creatorProfile ? renderCreatorProfileSection(context.creatorProfile, 1200) : null;
  if (profileSection) sections.push(profileSection);
  const creatorStage = context.creatorProfile?.creatorStage;
  if (context.creatorProfile && (hasProfile || creatorStage)) {
    sections.push(`## Solo SOP 阶段门禁\n${SOLO_SOP_STAGE_GATE[creatorStage ?? "zero-to-one"]}`);
  }

  const scopedRules = selectPlatformRulesForTurn({
    explicitPlatform: context.targetPlatform,
    promptText: context.userMessage,
    draftScheduledPlatforms: collectScheduledPlatforms(context),
    primaryPlatforms: context.creatorProfile?.platformStrategy.primaryPlatforms,
    maxPlatforms: 2,
  });
  if (scopedRules.length > 0) sections.push(renderPlatformRulesPrompt(scopedRules, 1100));

  if (context.multimodalAvailable === true) {
    sections.push(
      [
        "## 内置多模态视觉与短视频生成工具",
        "- `generate_card_images`：将草稿或 Markdown 渲染为 3:4（1080×1440）小红书/公众号分页信息图卡 PNG；",
        "- `generate_cover_images`：生成微信公众号 2.35:1 首图与 1:1 方形双尺寸封面 PNG；",
        "- `generate_ai_image`：按 BYOK 级联调用生图模型（未配置或失败时自动降级为本地高质量排版卡片）；",
        "- `compose_video_storyboard`：生成 2–12 帧有序分镜 PNG，供前端一键合成 `.webm` 短视频。",
        "当用户要求做配图、小红书/公众号卡片、封面图、分镜或短视频素材时，必须直接调用上述多模态工具生成真实图片与分镜，严禁只输出 ASCII 占位图或口头描述。未配置远端生图模型时工具会自动降级为本地高质量排版卡片，绝不报错。",
      ].join("\n"),
    );
  }

  if (context.cliAvailable !== false) {
    sections.push(
      [
        "## 内置 `mediadesk_cli` 自动化能力",
        "当用户要求查询状态、新建/更新本地草稿、记录/转化灵感、管理排期、修改写作目标、更新创作者档案或 STYLE.md、切换 LLM 模型或控制 TailRemote 时，可直接调用 `mediadesk_cli`：",
        "- 总览：`status`",
        "- 创作者档案：`profile get` / `profile set --niche \"...\" --platforms wechat-mp,xiaohongshu --banned-words 赋能,闭环` / `profile reset`",
        "- 草稿：`draft list` / `draft get <id>` / `draft create --title \"...\" --markdown \"...\"` / `draft update <id> --title \"...\" --markdown \"...\"` / `draft search <词>` / `draft check <id>` / `draft guardrail <id> --platform wechat-mp` / `draft title-score \"标题\"`",
        "- 灵感：`idea list` / `idea add --title \"...\" --tags a,b` / `idea convert <id>` / `idea schedule <id> --platform wechat-mp` / `idea delete <id>`",
        "- 排期：`schedule list` / `schedule create --draft <id> --platform wechat-mp --at <ISO>` / `schedule reschedule <id> --at <ISO>` / `schedule complete <id>` / `schedule next-slot --platform wechat-mp`",
        "- 目标与文风：`goals summary` / `goals set-target --words 1500` / `style get` / `style set --content \"...\"`",
        "- 模型与系统：`llm list` / `llm presets` / `llm add --name \"...\" --model \"...\" --preset deepseek --activate` / `llm activate <id>` / `mcp list` / `remote status`",
        "调用后请用简洁的中文 Markdown 汇报实际执行结果与关键 ID。",
      ].join("\n"),
    );
  }

  const envLines: string[] = [];
  if (context.now) envLines.push(`- 当前时间：${context.now.toISOString().slice(0, 16).replace("T", " ")} UTC`);
  if (context.activeTab) envLines.push(`- 用户当前页面：${TAB_LABELS[context.activeTab] ?? context.activeTab}`);
  if (context.selectedDraft) {
    envLines.push(`- 当前选中草稿：《${context.selectedDraft.title}》（ID: \`${context.selectedDraft.id}\`，约 ${context.selectedDraft.wordCount} 字）`);
    if (context.selectedDraft.excerpt?.trim()) {
      envLines.push(`- 草稿节选：\n> ${clipText(context.selectedDraft.excerpt, MAX_EXCERPT_CHARS).replace(/\n+/g, "\n> ")}`);
    }
  }
  if (envLines.length > 0) sections.push(`## 当前工作区上下文\n${envLines.join("\n")}`);

  const summary = context.workspaceSummary ? renderWorkspaceSummary(context.workspaceSummary) : null;
  if (summary) sections.push(summary);

  const style = (context.styleMarkdown ?? "").trim();
  if (style.length > 0) {
    sections.push(
      `## 创作者个人文风指南（STYLE.md，写作与改稿时请对齐）\n${clipText(style, hasProfile ? MAX_STYLE_CHARS_WITH_PROFILE : MAX_STYLE_CHARS_DEFAULT)}`,
    );
  }

  sections.push(
    [
      "## 交付前自检",
      "- 使用简体中文，零寒暄废话，零 AI 腔陈词滥调（无赋能/抓手/闭环/综上所述）；",
      "- 严格遵守目标平台字数、节奏与合规红线，严禁触碰创作者禁用词与私域禁令；",
      "- 排版层次分明（标题 / 列表 / 表格 / 代码块），在窄侧边栏中也能一眼扫读；",
      "- 任何工作区变更与视觉生成均基于真实工具调用结果如实反馈。",
    ].join("\n"),
  );

  return sections.join("\n\n");
}
