export const DRAFT_TARGETS = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "sspai",
  "woshipm",
  "uisdc",
  "x",
] as const;

export type DraftTargetPlatform = (typeof DRAFT_TARGETS)[number];

export class StudioError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`StudioError: ${code}: ${message}`);
    this.name = "StudioError";
    this.code = code;
  }
}

export interface DraftPushInput {
  platform: DraftTargetPlatform;
  draftId: string;
  title: string;
  markdown: string;
}

export interface DraftPushResult {
  remoteDraftId?: string;
  url?: string;
}

export interface DraftPushTransport {
  pushToDraftBox(input: DraftPushInput): Promise<DraftPushResult>;
}

export interface PushToDraftsResult {
  mode: "drafts";
  autoPublish: false;
  platform: DraftTargetPlatform;
  remoteDraftId?: string;
  url?: string;
}

export function isDraftTarget(value: unknown): value is DraftTargetPlatform {
  return typeof value === "string" && (DRAFT_TARGETS as readonly string[]).includes(value);
}

export async function pushToDrafts(
  input: DraftPushInput,
  transport: DraftPushTransport | undefined,
): Promise<PushToDraftsResult> {
  if (!isDraftTarget(input.platform)) {
    throw new StudioError("unsupported_platform", `unsupported draft platform: ${String(input.platform)}`);
  }
  if (!transport) {
    throw new StudioError("push_not_configured", "no draft push transport is configured");
  }
  const result = await transport.pushToDraftBox(input);
  const response: PushToDraftsResult = {
    mode: "drafts",
    autoPublish: false,
    platform: input.platform,
  };
  if (typeof result.remoteDraftId === "string") response.remoteDraftId = result.remoteDraftId;
  if (typeof result.url === "string") response.url = result.url;
  return response;
}
