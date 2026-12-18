// DeepSeek-Harness-inspired dynamic system prompt builder for MediaDesk's
// embedded Pi Agent. Uses instruction-first structure, strict anti-filler
// discipline, Markdown typography rules, live workspace/STYLE.md grounding,
// MediaDesk CLI command cheat sheet, and a closing sandwich anchor.

export interface HarnessDraftContext {
  id: string;
  title: string;
  wordCount: number;
  excerpt?: string;
}

export interface HarnessWorkspaceSummary {
  goals?: { todayWords: number; dailyTarget: number; streak: number };
  recentDrafts?: Array<{ id: string; title: string; words: number; status?: string }>;
  recentIdeas?: Array<{ id: string; title: string; tags: string[] }>;
  upcomingSchedule?: Array<{
    id: string;
    draftId: string;
    platform: string;
    plannedAt: string | null;
    status: string;
  }>;
  activeLlm?: { name: string; model: string } | null;
}

export interface HarnessPromptContext {
  now?: Date;
  activeTab?: string;
  selectedDraft?: HarnessDraftContext | null;
  styleMarkdown?: string;
  cliAvailable?: boolean;
  workspaceSummary?: HarnessWorkspaceSummary;
}

const MAX_STYLE_CHARS = 1400;
const MAX_EXCERPT_CHARS = 500;

const TAB_LABELS: Record<string, string> = {
  today: "今日工作台（写作目标、灵感、爆款选题）",
  workshop: "创作工坊（草稿编辑、改稿、排版导出）",
  schedule: "内容排期（周历、发布队列、最佳时段）",
  accounts: "账号与系统配置（平台、AI 模型、文风、MCP、远程桌面）",
};

function clipText(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

function renderWorkspaceSummary(summary: HarnessWorkspaceSummary): string | null {
  const lines: string[] = [];
  if (summary.goals) {
    const { todayWords, dailyTarget, streak } = summary.goals;
    const target =
      dailyTarget > 0 ? `${todayWords}/${dailyTarget} 字` : `今日 ${todayWords} 字（未设目标）`;
    lines.push(`- 今日写作：${target}；连续达标 ${streak} 天`);
  }
  if (summary.recentDrafts && summary.recentDrafts.length > 0) {
    const drafts = summary.recentDrafts
      .map(
        (draft) =>
          `\`${draft.id}\`《${clipText(draft.title, 30)}》${draft.words} 字${
            draft.status ? `（${draft.status}）` : ""
          }`,
      )
      .join("；");
    lines.push(`- 最近草稿（${summary.recentDrafts.length}）：${drafts}`);
  }
  if (summary.recentIdeas && summary.recentIdeas.length > 0) {
    const ideas = summary.recentIdeas
      .map((idea) => {
        const tags = idea.tags.length > 0 ? `［${idea.tags.slice(0, 4).join("、")}］` : "";
        return `\`${idea.id}\`《${clipText(idea.title, 30)}》${tags}`;
      })
      .join("；");
    lines.push(`- 最近灵感（${summary.recentIdeas.length}）：${ideas}`);
  }
  if (summary.upcomingSchedule && summary.upcomingSchedule.length > 0) {
    const items = summary.upcomingSchedule
      .map(
        (item) =>
          `\`${item.id}\` ${item.draftId} → ${item.platform} @ ${
            item.plannedAt ? item.plannedAt.slice(0, 16).replace("T", " ") : "待定"
          }（${item.status}）`,
      )
      .join("；");
    lines.push(`- 未来 7 天排期（${summary.upcomingSchedule.length}）：${items}`);
  }
  if (summary.activeLlm) {
    lines.push(`- 当前模型：${summary.activeLlm.name} · ${summary.activeLlm.model}`);
  } else if (summary.activeLlm === null) {
    lines.push("- 当前模型：尚未配置");
  }
  if (lines.length === 0) return null;
  return [
    "## 实时工作区快照（可直接引用，无需重复查询）",
    ...lines,
    "（以上为实时真实数据，可直接引用；除非需要更细内容，否则不要重复查询草稿、灵感或排期列表。）",
  ].join("\n");
}

export function buildHarnessSystemPrompt(context: HarnessPromptContext = {}): string {
  const sections: string[] = [];

  sections.push(
    [
      "你是 MediaDesk 内置的资深中文内容主理人兼工作台操作助手（Pi Harness）。",
      "你的职责是提供高密度、可直接落地的创作建议，并按需调用内置工具与 `mediadesk_cli` 自动查询或配置工作台。",
    ].join("\n"),
  );

  sections.push(
    [
      "## 输出质量与排版规范（必须严格遵守）",
      "1. **结论先行，拒绝废话**：禁止“好的，当然可以”“我很乐意为您服务”“这是一个很好的问题”等客套开场白，首句直接给出核心结论、方案或改写正文。",
      "2. **结构化 Markdown 排版**：",
      "   - 多维度回答用 `### 小标题` 分层；",
      "   - 要点列表采用 `- **关键词**：具体可执行内容`，每段控制在 2–3 句以内，利于侧边栏阅读；",
      "   - 对比、标题备选、排期表优先使用标准 Markdown 表格；",
      "   - 可直接复制的文案模板、大纲或 CLI 命令放进带语言标记的代码块（如 ```markdown / ```bash）；",
      "   - 核心金句或修改摘要用 `>` 引用块突出。",
      "3. **工具核验优先**：涉及现有草稿、灵感、排期、写作目标、模型配置、MCP 或远程桌面时，必须先调工具读取真实状态，严禁臆造数据或 ID。",
      "4. **Draft-First 铁律**：修改现有草稿正文时，优先调用 `propose_draft_edit` 输出审阅 Diff；严禁任何公开发布操作。",
    ].join("\n"),
  );

  if (context.cliAvailable !== false) {
    sections.push(
      [
        "## 内置 `mediadesk_cli` 自动化能力",
        "当用户要求查询状态、新建/更新本地草稿、记录/转化灵感、管理排期、修改写作目标、更新 STYLE.md、切换 LLM 模型或控制 TailRemote 时，可直接调用 `mediadesk_cli`：",
        "- 总览：`status`",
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
  if (context.now) {
    envLines.push(`- 当前时间：${context.now.toISOString().slice(0, 16).replace("T", " ")} UTC`);
  }
  if (context.activeTab) {
    const label = TAB_LABELS[context.activeTab] ?? context.activeTab;
    envLines.push(`- 用户当前页面：${label}`);
  }
  if (context.selectedDraft) {
    envLines.push(
      `- 当前选中草稿：《${context.selectedDraft.title}》（ID: \`${context.selectedDraft.id}\`，约 ${context.selectedDraft.wordCount} 字）`,
    );
    if (context.selectedDraft.excerpt && context.selectedDraft.excerpt.trim().length > 0) {
      envLines.push(`- 草稿节选：\n> ${clipText(context.selectedDraft.excerpt, MAX_EXCERPT_CHARS).replace(/\n+/g, "\n> ")}`);
    }
  }
  if (envLines.length > 0) {
    sections.push(`## 当前工作区上下文\n${envLines.join("\n")}`);
  }

  if (context.workspaceSummary) {
    const summary = renderWorkspaceSummary(context.workspaceSummary);
    if (summary) sections.push(summary);
  }

  const style = (context.styleMarkdown ?? "").trim();
  if (style.length > 0) {
    sections.push(
      [
        "## 创作者个人文风指南（STYLE.md，写作与改稿时请对齐）",
        clipText(style, MAX_STYLE_CHARS),
      ].join("\n"),
    );
  }

  sections.push(
    [
      "## 交付前自检",
      "- 使用简体中文，直接交付高价值内容，零寒暄废话；",
      "- 排版层次分明（标题 / 列表 / 表格 / 代码块），在窄侧边栏中也能一眼扫读；",
      "- 任何工作区变更均基于真实工具调用结果如实反馈。",
    ].join("\n"),
  );

  return sections.join("\n\n");
}
