import { StudioError } from "./draft-first.ts";
import { createUndoStack, type UndoStack } from "./undo-stack.ts";

export interface EditSessionStatus {
  content: string;
  canUndo: boolean;
  canRedo: boolean;
}

export interface EditSessionStoreOptions {
  limit?: number;
  maxSessions?: number;
}

export interface EditSessionStore {
  ensure(draftId: string, markdown: string): EditSessionStatus;
  apply(draftId: string, markdown: string): EditSessionStatus;
  undo(draftId: string): EditSessionStatus;
  redo(draftId: string): EditSessionStatus;
  status(draftId: string): EditSessionStatus;
  drop(draftId: string): void;
}

interface Session {
  stack: UndoStack<string>;
  lastUsed: number;
}

const MAX_STYLE_CHARS = 8000;
const MAX_DRAFT_CHARS = 20000;
const MAX_SELECTION_CHARS = 4000;
const MAX_MESSAGE_CHARS = 2000;
const MAX_HISTORY_TURNS = 12;
const MAX_HISTORY_TURN_CHARS = 4000;
const EDIT_SYSTEM_PROMPT =
  "你是 CreatorHub 的专业中文改稿助手。请理解多轮对话上下文，按最新要求改写草稿。" +
  "只输出改写后的完整 Markdown 正文，不要解释、不要代码围栏、不要前后缀。";

function capChars(text: string, limit: number): string {
  const chars = [...text];
  return chars.length > limit ? chars.slice(0, limit).join("") : text;
}

export function createEditSessionStore(options: EditSessionStoreOptions = {}): EditSessionStore {
  const limit = Math.max(1, Math.floor(options.limit ?? 100));
  const maxSessions = Math.max(1, Math.floor(options.maxSessions ?? 20));
  const sessions = new Map<string, Session>();
  let clock = 0;

  const statusOf = (session: Session): EditSessionStatus => ({
    content: session.stack.current ?? "",
    canUndo: session.stack.canUndo,
    canRedo: session.stack.canRedo,
  });

  const requireSession = (draftId: string): Session => {
    const session = sessions.get(draftId);
    if (!session) {
      throw new StudioError("edit_context_missing", `no edit session for draft ${draftId}`);
    }
    session.lastUsed = ++clock;
    return session;
  };

  const evictIfNeeded = (): void => {
    if (sessions.size < maxSessions) return;
    let oldestId: string | null = null;
    let oldest = Number.POSITIVE_INFINITY;
    for (const [id, session] of sessions) {
      if (session.lastUsed < oldest) {
        oldest = session.lastUsed;
        oldestId = id;
      }
    }
    if (oldestId !== null) sessions.delete(oldestId);
  };

  return {
    ensure(draftId: string, markdown: string): EditSessionStatus {
      const existing = sessions.get(draftId);
      if (existing) {
        existing.lastUsed = ++clock;
        return statusOf(existing);
      }
      evictIfNeeded();
      const stack = createUndoStack<string>({ limit });
      stack.push(markdown);
      const session: Session = { stack, lastUsed: ++clock };
      sessions.set(draftId, session);
      return statusOf(session);
    },
    apply(draftId: string, markdown: string): EditSessionStatus {
      const session = requireSession(draftId);
      session.stack.push(markdown);
      return statusOf(session);
    },
    undo(draftId: string): EditSessionStatus {
      const session = requireSession(draftId);
      session.stack.undo();
      return statusOf(session);
    },
    redo(draftId: string): EditSessionStatus {
      const session = requireSession(draftId);
      session.stack.redo();
      return statusOf(session);
    },
    status(draftId: string): EditSessionStatus {
      return statusOf(requireSession(draftId));
    },
    drop(draftId: string): void {
      sessions.delete(draftId);
    },
  };
}

export function buildStyleSection(styleMarkdown: string, maxChars: number = MAX_STYLE_CHARS): string {
  if (styleMarkdown.trim().length === 0) return "";
  const chars = [...styleMarkdown];
  if (chars.length <= maxChars) return styleMarkdown;
  return `${chars.slice(0, maxChars).join("")}\n…`;
}

export interface EditHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

export interface EditChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export function normalizeEditHistory(
  history: readonly EditHistoryTurn[] | undefined,
): EditHistoryTurn[] {
  const turns: EditHistoryTurn[] = [];
  for (const turn of history ?? []) {
    if (!turn || (turn.role !== "user" && turn.role !== "assistant")) continue;
    if (typeof turn.content !== "string" || turn.content.trim().length === 0) continue;
    turns.push({ role: turn.role, content: capChars(turn.content, MAX_HISTORY_TURN_CHARS) });
  }
  return turns.length > MAX_HISTORY_TURNS ? turns.slice(turns.length - MAX_HISTORY_TURNS) : turns;
}

function historySection(history: EditHistoryTurn[]): string {
  return history
    .map((turn) => `${turn.role === "user" ? "用户" : "助手"}：${turn.content}`)
    .join("\n");
}

export interface EditPromptInput {
  styleMarkdown: string;
  draftMarkdown: string;
  message: string;
  selection?: string;
  history?: readonly EditHistoryTurn[];
}

export function buildEditPrompt(input: EditPromptInput): string {
  const sections: string[] = [];
  const style = buildStyleSection(input.styleMarkdown);
  if (style.length > 0) sections.push(`【个人风格】\n${style}`);
  sections.push(`【当前草稿】\n${capChars(input.draftMarkdown, MAX_DRAFT_CHARS)}`);
  if (input.selection !== undefined && input.selection.trim().length > 0) {
    sections.push(`【选段】\n${capChars(input.selection, MAX_SELECTION_CHARS)}`);
  }
  const history = normalizeEditHistory(input.history);
  if (history.length > 0) sections.push(`【对话历史】\n${historySection(history)}`);
  sections.push(`【修改要求】\n${capChars(input.message, MAX_MESSAGE_CHARS)}`);
  return sections.join("\n\n");
}

export function buildEditMessages(input: EditPromptInput): EditChatMessage[] {
  const sections: string[] = [];
  const style = buildStyleSection(input.styleMarkdown);
  if (style.length > 0) sections.push(`【个人风格】\n${style}`);
  sections.push(`【当前草稿】\n${capChars(input.draftMarkdown, MAX_DRAFT_CHARS)}`);
  if (input.selection !== undefined && input.selection.trim().length > 0) {
    sections.push(`【选段】\n${capChars(input.selection, MAX_SELECTION_CHARS)}`);
  }
  sections.push("请先阅读以上草稿与写作风格，后续对话将给出逐轮修改要求。");
  return [
    { role: "system", content: EDIT_SYSTEM_PROMPT },
    { role: "user", content: sections.join("\n\n") },
    ...normalizeEditHistory(input.history),
    { role: "user", content: capChars(input.message, MAX_MESSAGE_CHARS) },
  ];
}
