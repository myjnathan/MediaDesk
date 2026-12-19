import { parseCliArgs, tokenizeCliCommand } from "./argv.ts";
import {
  runGoalsCommand,
  runLlmCommand,
  runMcpCommand,
  runRemoteCommand,
  runScheduleCommand,
} from "./commands-ops.ts";
import {
  runDraftCommand,
  runIdeaCommand,
  runStatusCommand,
  runStyleCommand,
} from "./commands-workspace.ts";
import { runProfileCommand } from "./commands-profile.ts";
import { runMediaCommand } from "./commands-media.ts";
import { runDoctorCommand } from "./commands-doctor.ts";
import { cliErr, cliOk, type CliHost, type CliResult } from "./types.ts";

export const MEDIADESK_CLI_HELP = [
  "MediaDesk CLI — 创作者工作台命令行接口（严格遵循 Draft-First，禁止自动公开发布）",
  "",
  "核心命令：",
  "  mediadesk status                                        查看工作台总览",
  "  mediadesk draft list [--limit 20]                       列出草稿",
  "  mediadesk draft get <id>                                读取草稿全文",
  "  mediadesk draft create --title \"...\" [--markdown \"...\"] 新建本地草稿",
  "  mediadesk draft update <id> [--title ...] [--markdown]  更新本地草稿",
  "  mediadesk draft delete <id>                             删除本地草稿",
  "  mediadesk draft search <query> [--limit 10]             全文检索草稿",
  "  mediadesk draft check <id>                              文风与可读性体检",
  "  mediadesk draft guardrail <id> [--platform wechat-mp]   平台合规预检",
  "  mediadesk draft title-score \"<标题>\"                    标题吸引力评分",
  "  mediadesk idea list [--status inbox] [--tag \"...\"]      查看灵感收件箱",
  "  mediadesk idea add --title \"...\" [--note] [--tags a,b]  快速记录灵感",
  "  mediadesk idea convert <id>                             灵感转为草稿",
  "  mediadesk idea schedule <id> --platform wechat-mp       灵感排入发布队列",
  "  mediadesk idea delete <id>                              删除灵感",
  "  mediadesk schedule list [--status scheduled]            查看内容排期",
  "  mediadesk schedule create --draft <id> --platform <p> --at <ISO>",
  "  mediadesk schedule reschedule <id> --at <ISO>           修改排期时间",
  "  mediadesk schedule complete <id>                        标记排期完成",
  "  mediadesk schedule next-slot --platform <p> [--count 3] 推荐下一空档",
  "  mediadesk goals summary                                 查看今日字数与目标",
  "  mediadesk goals set-target --words <N>                  设置每日字数目标",
  "  mediadesk goals set-deadline --draft <id> --due YYYY-MM-DD --words <N>",
  "  mediadesk style get | set --content \"...\"               读取/更新 STYLE.md",
  "  mediadesk profile get | set | reset                     读取/更新创作者档案",
  "  mediadesk llm list | presets | add | activate | delete  管理多模型供应商",
  "  mediadesk mcp list | remove <id>                        管理 MCP 内容源",
  "  mediadesk remote status | set-direct | set-display      控制 TailRemote 远程桌面",
  "  mediadesk media stats | prune [--days 7] [--keep 20]    非破坏性清理临时预览图（保留文本索引）",
  "  mediadesk doctor                                        一键诊断环境、模型与档案健康度",
].join("\n");

export async function runMediaDeskCli(
  input: string | readonly string[],
  host: CliHost,
): Promise<CliResult> {
  const argv = typeof input === "string" ? tokenizeCliCommand(input) : [...input];
  const parsed = parseCliArgs(argv);
  const domain = (parsed.positionals[0] ?? "").trim().toLowerCase();
  const sub = (parsed.positionals[1] ?? "").trim().toLowerCase();

  if (domain === "" || domain === "help" || parsed.flags.help === true) {
    return cliOk("help", { help: MEDIADESK_CLI_HELP }, { message: MEDIADESK_CLI_HELP });
  }

  if (domain === "publish" || domain === "auto-publish") {
    return cliErr(
      domain,
      "DRAFT_FIRST_VIOLATION",
      "MediaDesk 严格遵循 Draft-First 原则：禁止通过 CLI 或 AI 自动公开发布内容。",
    );
  }

  try {
    switch (domain) {
      case "status":
        return await runStatusCommand(host);
      case "draft":
      case "drafts":
        return await runDraftCommand(sub, parsed, host);
      case "idea":
      case "ideas":
        return await runIdeaCommand(sub, parsed, host);
      case "style":
        return await runStyleCommand(sub, parsed, host);
      case "profile":
        return await runProfileCommand(sub, parsed, host);
      case "schedule":
        return await runScheduleCommand(sub, parsed, host);
      case "goals":
      case "goal":
        return await runGoalsCommand(sub, parsed, host);
      case "llm":
        return await runLlmCommand(sub, parsed, host);
      case "mcp":
        return await runMcpCommand(sub, parsed, host);
      case "remote":
        return await runRemoteCommand(sub, parsed, host);
      case "media":
        return await runMediaCommand(sub, parsed, host);
      case "doctor":
        return await runDoctorCommand(host);
      default:
        return cliErr(
          domain,
          "UNKNOWN_COMMAND",
          `未知命令「${domain}」。运行 "mediadesk help" 查看完整命令列表。`,
        );
    }
  } catch (error) {
    const code =
      error instanceof Error && "code" in error && typeof (error as { code?: unknown }).code === "string"
        ? (error as { code: string }).code
        : "CLI_EXEC_ERROR";
    const message = error instanceof Error ? error.message : String(error);
    return cliErr(sub ? `${domain} ${sub}` : domain, code, message);
  }
}

export function formatCliOutput(result: CliResult, asJson: boolean): string {
  if (asJson) return JSON.stringify(result, null, 2);
  if (!result.ok) {
    return `[${result.error?.code ?? "ERROR"}] ${result.error?.message ?? "命令执行失败"}`;
  }
  if (result.command === "help" && typeof result.message === "string") {
    return result.message;
  }
  const lines: string[] = [];
  if (result.message) lines.push(result.message);
  if (result.data !== undefined) {
    lines.push(JSON.stringify(result.data, null, 2));
  }
  return lines.join("\n");
}
