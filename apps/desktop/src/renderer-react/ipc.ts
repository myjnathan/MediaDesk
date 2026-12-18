import type { IpcChannel, IpcErrorCode, IpcEventChannel } from "../shared/ipc-contract.ts";
import { ERROR_TEXT, FALLBACK_TEXT } from "./domain/labels.ts";

export interface IpcFailure {
  ok?: boolean;
  error?: { code?: string; message?: string };
}

class IpcCallError extends Error {
  code: IpcErrorCode | "UNKNOWN_CHANNEL";

  constructor(code: IpcErrorCode | "UNKNOWN_CHANNEL", message: string) {
    super(message);
    this.name = "IpcCallError";
    this.code = code;
  }
}

function describeFailure(result: IpcFailure | null | undefined): string {
  const message = result?.error?.message;
  if (typeof message === "string" && message.trim().length > 0) return message;
  const code = result?.error?.code;
  if (code && code in ERROR_TEXT) return ERROR_TEXT[code as IpcErrorCode] ?? FALLBACK_TEXT;
  return FALLBACK_TEXT;
}

export function errorText(error: unknown): string {
  if (error instanceof IpcCallError) return error.message;
  if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
    const message = (error as { message: string }).message;
    if (message.length > 0) return message;
  }
  return FALLBACK_TEXT;
}

const LLM_CONFIG_CODES = new Set(["MISSING_API_KEY", "INVALID_LLM_CONFIG"]);
const LLM_CONFIG_MESSAGE_RE = /llm api key is not configured|invalid llm config/i;

export function isLlmConfigError(error: unknown): boolean {
  if (error instanceof IpcCallError) {
    if (LLM_CONFIG_CODES.has(error.code)) return true;
    return LLM_CONFIG_MESSAGE_RE.test(error.message);
  }
  if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
    return LLM_CONFIG_MESSAGE_RE.test((error as { message: string }).message);
  }
  return false;
}

export async function call<T>(channel: IpcChannel, payload?: unknown): Promise<T> {  const bridge = typeof window !== "undefined" ? window.creatorhub : undefined;
  if (!bridge) throw new IpcCallError("UNKNOWN_CHANNEL", FALLBACK_TEXT);
  const result = await bridge.invoke(channel, payload);
  if (!result || typeof result !== "object" || (result as IpcFailure).ok !== true) {
    const failure = (result ?? null) as IpcFailure | null;
    const code = failure?.error?.code;
    throw new IpcCallError(
      code && code in ERROR_TEXT ? (code as IpcErrorCode) : "UNKNOWN_CHANNEL",
      describeFailure(failure),
    );
  }
  return (result as { data: T }).data;
}

export function subscribe<T>(channel: IpcEventChannel, listener: (payload: T) => void): () => void {
  const bridge = typeof window !== "undefined" ? window.creatorhub : undefined;
  if (!bridge || typeof bridge.on !== "function") return () => undefined;
  return bridge.on(channel, (payload) => listener(payload as T));
}
