// Exposes the full MediaDesk CLI surface as an in-process Pi Agent tool so the
// embedded harness can inspect, configure, and modify drafts, ideas, schedule,
// goals, STYLE.md, LLM providers, MCP sources, and TailRemote safely without
// ever invoking a shell or violating Draft-First (no public auto-publish).
//
// The unified `mediadesk_cli` tool is kept for backward compatibility; the
// read/write split lets hosts grant read-only access while blocking destructive
// commands until the user confirms.

import { Type } from "@mariozechner/pi-ai";
import type { AgentTool } from "@mariozechner/pi-agent-core";
import { runMediaDeskCli, type CliHost, type CliResult } from "../cli/index.ts";

const CliParams = Type.Object({
  command: Type.String({
    minLength: 1,
    maxLength: 8_000,
    description:
      'MediaDesk CLI command without shell operators, e.g. "status", "draft list", "idea add --title \\"选题\\"", "goals set-target --words 1500", "style set --content \\"...\\"", "llm list", "schedule next-slot --platform wechat-mp". Run "help" to list all commands.',
  }),
});

export const MEDIADESK_CLI_TOOL_NAME = "mediadesk_cli";
export const MEDIADESK_CLI_READ_TOOL_NAME = "mediadesk_cli_read";
export const MEDIADESK_CLI_WRITE_TOOL_NAME = "mediadesk_cli_write";

const READ_DOMAINS = new Set(["help", "status", "doctor"]);
const READ_SUBCOMMANDS = new Set([
  "list",
  "get",
  "show",
  "read",
  "status",
  "next-slot",
  "preview",
  "search",
  "overview",
  "presets",
  "help",
]);
const DESTRUCTIVE_SUBCOMMANDS = new Set(["delete", "remove", "reset", "revoke", "clear", "purge"]);

export type CliCommandAccessLevel = "read" | "write" | "destructive";

export interface CliCommandClassification {
  level: CliCommandAccessLevel;
  domain: string;
  subcommand: string;
}

export function classifyCliCommand(command: string): CliCommandClassification {
  const stripped = (typeof command === "string" ? command : "").trim().replace(/^mediadesk\s+/i, "");
  const tokens = stripped.split(/\s+/).filter((token) => token.length > 0);
  const domain = (tokens[0] ?? "").toLowerCase();
  const subcommand = (tokens[1] ?? "").toLowerCase();
  let level: CliCommandAccessLevel = "write";
  if (READ_DOMAINS.has(domain) || READ_SUBCOMMANDS.has(subcommand)) level = "read";
  else if (DESTRUCTIVE_SUBCOMMANDS.has(subcommand)) level = "destructive";
  if (domain === "media") level = subcommand === "stats" ? "read" : "write";
  return { level, domain, subcommand };
}

function toToolResult(result: CliResult) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(result) }],
    details: result,
  };
}

function blockedResult(command: string, code: string, message: string): CliResult {
  return { ok: false, command, error: { code, message } };
}

function stripConfirmFlag(command: string): string {
  return command
    .replace(/(^|\s)--confirm(?=\s|$)/i, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function createMediaDeskCliTool(
  host: CliHost,
): AgentTool<typeof CliParams, CliResult> {
  return {
    name: MEDIADESK_CLI_TOOL_NAME,
    label: "执行 MediaDesk CLI",
    description:
      "Execute any MediaDesk CLI command to inspect or configure drafts, ideas, schedule, writing goals, STYLE.md, LLM providers, MCP sources, or TailRemote. Strictly Draft-First: public auto-publish is structurally blocked.",
    parameters: CliParams,
    execute: async (_toolCallId, args) => {
      const result = await runMediaDeskCli(args.command, host);
      return toToolResult(result);
    },
  };
}

export function createMediaDeskCliSplitTools(
  host: CliHost,
  options?: { allowDestructive?: boolean },
): [AgentTool<typeof CliParams, CliResult>, AgentTool<typeof CliParams, CliResult>] {
  const readTool: AgentTool<typeof CliParams, CliResult> = {
    name: MEDIADESK_CLI_READ_TOOL_NAME,
    label: "只读执行 MediaDesk CLI",
    description:
      "Read-only MediaDesk CLI access: status, help, doctor, list/get/show/read/search/preview/overview/presets commands. Write and destructive commands are rejected; use mediadesk_cli_write instead.",
    parameters: CliParams,
    execute: async (_toolCallId, args) => {
      if (classifyCliCommand(args.command).level !== "read") {
        return toToolResult(
          blockedResult(args.command, "READ_ONLY_TOOL", "只读工具禁止写操作，请改用 mediadesk_cli_write。"),
        );
      }
      return toToolResult(await runMediaDeskCli(args.command, host));
    },
  };

  const writeTool: AgentTool<typeof CliParams, CliResult> = {
    name: MEDIADESK_CLI_WRITE_TOOL_NAME,
    label: "执行 MediaDesk CLI 写操作",
    description:
      "Execute MediaDesk write commands (create/update/set/add/activate/configure/export ...). Destructive commands (delete/remove/reset/revoke/clear/purge) require explicit user confirmation via --confirm or allowDestructive. Strictly Draft-First.",
    parameters: CliParams,
    execute: async (_toolCallId, args) => {
      if (classifyCliCommand(args.command).level === "destructive") {
        const confirmed = options?.allowDestructive === true || /(^|\s)--confirm(?=\s|$)/i.test(args.command);
        if (!confirmed) {
          return toToolResult(
            blockedResult(
              args.command,
              "CONFIRMATION_REQUIRED",
              "高风险删除/重置操作需要用户明确确认（附加 --confirm）。",
            ),
          );
        }
        const command = stripConfirmFlag(args.command);
        return toToolResult(await runMediaDeskCli(command.length > 0 ? command : args.command, host));
      }
      return toToolResult(await runMediaDeskCli(args.command, host));
    },
  };

  return [readTool, writeTool];
}
