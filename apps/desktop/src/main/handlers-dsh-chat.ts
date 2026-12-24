import type { DshChatSnapshot } from "../shared/dsh-chat.ts";
import type { IpcHandlers } from "./ipc-types.ts";
export { createStructuredCandidateHandlers } from "./handlers-structured-candidate.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";

export interface DshChatController {
  snapshot(): DshChatSnapshot;
  send(text: string): Promise<true>;
  cancel?(): Promise<boolean>;
}

export interface DshChatActions {
  confirm(actionId: string): Promise<
    | { readonly ok: true; readonly notice: string; readonly delegate: unknown }
    | { readonly ok: false; readonly code: string; readonly message: string }
  >;
  dismiss(actionId: string): boolean;
}

function errorCode(error: unknown): string {
  return isRecord(error) && typeof error.code === "string" ? error.code : "";
}

/** Only three registered operations are callable by the renderer; this is not a generic DSH RPC proxy. */
export function dshChatHandlers(service: DshChatController | null, actions?: DshChatActions): Partial<IpcHandlers> {
  return {
    "dsh:chat": async (payload) => {
      if (!isRecord(payload) || typeof payload.op !== "string") return fail("INVALID_PAYLOAD");
      if (payload.op === "status") {
        return ok({ available: service !== null, snapshot: service?.snapshot() ?? null });
      }
      if (payload.op === "cancel") {
        if (!service?.cancel) return fail("DSH_UNAVAILABLE", "本地 Agent 运行时尚未配置。");
        try {
          return ok(await service.cancel());
        } catch (error) {
          if (errorCode(error) === "DSH_CHAT_CLOSED") return fail("DSH_UNAVAILABLE", "本地 Agent 运行时已停止。");
          return fail("INTERNAL_ERROR", "未能停止当前回复，请稍后重试。");
        }
      }
      if (payload.op === "confirm" || payload.op === "dismiss") {
        if (!service || !actions) return fail("DSH_UNAVAILABLE", "本地 Agent 运行时尚未配置。");
        if (typeof payload.actionId !== "string" || !payload.actionId) return fail("INVALID_PAYLOAD", "缺少待确认操作。");
        if (payload.op === "dismiss") return ok(actions.dismiss(payload.actionId));
        try {
          const outcome = await actions.confirm(payload.actionId);
          return outcome.ok ? ok({ notice: outcome.notice, delegate: outcome.delegate }) : fail("REQUEST_CONFLICT", outcome.message);
        } catch {
          return fail("INTERNAL_ERROR", "操作结果未确认，请先重新读取委托状态。");
        }
      }
      if (payload.op !== "send") return fail("INVALID_PAYLOAD");
      if (!service) return fail("DSH_UNAVAILABLE", "本地 Agent 运行时尚未配置。");
      if (typeof payload.text !== "string") return fail("INVALID_PAYLOAD", "请输入要发送的消息。");
      const text = payload.text.trim();
      if (!text || text.length > 16_000) return fail("INVALID_PAYLOAD", "消息需为 1–16000 个字符。");
      try {
        return ok(await service.send(text));
      } catch (error) {
        const code = errorCode(error);
        if (code === "DSH_CHAT_BUSY") return fail("REQUEST_CONFLICT", "上一条消息仍在处理中。");
        if (code === "DSH_CHAT_INVALID_INPUT") return fail("INVALID_PAYLOAD", "消息需为 1–16000 个字符。");
        if (code === "DSH_CHAT_CLOSED") return fail("DSH_UNAVAILABLE", "本地 Agent 运行时已停止。");
        return fail("INTERNAL_ERROR", "消息未发送，请检查本地运行时与模型配置。");
      }
    },
  };
}
