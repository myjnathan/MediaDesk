import { searchDraftsInStorage } from "../agent/mediadesk-tools.ts";
import { countWords } from "../goals/index.ts";
import { isDraftTarget } from "../studio/draft-first.ts";
import { runGuardrail } from "../studio/guardrail.ts";
import { runStyleCheck } from "../studio/style-check.ts";
import { analyzeTitle } from "../studio/title-score.ts";
import { flagList, flagNumber, flagString } from "./argv.ts";
import { cliErr, cliOk, type CliHost, type CliResult, type ParsedCliArgs } from "./types.ts";

const DEFAULT_STYLE_KEY = "studio/STYLE.md";
const DRAFTS_KEY = "runtime/drafts.json";

function styleKeyOf(host: CliHost): string {
  return host.styleKey ?? DEFAULT_STYLE_KEY;
}

export async function runStatusCommand(host: CliHost): Promise<CliResult> {
  const drafts = await host.runtime.listDrafts();
  const ideas = host.ideasStore ? await host.ideasStore.list() : [];
  const schedule = host.scheduleStore ? await host.scheduleStore.list() : [];
  const styleText = (await host.storage.readText(styleKeyOf(host))) ?? "";
  const llmState = host.llm ? await host.llm.listProviders() : null;
  const activeProvider =
    llmState?.providers.find((provider) => provider.id === llmState.activeId) ?? null;

  let goalsToday: { todayWords: number; dailyTarget: number; streakDays: number } | null = null;
  if (host.writingGoals) {
    const wordCounts: Record<string, number> = {};
    const titles: Record<string, string> = {};
    for (const draft of drafts) {
      wordCounts[draft.id] = countWords(draft.markdown);
      titles[draft.id] = draft.title;
    }
    const summary = await host.writingGoals.summary(wordCounts, titles);
    goalsToday = {
      todayWords: summary.todayWords,
      dailyTarget: summary.dailyTarget,
      streakDays: summary.streak,
    };
  }

  return cliOk("status", {
    draftsCount: drafts.length,
    ideasCount: ideas.length,
    scheduleCount: schedule.length,
    styleConfigured: styleText.trim().length > 0,
    mcpServersCount: host.mcp ? host.mcp.listServers().length : 0,
    activeLlm: activeProvider
      ? {
          id: activeProvider.id,
          name: activeProvider.name,
          model: activeProvider.model,
          baseUrl: activeProvider.baseUrl,
        }
      : null,
    goalsToday,
    draftFirstPolicy: "enforced",
  });
}

export async function runDraftCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `draft ${sub}`;
  if (sub === "publish" || sub === "auto-publish") {
    return cliErr(
      command,
      "DRAFT_FIRST_VIOLATION",
      "MediaDesk 严格遵循 Draft-First 原则：禁止通过 CLI 或 AI 自动公开发布，仅允许编辑本地草稿或人工确认推送至平台草稿箱。",
    );
  }
  if (sub === "list") {
    const limit = Math.min(100, Math.max(1, Math.floor(flagNumber(args.flags, "limit") ?? 20)));
    const drafts = await host.runtime.listDrafts();
    return cliOk(command, {
      total: drafts.length,
      drafts: drafts.slice(0, limit).map((draft) => ({
        id: draft.id,
        title: draft.title,
        status: draft.status,
        words: countWords(draft.markdown),
        updatedAt: draft.updatedAt,
      })),
    });
  }
  if (sub === "get") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供草稿 ID：mediadesk draft get <id>");
    const draft = await host.runtime.getDraft(id);
    return cliOk(command, { ...draft, words: countWords(draft.markdown) });
  }
  if (sub === "create") {
    const title = flagString(args.flags, "title", "t");
    const markdown = flagString(args.flags, "markdown", "content", "body", "m") ?? "";
    const created = await host.runtime.createDraft({
      ...(title !== undefined ? { title } : {}),
      markdown,
    });
    return cliOk(command, created, {
      message: `已创建草稿「${created.title}」(${created.id})`,
      mutated: true,
    });
  }
  if (sub === "update") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供草稿 ID：mediadesk draft update <id> --title ... --markdown ...");
    const title = flagString(args.flags, "title", "t");
    const markdown = flagString(args.flags, "markdown", "content", "body", "m");
    if (title === undefined && markdown === undefined) {
      return cliErr(command, "INVALID_ARGS", "请至少指定 --title 或 --markdown");
    }
    const updated = await host.runtime.saveDraft(id, {
      ...(title !== undefined ? { title } : {}),
      ...(markdown !== undefined ? { markdown } : {}),
    });
    return cliOk(command, updated, {
      message: `已更新草稿「${updated.title}」(${updated.id})`,
      mutated: true,
    });
  }
  if (sub === "delete") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供草稿 ID：mediadesk draft delete <id>");
    const drafts = await host.runtime.listDrafts();
    const next = drafts.filter((draft) => draft.id !== id);
    if (next.length === drafts.length) {
      return cliErr(command, "NOT_FOUND", `未找到草稿：${id}`);
    }
    await host.storage.writeJson(DRAFTS_KEY, next);
    return cliOk(command, { id, deleted: true, remaining: next.length }, {
      message: `已删除草稿 ${id}`,
      mutated: true,
    });
  }
  if (sub === "search") {
    const query = args.positionals[2] ?? flagString(args.flags, "query", "q");
    if (!query) return cliErr(command, "INVALID_ARGS", "请提供搜索关键词：mediadesk draft search <query>");
    const limit = Math.min(50, Math.max(1, Math.floor(flagNumber(args.flags, "limit") ?? 10)));
    const summaries = (await host.runtime.listDrafts()).map((draft) => ({
      id: draft.id,
      title: draft.title,
      status: draft.status,
      updatedAt: draft.updatedAt,
    }));
    const matches = await searchDraftsInStorage(host.storage, summaries, query, limit);
    return cliOk(command, { query, matches });
  }
  if (sub === "check") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供草稿 ID：mediadesk draft check <id>");
    const draft = await host.runtime.getDraft(id);
    const report = runStyleCheck(draft.markdown);
    return cliOk(command, { draftId: draft.id, title: draft.title, ...report });
  }
  if (sub === "guardrail") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    const platform = flagString(args.flags, "platform", "p") ?? "wechat-mp";
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供草稿 ID：mediadesk draft guardrail <id> --platform wechat-mp");
    if (!isDraftTarget(platform)) {
      return cliErr(command, "INVALID_ARGS", `不支持的平台：${platform}`);
    }
    const draft = await host.runtime.getDraft(id);
    const report = runGuardrail({ title: draft.title, markdown: draft.markdown, platform });
    return cliOk(command, { draftId: draft.id, ...report });
  }
  if (sub === "title-score") {
    const title = args.positionals.slice(2).join(" ").trim() || flagString(args.flags, "title");
    if (!title) return cliErr(command, "INVALID_ARGS", "请提供标题文本：mediadesk draft title-score \"你的标题\"");
    return cliOk(command, analyzeTitle(title));
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 draft 子命令：${sub || "(空)"}`);
}

export async function runIdeaCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `idea ${sub}`;
  if (!host.ideasStore) {
    return cliErr(command, "UNAVAILABLE", "灵感收件箱未初始化。");
  }
  if (sub === "list") {
    const tag = flagString(args.flags, "tag");
    const status = flagString(args.flags, "status");
    const ideas = await host.ideasStore.list({
      ...(tag ? { tag } : {}),
      ...(status === "inbox" || status === "draft" || status === "scheduled"
        ? { status }
        : {}),
    });
    return cliOk(command, { total: ideas.length, ideas });
  }
  if (sub === "add") {
    const title = flagString(args.flags, "title", "t") ?? args.positionals.slice(2).join(" ").trim();
    if (!title) return cliErr(command, "INVALID_ARGS", "请提供灵感标题：mediadesk idea add --title \"...\"");
    const note = flagString(args.flags, "note", "n") ?? "";
    const tags = flagList(args.flags, "tags");
    const created = await host.ideasStore.create({ title, note, tags });
    return cliOk(command, created, {
      message: `已记录灵感「${created.idea.title}」(${created.idea.id})`,
      mutated: true,
    });
  }
  if (sub === "convert") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供灵感 ID：mediadesk idea convert <id>");
    const result = await host.ideasStore.convertToDraft(id);
    return cliOk(command, result, {
      message: `已将灵感 ${id} 转为草稿 ${result.draftId}`,
      mutated: true,
    });
  }
  if (sub === "schedule") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    const platform = flagString(args.flags, "platform", "p") ?? "wechat-mp";
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供灵感 ID：mediadesk idea schedule <id> --platform wechat-mp");
    if (!isDraftTarget(platform)) return cliErr(command, "INVALID_ARGS", `不支持的平台：${platform}`);
    const result = await host.ideasStore.scheduleIdea(id, platform);
    return cliOk(command, result, {
      message: `已将灵感 ${id} 排入 ${platform} 队列`,
      mutated: true,
    });
  }
  if (sub === "delete") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "请提供灵感 ID：mediadesk idea delete <id>");
    const result = await host.ideasStore.remove(id);
    return cliOk(command, result, {
      message: result.removed ? `已删除灵感 ${id}` : `未找到灵感 ${id}`,
      mutated: result.removed,
    });
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 idea 子命令：${sub || "(空)"}`);
}

export async function runStyleCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `style ${sub}`;
  if (sub === "get") {
    const content = (await host.storage.readText(styleKeyOf(host))) ?? "";
    return cliOk(command, { content, length: content.length });
  }
  if (sub === "set") {
    const content = flagString(args.flags, "content", "text") ?? args.positionals.slice(2).join(" ");
    if (content === undefined || content.trim().length === 0) {
      return cliErr(command, "INVALID_ARGS", "请提供文风指南内容：mediadesk style set --content \"...\"");
    }
    await host.storage.writeText(styleKeyOf(host), content);
    return cliOk(command, { length: content.length }, {
      message: "已更新 STYLE.md 个人文风指南。",
      mutated: true,
    });
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 style 子命令：${sub || "(空)"}`);
}
