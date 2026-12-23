import { useCallback, useEffect, useState } from "react";
import type { DshChatSnapshot, DshChatStatus } from "../shared/dsh-chat.ts";
import { call, errorText } from "./ipc.ts";

export interface DshChatView {
  readonly available: boolean;
  readonly snapshot: DshChatSnapshot | null;
  readonly sending: boolean;
  readonly error: string;
  readonly notice: string;
  readonly confirming: boolean;
  readonly cancelling: boolean;
  send(text: string): Promise<boolean>;
  confirm(actionId: string): Promise<boolean>;
  dismiss(actionId: string): Promise<boolean>;
  cancel(): Promise<boolean>;
}

function isSnapshot(value: unknown): value is DshChatSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<DshChatSnapshot>;
  return typeof candidate.phase === "string" && typeof candidate.sessionId === "string" && Array.isArray(candidate.messages);
}

/** Renderer-side subscription to host-projected official events. It never talks to DSH directly. */
export function useDshChat(): DshChatView {
  const [available, setAvailable] = useState(false);
  const [snapshot, setSnapshot] = useState<DshChatSnapshot | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    let active = true;
    const bridge = window.creatorhub;
    if (!bridge || typeof bridge.on !== "function") return;
    const unsubscribe = bridge.on("dsh-chat:snapshot", (payload) => {
      if (!active || !isSnapshot(payload)) return;
      setAvailable(true);
      setSnapshot(payload);
    });
    void call<DshChatStatus>("dsh:chat", { op: "status" }).then((status) => {
      if (!active) return;
      setAvailable(status.available);
      if (status.snapshot) setSnapshot(status.snapshot);
    }, () => {
      if (active) setAvailable(false);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const send = useCallback(async (text: string): Promise<boolean> => {
    if (!available || sending) return false;
    setSending(true);
    setError("");
    setNotice("");
    try {
      await call<true>("dsh:chat", { op: "send", text });
      return true;
    } catch (reason) {
      setError(errorText(reason));
      return false;
    } finally {
      setSending(false);
    }
  }, [available, sending]);

  const confirm = useCallback(async (actionId: string): Promise<boolean> => {
    if (!available || confirming) return false;
    setConfirming(true);
    setError("");
    try {
      const result = await call<{ notice: string }>("dsh:chat", { op: "confirm", actionId });
      setNotice(result.notice);
      return true;
    } catch (reason) {
      setError(errorText(reason));
      return false;
    } finally {
      setConfirming(false);
    }
  }, [available, confirming]);

  const dismiss = useCallback(async (actionId: string): Promise<boolean> => {
    if (!available || confirming) return false;
    setConfirming(true);
    setError("");
    try {
      const dismissed = await call<boolean>("dsh:chat", { op: "dismiss", actionId });
      if (dismissed) setNotice("已取消本次操作申请，未更改委托。");
      return dismissed;
    } catch (reason) {
      setError(errorText(reason));
      return false;
    } finally {
      setConfirming(false);
    }
  }, [available, confirming]);

  const cancel = useCallback(async (): Promise<boolean> => {
    if (!available || cancelling || snapshot?.phase !== "running") return false;
    setCancelling(true);
    setError("");
    setNotice("");
    try {
      const stopped = await call<boolean>("dsh:chat", { op: "cancel" });
      if (stopped) setNotice("已停止当前回复；下一轮将启动新的官方运行时。");
      return stopped;
    } catch (reason) {
      setError(errorText(reason));
      return false;
    } finally {
      setCancelling(false);
    }
  }, [available, cancelling, snapshot?.phase]);

  return { available, snapshot, sending, error, notice, confirming, cancelling, send, confirm, dismiss, cancel };
}
