// Workshop chat backed by the Pi Agent runtime. A prompt runs the multi-step
// tool loop in the main process and comes back with a compact tool trace plus
// optional review-only draft hunks; nothing is applied without the user.

import type { AgentPromptResponse } from "../../shared/ipc-agent-types.ts";
import { PI_AGENT_UI_SESSION_ID } from "../../shared/ipc-agent-types.ts";
import type { StudioDiffProposal } from "../../shared/ipc-studio-types.ts";
import { call, errorText } from "../ipc.ts";
import type { ChatMessage } from "../domain/chat.ts";
import { useWorkspaceStore } from "./workspace-store.ts";
import { useMuseStore } from "./muse-store.ts";

export interface AgentChatState {
  chatBusy: boolean;
}

export interface AgentChatActions {
  sendAgentChat(text: string): Promise<void>;
  stopChat(): Promise<void>;
  resetChat(): Promise<void>;
}

interface AgentHostState extends AgentChatState, AgentChatActions {
  pendingDiff: StudioDiffProposal | null;
  acceptedHunks: Record<string, boolean>;
}

type AgentSet = (
  partial: Partial<AgentHostState> | ((state: AgentHostState) => Partial<AgentHostState>),
) => void;

let chatEpoch = 0;

function fallbackReply(response: AgentPromptResponse): string {
  if (response.stopReason === "aborted") return "已停止生成。";
  if (response.errorMessage) return response.errorMessage;
  return "Pi 助手未返回内容，请重试。";
}

export function createAgentActions<S extends AgentHostState>(
  set: AgentSet,
  get: () => S,
): AgentChatActions {
  return {
    async sendAgentChat(text) {
      const trimmed = text.trim();
      if (trimmed.length === 0 || get().chatBusy) return;
      const workspace = useWorkspaceStore.getState();
      const muse = useMuseStore.getState();
      const epoch = chatEpoch;
      set({ chatBusy: true });
      muse.dispatch({ type: "agent-prompt" });
      try {
        const response = await call<AgentPromptResponse>("agent:prompt", {
          sessionId: PI_AGENT_UI_SESSION_ID,
          message: trimmed,
        });
        if (epoch !== chatEpoch) return;
        if (response.stopReason === "aborted") muse.dispatch({ type: "agent-abort" });
        else muse.dispatch({ type: "agent-complete" });
        const reply = response.reply.trim();
        const message: ChatMessage = {
          role: "assistant",
          text: reply.length > 0 ? reply : fallbackReply(response),
          trace: response.trace,
        };
        if (reply.length === 0 && response.stopReason === "error") message.tone = "error";
        workspace.appendChat(message);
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
          workspace.appendChat({ role: "assistant", text: errorText(error), tone: "error" });
          muse.dispatch({ type: "alert", reason: errorText(error) });
        }
      } finally {
        if (epoch === chatEpoch) set({ chatBusy: false });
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
        set({ chatBusy: false, pendingDiff: null, acceptedHunks: {} });
        workspace.setStatus("chat-status", "会话已重置。", "ok");
      } catch (error) {
        workspace.setStatus("chat-status", errorText(error), "error");
      }
    },
  };
}
