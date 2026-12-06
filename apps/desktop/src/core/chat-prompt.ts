import type { LlmChatMessage } from "./briefing-engine.ts";

const STYLE_LIMIT = 4000;
const BRIEFING_LIMIT = 2;
const BRIEFING_SUMMARY_LIMIT = 2000;
const SNAPSHOT_LIMIT = 5;
const DRAFT_LIMIT = 10;
const HISTORY_TURN_LIMIT = 12;
const HISTORY_CHAR_LIMIT = 4000;
const CHAT_SYSTEM_PROMPT = "你是 CreatorHub 的创作者运营助手，请用简体中文回复。";

export interface ChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

function normalizeChatHistory(
  history: readonly ChatHistoryTurn[] | undefined,
): ChatHistoryTurn[] {
  const turns: ChatHistoryTurn[] = [];
  for (const turn of history ?? []) {
    if (!turn || (turn.role !== "user" && turn.role !== "assistant")) continue;
    if (typeof turn.content !== "string" || turn.content.trim().length === 0) continue;
    turns.push({ role: turn.role, content: truncate(turn.content, HISTORY_CHAR_LIMIT) });
  }
  return turns.length > HISTORY_TURN_LIMIT
    ? turns.slice(turns.length - HISTORY_TURN_LIMIT)
    : turns;
}

export interface ChatPromptInput {
  styleMarkdown?: string;
  briefings?: Array<{ summary: string; generatedAt: string }>;
  snapshots?: Array<{
    platform: string;
    accountName: string;
    followers: number;
    viewsLast7d: number;
  }>;
  drafts?: Array<{ title: string; updatedAt?: string }>;
  message: string;
}

export interface ChatMessagesInput extends ChatPromptInput {
  history?: readonly ChatHistoryTurn[];
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? value.slice(0, limit) : value;
}

function buildStyleSection(styleMarkdown: string | undefined): string[] {
  const trimmed = styleMarkdown?.trim() ?? "";
  if (trimmed.length === 0) return ["(未提供 STYLE.md)"];
  return [truncate(trimmed, STYLE_LIMIT)];
}

function buildBriefingSection(
  briefings: ChatPromptInput["briefings"],
): string[] {
  const rows = [...(briefings ?? [])]
    .map((entry) => ({
      summary: truncate(entry.summary.trim(), BRIEFING_SUMMARY_LIMIT),
      generatedAt: entry.generatedAt,
    }))
    .filter((entry) => entry.summary.length > 0)
    .sort((a, b) => {
      if (a.generatedAt !== b.generatedAt) return a.generatedAt < b.generatedAt ? 1 : -1;
      return a.summary < b.summary ? -1 : a.summary > b.summary ? 1 : 0;
    })
    .slice(0, BRIEFING_LIMIT);
  if (rows.length === 0) return ["(暂无简报)"];
  return rows.map(
    (entry, index) => `${index + 1}. [${entry.generatedAt}] ${entry.summary}`,
  );
}

function buildSnapshotSection(
  snapshots: ChatPromptInput["snapshots"],
): string[] {
  const rows = [...(snapshots ?? [])]
    .map((entry) => ({
      platform: entry.platform,
      accountName: entry.accountName,
      followers: entry.followers,
      viewsLast7d: entry.viewsLast7d,
    }))
    .sort((a, b) => {
      const platform = a.platform.localeCompare(b.platform);
      if (platform !== 0) return platform;
      return a.accountName.localeCompare(b.accountName);
    })
    .slice(0, SNAPSHOT_LIMIT);
  if (rows.length === 0) return ["(暂无账号快照)"];
  return rows.map(
    (entry, index) =>
      `${index + 1}. ${entry.platform} | 账号: ${entry.accountName} | 粉丝: ${entry.followers} | 近7日浏览: ${entry.viewsLast7d}`,
  );
}

function buildDraftSection(drafts: ChatPromptInput["drafts"]): string[] {
  const titles = [...(drafts ?? [])]
    .map((entry) => entry.title.trim())
    .filter((title) => title.length > 0)
    .sort((a, b) => a.localeCompare(b))
    .slice(0, DRAFT_LIMIT);
  if (titles.length === 0) return ["(暂无草稿)"];
  return titles.map((title, index) => `${index + 1}. ${title}`);
}

function buildContextLines(input: Omit<ChatPromptInput, "message">): string[] {
  return [
    CHAT_SYSTEM_PROMPT,
    "请结合下面的账号风格、近期简报、账号快照与草稿上下文，回答用户的问题；信息不足时要明确说明。",
    "## STYLE.md",
    ...buildStyleSection(input.styleMarkdown),
    "## 最近简报",
    ...buildBriefingSection(input.briefings),
    "## 账号快照",
    ...buildSnapshotSection(input.snapshots),
    "## 草稿标题",
    ...buildDraftSection(input.drafts),
  ];
}

export function buildChatPrompt(input: ChatPromptInput): string {
  return [...buildContextLines(input), "## 用户消息", input.message].join("\n");
}

export function buildChatMessages(input: ChatMessagesInput): LlmChatMessage[] {
  return [
    { role: "system", content: CHAT_SYSTEM_PROMPT },
    { role: "user", content: buildContextLines(input).slice(1).join("\n") },
    ...normalizeChatHistory(input.history).map((turn) => ({
      role: turn.role,
      content: turn.content,
    })),
    { role: "user", content: input.message },
  ];
}
