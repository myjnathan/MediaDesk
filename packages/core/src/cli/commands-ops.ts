import { countWords } from "../goals/index.ts";
import type { PiApiFormat } from "../llm/index.ts";
import { isDraftTarget } from "../studio/draft-first.ts";
import { flagBool, flagNumber, flagString } from "./argv.ts";
import { cliErr, cliOk, type CliHost, type CliResult, type ParsedCliArgs } from "./types.ts";

const VALID_API_FORMATS = new Set<PiApiFormat>([
  "openai-completions",
  "anthropic-messages",
  "google-generative-ai",
]);

export async function runScheduleCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `schedule ${sub}`;
  if (!host.scheduleStore) {
    return cliErr(command, "UNAVAILABLE", "排期存储未初始化。");
  }
  if (sub === "list") {
    const statusFilter = flagString(args.flags, "status");
    const items = await host.scheduleStore.list();
    const filtered = statusFilter ? items.filter((item) => item.status === statusFilter) : items;
    return cliOk(command, { total: filtered.length, items: filtered });
  }
  if (sub === "create") {
    const draftId = flagString(args.flags, "draft", "draft-id");
    const platform = flagString(args.flags, "platform", "p") ?? "wechat-mp";
    const plannedAt = flagString(args.flags, "at", "planned-at");
    if (!draftId) {
      return cliErr(command, "INVALID_ARGS", "请指定草稿：mediadesk schedule create --draft <id> --platform wechat-mp --at <ISO时间>");
    }
    if (!isDraftTarget(platform)) {
      return cliErr(command, "INVALID_ARGS", `不支持的平台：${platform}`);
    }
    const item = await host.scheduleStore.create({
      draftId,
      platform,
      ...(plannedAt ? { plannedAt } : {}),
    });
    return cliOk(command, item, {
      message: `已创建排期项 ${item.id}（${platform}）`,
      mutated: true,
    });
  }
  if (sub === "reschedule") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    const plannedAt = flagString(args.flags, "at", "planned-at");
    if (!id || !plannedAt) {
      return cliErr(command, "INVALID_ARGS", "用法：mediadesk schedule reschedule <id> --at <ISO时间>");
    }
    const item = await host.scheduleStore.reschedule(id, plannedAt);
    return cliOk(command, item, { message: `已改期 ${item.id} 至 ${plannedAt}`, mutated: true });
  }
  if (sub === "complete") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "用法：mediadesk schedule complete <id>");
    const item = await host.scheduleStore.complete(id);
    return cliOk(command, item, { message: `已标记排期 ${item.id} 为完成`, mutated: true });
  }
  if (sub === "next-slot") {
    if (!host.scheduleQueue) return cliErr(command, "UNAVAILABLE", "排期队列未初始化。");
    const platform = flagString(args.flags, "platform", "p") ?? "wechat-mp";
    if (!isDraftTarget(platform)) return cliErr(command, "INVALID_ARGS", `不支持的平台：${platform}`);
    const count = Math.min(10, Math.max(1, Math.floor(flagNumber(args.flags, "count") ?? 3)));
    const slots = await host.scheduleQueue.preview(platform, count);
    return cliOk(command, { platform, slots });
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 schedule 子命令：${sub || "(空)"}`);
}

export async function runGoalsCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `goals ${sub}`;
  if (!host.writingGoals) return cliErr(command, "UNAVAILABLE", "写作目标存储未初始化。");

  if (sub === "summary") {
    const drafts = await host.runtime.listDrafts();
    const wordCounts: Record<string, number> = {};
    const titles: Record<string, string> = {};
    for (const draft of drafts) {
      wordCounts[draft.id] = countWords(draft.markdown);
      titles[draft.id] = draft.title;
    }
    const summary = await host.writingGoals.summary(wordCounts, titles);
    return cliOk(command, summary);
  }
  if (sub === "set-target") {
    const words = flagNumber(args.flags, "words", "target");
    if (words === undefined || !Number.isInteger(words) || words < 0) {
      return cliErr(command, "INVALID_ARGS", "用法：mediadesk goals set-target --words <非负整数>");
    }
    await host.writingGoals.setDailyTarget(words);
    return cliOk(command, { dailyTarget: words }, {
      message: `已将每日写作目标设为 ${words} 字。`,
      mutated: true,
    });
  }
  if (sub === "set-deadline") {
    const draftId = flagString(args.flags, "draft", "draft-id");
    const deadline = flagString(args.flags, "due", "deadline");
    const targetWords = flagNumber(args.flags, "words", "target");
    if (!draftId || !deadline || targetWords === undefined) {
      return cliErr(
        command,
        "INVALID_ARGS",
        "用法：mediadesk goals set-deadline --draft <id> --due <YYYY-MM-DD> --words <目标字数>",
      );
    }
    const draft = await host.runtime.getDraft(draftId);
    await host.writingGoals.setDeadline({
      draftId,
      deadline,
      targetWords: Math.floor(targetWords),
      currentWords: countWords(draft.markdown),
    });
    return cliOk(command, { draftId, deadline, targetWords: Math.floor(targetWords) }, {
      message: `已为草稿「${draft.title}」设定截止日期 ${deadline}`,
      mutated: true,
    });
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 goals 子命令：${sub || "(空)"}`);
}

export async function runLlmCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `llm ${sub}`;
  if (!host.llm) return cliErr(command, "UNAVAILABLE", "LLM 供应商管理未初始化。");

  if (sub === "list") {
    const state = await host.llm.listProviders();
    return cliOk(command, state);
  }
  if (sub === "presets") {
    const presets = host.llm.listPresets().map((preset) => ({
      id: preset.id,
      name: preset.name,
      category: preset.category,
      apiFormat: preset.apiFormat,
      baseUrl: preset.baseUrl,
      defaultModel: preset.defaultModel,
    }));
    return cliOk(command, { total: presets.length, presets });
  }
  if (sub === "add") {
    const name = flagString(args.flags, "name");
    const model = flagString(args.flags, "model");
    const presetId = flagString(args.flags, "preset");
    const baseUrl = flagString(args.flags, "base-url");
    const apiKey = flagString(args.flags, "api-key");
    const rawFormat = flagString(args.flags, "format");
    const temperature = flagNumber(args.flags, "temperature");
    const activate = flagBool(args.flags, "activate") ?? false;
    const preset = presetId
      ? host.llm.listPresets().find((item) => item.id === presetId)
      : undefined;
    const resolvedName = name ?? preset?.name ?? "";
    const resolvedModel = model ?? preset?.defaultModel ?? "";
    const resolvedBaseUrl = baseUrl ?? preset?.baseUrl ?? "";
    if (!resolvedName) {
      return cliErr(command, "INVALID_ARGS", "用法：mediadesk llm add --name \"DeepSeek\" --model deepseek-chat [--preset deepseek] [--base-url ...] [--api-key ...] [--activate]");
    }
    const apiFormat =
      rawFormat && VALID_API_FORMATS.has(rawFormat as PiApiFormat)
        ? (rawFormat as PiApiFormat)
        : preset?.apiFormat;
    const saved = await host.llm.saveProvider({
      name: resolvedName,
      model: resolvedModel,
      baseUrl: resolvedBaseUrl,
      ...(presetId ? { presetId } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...(apiFormat ? { apiFormat } : {}),
      ...(temperature !== undefined ? { temperature } : {}),
      activate,
    });
    return cliOk(command, saved.provider, {
      message: `已保存 LLM 供应商「${saved.provider.name}」(${saved.provider.id})${activate ? " 并设为当前激活" : ""}`,
      mutated: true,
    });
  }
  if (sub === "activate") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "用法：mediadesk llm activate <providerId>");
    const state = await host.llm.activateProvider(id);
    if (!state) return cliErr(command, "NOT_FOUND", `未找到 LLM 供应商：${id}`);
    return cliOk(command, { activeId: state.activeId, providersCount: state.providers.length }, {
      message: `已切换当前激活的 LLM 供应商为 ${id}`,
      mutated: true,
    });
  }
  if (sub === "delete") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "用法：mediadesk llm delete <providerId>");
    const state = await host.llm.deleteProvider(id);
    if (!state) return cliErr(command, "NOT_FOUND", `未找到 LLM 供应商：${id}`);
    return cliOk(command, { activeId: state.activeId, remaining: state.providers.length }, {
      message: `已删除 LLM 供应商 ${id}`,
      mutated: true,
    });
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 llm 子命令：${sub || "(空)"}`);
}

export async function runMcpCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `mcp ${sub}`;
  if (!host.mcp) return cliErr(command, "UNAVAILABLE", "MCP 管理器未初始化。");
  if (sub === "list") {
    const servers = host.mcp.listServers();
    return cliOk(command, { total: servers.length, servers });
  }
  if (sub === "remove") {
    const id = args.positionals[2] ?? flagString(args.flags, "id");
    if (!id) return cliErr(command, "INVALID_ARGS", "用法：mediadesk mcp remove <serverId>");
    const removed = await host.mcp.removeServer(id);
    return cliOk(command, { id, removed }, {
      message: removed ? `已移除 MCP 来源 ${id}` : `未找到 MCP 来源 ${id}`,
      mutated: removed,
    });
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 mcp 子命令：${sub || "(空)"}`);
}

export async function runRemoteCommand(
  sub: string,
  args: ParsedCliArgs,
  host: CliHost,
): Promise<CliResult> {
  const command = `remote ${sub}`;
  if (!host.remote) return cliErr(command, "UNAVAILABLE", "TailRemote 远程桌面未初始化。");
  if (sub === "status") {
    const status = await host.remote.getStatus();
    return cliOk(command, status);
  }
  if (sub === "set-direct") {
    const enabled = flagBool(args.flags, "enabled");
    if (enabled === undefined) {
      return cliErr(command, "INVALID_ARGS", "用法：mediadesk remote set-direct --enabled true|false");
    }
    const result = await host.remote.setDirect(enabled);
    return cliOk(command, result, {
      message: `TailRemote 局域网直连已${enabled ? "开启" : "关闭"}`,
      mutated: true,
    });
  }
  if (sub === "set-display") {
    const width = flagNumber(args.flags, "width");
    const height = flagNumber(args.flags, "height");
    const hidpi = flagBool(args.flags, "hidpi");
    if (!width || !height) {
      return cliErr(command, "INVALID_ARGS", "用法：mediadesk remote set-display --width 1920 --height 1080 [--hidpi true]");
    }
    const result = await host.remote.setDisplay(Math.floor(width), Math.floor(height), hidpi);
    return cliOk(command, result, {
      message: `已更新 TailRemote 虚拟显示器分辨率为 ${Math.floor(width)}x${Math.floor(height)}`,
      mutated: true,
    });
  }
  return cliErr(command, "UNKNOWN_SUBCOMMAND", `未知 remote 子命令：${sub || "(空)"}`);
}
