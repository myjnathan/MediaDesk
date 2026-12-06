import type { PlatformId } from "../../apps/desktop/src/adapters/platforms.ts";
import type { SessionCaptureManager } from "../../apps/desktop/src/main/session-capture.ts";
import {
  SessionNotReadyError,
  type SessionContext,
  type SessionPhase,
  type SessionStatusView,
} from "../../apps/desktop/src/adapters/session-protocol.ts";

export interface FakeSessions {
  manager: SessionCaptureManager;
  startCalls: PlatformId[];
  closeCalls: PlatformId[];
  setState(
    platform: PlatformId,
    state: SessionPhase,
    challenge?: SessionStatusView["challenge"],
  ): void;
  setContext(context: SessionContext): void;
}

export function makeFakeSessions(): FakeSessions {
  const states = new Map<PlatformId, SessionStatusView>();
  const contexts = new Map<PlatformId, SessionContext>();
  const startCalls: PlatformId[] = [];
  const closeCalls: PlatformId[] = [];

  const view = (
    platform: PlatformId,
    state: SessionPhase,
    challenge: SessionStatusView["challenge"] = null,
  ): SessionStatusView => ({
    platform,
    partition: `persist:mediadesk-${platform}`,
    state,
    challenge,
    updatedAt: "2026-12-06T00:00:00.000Z",
  });

  const setState: FakeSessions["setState"] = (platform, state, challenge = null) => {
    states.set(platform, view(platform, state, challenge));
  };

  const manager = {
    async start(platform: PlatformId): Promise<SessionStatusView> {
      startCalls.push(platform);
      setState(platform, "awaiting_user");
      return states.get(platform)!;
    },
    async refresh(platform: PlatformId): Promise<SessionStatusView> {
      return manager.status(platform);
    },
    status(platform: PlatformId): SessionStatusView {
      return states.get(platform) ?? view(platform, "idle");
    },
    async getContext(platform: PlatformId): Promise<SessionContext> {
      const context = contexts.get(platform);
      if (!context) throw new SessionNotReadyError(platform);
      return context;
    },
    async close(platform: PlatformId): Promise<void> {
      closeCalls.push(platform);
      setState(platform, "closed");
    },
    on(): () => void {
      return () => undefined;
    },
  };

  return {
    manager: manager as unknown as SessionCaptureManager,
    startCalls,
    closeCalls,
    setState,
    setContext(context) {
      contexts.set(context.platform, context);
    },
  };
}

export function sessionContext(
  platform: PlatformId,
  overrides: Partial<SessionContext> = {},
): SessionContext {
  return {
    platform,
    partition: `persist:mediadesk-${platform}`,
    cookieHeader: "sessionid=session-secret",
    userAgent: "SessionAgent/9.9",
    capturedAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

export const SESSION_CHANNELS = [
  "platforms:session-start",
  "platforms:session-status",
  "platforms:session-close",
] as const;
