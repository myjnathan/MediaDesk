// Workshop chat backed by the Pi Agent runtime. A prompt runs the multi-step
// tool loop in the main process, streams live Markdown deltas + tool chips,
// refreshes workspace stores when `mediadesk_cli` mutates local state, and
// returns optional review-only draft hunks.

import type {
  AgentProgressEvent,
  AgentPromptResponse,
} from "../../shared/ipc-agent-types.ts";
import { PI_AGENT_UI_SESSION_ID } from "../../shared/ipc-agent-types.ts";
import type { DraftCreateResponse } from "../../shared/ipc-workspace-types.ts";
import type { StudioDiffProposal } from "../../shared/ipc-studio-types.ts";
import { useShellStore } from "../app-state.ts";
import { call, errorText, isLlmConfigError } from "../ipc.ts";
import type { ChatMessage } from "../domain/chat.ts";
import { extractSuggestedTitle } from "../domain/chat-markdown.ts";
import type { DraftLike } from "../domain/editor.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useMuseStore } from "./muse-store.ts";
import { useGoalsStore } from "./goals-store.ts";
import { useIdeasStore } from "./ideas-store.ts";
import { useScheduleStore } from "./schedule-store.ts";
import { useLlmProvidersStore } from "./llm-providers-store.ts";

export interface AgentChatState {
  chatBusy: boolean;
  streamingText: string;
  activeToolName: string | null;
}

export interface AgentChatActions {
  sendAgentChat(text: string): Promise<void>;
  handleAgentProgress(event: AgentProgressEvent): void;
  saveReplyAsDraft(markdown: string): Promise<void>;
  stopChat(): Promise<void>;
  resetChat(): Promise<void>;
}

interface AgentHostState extends AgentChatState, AgentChatActions {
  selectedDraftId: string | null;
  pendingDiff: StudioDiffProposal | null;
  acceptedHunks: Record<string, boolean>;
  chooseDraft(draft: DraftLike): void;
}

type AgentSet = (
  partial: Partial<AgentHostState> | ((state: AgentHostState) => Partial<AgentHostState>),
) => void;

let chatEpoch = 0;

const MISSING_AI_MODEL_GUIDANCE =
  "尚未配置 AI 模型密钥。先在「账号 → AI 模型」接入 DeepSeek / OpenAI / Claude 等密钥，即可开启智能对话、改稿与 CLI 自动化。";

export function errorChatMessage(error: unknown): ChatMessage {
  if (isLlmConfigError(error)) {
    return {
      role: "assistant",
      text: MISSING_AI_MODEL_GUIDANCE,
      tone: "error",
      action: { label: "前往配置 AI 模型", kind: "open-ai-config" },
    };
  }
  return { role: "assistant", text: errorText(error), tone: "error" };
}

function fallbackReply(response: AgentPromptResponse): string {
  if (response.stopReason === "aborted") return "已停止生成。";
  if (response.errorMessage) return response.errorMessage;
  return "Pi 助手未返回内容，请重试。";
}

async function syncAfterCliMutation(): Promise<void> {
  await Promise.allSettled([
    useWorkspaceStore.getState().refreshSnapshot(),
    useIdeasStore.getState().load(),
    useGoalsStore.getState().loadSummary(),
    useScheduleStore.getState().loadSchedule(),
    useLlmProvidersStore.getState().loadProviders(),
  ]);
}

export function isCliPrompt(text: string): boolean {
  const lower = text.trim().toLowerCase();
  return lower.startsWith("/cli") || lower.startsWith("mediadesk ");
}

export function createAgentActions<S extends AgentHostState>(
  set: AgentSet,
  get: () => S,
): AgentChatActions {
  return {
    handleAgentProgress(event) {
      if (event.sessionId !== PI_AGENT_UI_SESSION_ID || !get().chatBusy) return;
      if (event.kind === "tool") {
        set({ activeToolName: event.toolName ?? "tool" });
        return;
      }
      if (event.kind === "stream" && typeof event.delta === "string" && event.delta.length > 0) {
        set((state) => ({
          activeToolName: null,
          streamingText: `${state.streamingText}${event.delta}`,
        }));
      }
    },

    async sendAgentChat(text) {
      const trimmed = text.trim();
      if (trimmed.length === 0 || get().chatBusy) return;
      const workspace = useWorkspaceStore.getState();
      const muse = useMuseStore.getState();
      const shell = useShellStore.getState();
      const epoch = chatEpoch;
      set({ chatBusy: true, streamingText: "", activeToolName: null });
      muse.dispatch({ type: "agent-prompt" });
      try {
        const response = await call<AgentPromptResponse>("agent:prompt", {
          sessionId: PI_AGENT_UI_SESSION_ID,
          message: trimmed,
          context: {
            activeTab: shell.activeTab,
            selectedDraftId: get().selectedDraftId,
          },
        });
        if (epoch !== chatEpoch) return;
        if (response.stopReason === "aborted") muse.dispatch({ type: "agent-abort" });
        else muse.dispatch({ type: "agent-complete" });
        const reply = response.reply.trim();
        const message: ChatMessage = {
          role: "assistant",
          text: reply.length > 0 ? reply : fallbackReply(response),
          ...(response.reasoning ? { reasoning: response.reasoning } : {}),
          trace: response.trace,
        };
        if (reply.length === 0 && response.stopReason === "error") message.tone = "error";
        workspace.appendChat(message);
        if (response.mutated) {
          void syncAfterCliMutation();
        }
        if (response.diff && response.diff.hunks.length > 0) {
          const accepted: Record<string, boolean> = {};
          for (const hunk of response.diff.hunks) accepted[hunk.id] = true;
          set({ pendingDiff: response.diff, acceptedHunks: accepted });
          workspace.setStatus(
            "editor-status",
            `已生成 ${response.diff.hunks.length} 处段落修改建议。`,
            "warn",
          );
        }
      } catch (error) {
        if (epoch === chatEpoch) {
          const failure = errorChatMessage(error);
          workspace.appendChat(failure);
          muse.dispatch({ type: "alert", reason: failure.text });
        }
      } finally {
        if (epoch === chatEpoch) set({ chatBusy: false, streamingText: "", activeToolName: null });
      }
    },

    async saveReplyAsDraft(markdown) {
      const workspace = useWorkspaceStore.getState();
      try {
        const title = extractSuggestedTitle(markdown);
        const created = await call<DraftCreateResponse>("drafts:create", { title, markdown });
        await workspace.refreshSnapshot();
        if (created?.draft) {
          get().chooseDraft(created.draft);
          useShellStore.getState().setActiveTab("workshop");
        }
        workspace.setStatus("chat-status", `已存为草稿「${title}」。`, "ok");
      } catch (error) {
        workspace.setStatus("chat-status", errorText(error), "error");
      }
    },

    async stopChat() {
      if (!get().chatBusy) return;
      const workspace = useWorkspaceStore.getState();
      try {
        await call("agent:abort", { sessionId: PI_AGENT_UI_SESSION_ID });
        workspace.setStatus("chat-status", "已请求停止生成。", "warn");
      } catch (error) {
        workspace.setStatus("chat-status", errorText(error), "error");
      }
    },

    async resetChat() {
      const workspace = useWorkspaceStore.getState();
      try {
        await call("agent:reset", { sessionId: PI_AGENT_UI_SESSION_ID });
        chatEpoch += 1;
        workspace.clearChat();
        set({
          chatBusy: false,
          streamingText: "",
          activeToolName: null,
          pendingDiff: null,
          acceptedHunks: {},
        });
        workspace.setStatus("chat-status", "会话已重置。", "ok");
      } catch (error) {
        workspace.setStatus("chat-status", errorText(error), "error");
      }
    },
  };
}
