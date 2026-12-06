import type {
  DraftPushInput,
  DraftPushResult,
  DraftPushTransport,
} from "../../../../packages/core/src/studio/draft-first.ts";
import type { SessionContext } from "./session-protocol.ts";
import { SessionExpiredError } from "./session-protocol.ts";

export const LIVE_DRAFT_PLATFORMS = ["wechat-mp", "xiaohongshu", "douyin", "x"] as const;

export type LiveDraftPlatform = (typeof LIVE_DRAFT_PLATFORMS)[number];

// X publishes no stable draft endpoint; it must come from verified session metadata.
type VerifiedDraftPlatform = Exclude<LiveDraftPlatform, "x">;

export type DraftSessionProvider = (platform: LiveDraftPlatform) => Promise<SessionContext>;

export class DraftUnsupportedError extends Error {
  readonly platform: string;
  readonly reason: string;

  constructor(platform: string, reason: string) {
    super(`DraftUnsupportedError: platform=${platform} reason=${reason}`);
    this.name = "DraftUnsupportedError";
    this.platform = platform;
    this.reason = reason;
  }
}

export const LIVE_DRAFT_ENDPOINTS: Readonly<Record<VerifiedDraftPlatform, string>> = {
  "wechat-mp": "https://mp.weixin.qq.com/cgi-bin/appmsg?action=edit",
  xiaohongshu: "https://creator.xiaohongshu.com/api/creator/draft",
  douyin: "https://creator.douyin.com/api/draft",
};

export function isLiveDraftPlatform(value: unknown): value is LiveDraftPlatform {
  return typeof value === "string" && (LIVE_DRAFT_PLATFORMS as readonly string[]).includes(value);
}

export function buildDraftRequest(
  platform: LiveDraftPlatform,
  session: SessionContext,
  input: DraftPushInput,
): { url: string; init: RequestInit } {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Cookie: session.cookieHeader,
    "User-Agent": session.userAgent,
  };
  let url: string;
  if (platform === "x") {
    if (!session.csrfToken) {
      throw new DraftUnsupportedError(platform, "missing csrf token");
    }
    if (!session.bearerToken) {
      throw new DraftUnsupportedError(platform, "missing bearer token");
    }
    const endpoint = session.draftEndpoint;
    if (!endpoint || !endpoint.startsWith("https://")) {
      throw new DraftUnsupportedError(platform, "missing verified draft endpoint");
    }
    headers["X-CSRF-Token"] = session.csrfToken;
    headers.Authorization = `Bearer ${session.bearerToken}`;
    url = endpoint;
  } else {
    url = LIVE_DRAFT_ENDPOINTS[platform];
  }
  const body = JSON.stringify({
    title: input.title,
    content: input.markdown,
    draft: true,
  });
  return {
    url,
    init: { method: "POST", headers, body },
  };
}

interface DraftPushResponseBody {
  remoteDraftId?: unknown;
  url?: unknown;
}

function readDraftResult(
  platform: LiveDraftPlatform,
  payload: unknown,
): DraftPushResult {
  if (typeof payload !== "object" || payload === null) {
    throw new DraftUnsupportedError(platform, "invalid draft response");
  }
  const body = payload as DraftPushResponseBody;
  if (typeof body.remoteDraftId !== "string" || body.remoteDraftId.length === 0) {
    throw new DraftUnsupportedError(platform, "missing remoteDraftId");
  }
  return {
    remoteDraftId: body.remoteDraftId,
    url: typeof body.url === "string" ? body.url : undefined,
  };
}

export function createLiveDraftTransport(options: {
  getSession: DraftSessionProvider;
  fetchImpl?: typeof fetch;
}): DraftPushTransport {
  return {
    async pushToDraftBox(input: DraftPushInput): Promise<DraftPushResult> {
      const platform = input.platform;
      if (!isLiveDraftPlatform(platform)) {
        throw new DraftUnsupportedError(String(platform), "unsupported platform");
      }
      const session = await options.getSession(platform);
      const request = buildDraftRequest(platform, session, input);
      const fetchImpl = options.fetchImpl ?? fetch;
      const response = await fetchImpl(request.url, request.init);
      if (response.status === 401 || response.status === 403) {
        throw new SessionExpiredError(platform);
      }
      if (!response.ok) {
        throw new DraftUnsupportedError(platform, `http ${response.status}`);
      }
      return readDraftResult(platform, await response.json());
    },
  };
}
