import { Buffer } from "node:buffer";
import type { AccountMetricSnapshot, PlatformId } from "../adapters/platforms.ts";
import { AdapterParseError } from "../adapters/base-adapter.ts";
import type { DraftPushInput, DraftPushResult, DraftPushTransport } from "../../../../packages/core/src/studio/draft-first.ts";
import {
  MediaUploadAssetError,
  MediaUploadUnavailableError,
  type MediaPlatform,
  type MediaUploader,
} from "../../../../packages/core/src/studio/media-rewrite.ts";
import type { MediaAsset } from "../adapters/media-upload.ts";
import {
  HumanActionRequiredError,
  SessionExpiredError,
  SessionNotReadyError,
} from "../adapters/session-protocol.ts";
import { DraftUnsupportedError } from "../adapters/draft-push.ts";
import {
  buildWechatAuthMetaScript,
  buildWechatDraftCreateScript,
  buildWechatFiletransferUrl,
  buildWechatMaterialUploadScript,
  buildWechatOperateAppmsgForm,
  extractWechatAuthMeta,
  parseWechatCreateDraftResponse,
  stripWechatExternalLinks,
  type WechatAuthMeta,
} from "../adapters/weixin-driver.ts";
import {
  XHS_PUBLISH_URL,
  XHS_CONTEXT_URL,
  buildXhsPublishDraftScript,
  buildXhsSnapshot,
  buildXhsSnapshotScript,
  parseXhsProfile,
  parseXhsStats,
} from "../adapters/xiaohongshu-driver.ts";
import {
  DOUYIN_CONTEXT_URL,
  DOUYIN_UPLOAD_URL,
  buildDouyinDraftScript,
  buildDouyinSnapshot,
  buildDouyinSnapshotScript,
  parseDouyinItemList,
  parseDouyinProfile,
} from "../adapters/douyin-driver.ts";
import {
  PHASE2_DRIVER_DEFINITIONS,
  buildPhase2DraftDiscoveryScript,
  buildPhase2DraftFillScript,
  buildPhase2SnapshotScript,
  isPhase2DriverPlatform,
  parsePhase2DraftDiscovery,
  parsePhase2DraftFill,
  parsePhase2Snapshot,
  type Phase2DriverPlatform,
} from "../adapters/phase2-drivers.ts";

const PAGE_DRIVER_PLATFORMS = [
  "wechat-mp",
  "xiaohongshu",
  "douyin",
  "wechat-channels",
  "woshipm",
  "sspai",
  "uisdc",
] as const;

export type PageDriverPlatform = (typeof PAGE_DRIVER_PLATFORMS)[number];

export function isPageDriverPlatform(value: unknown): value is PageDriverPlatform {
  return typeof value === "string" && (PAGE_DRIVER_PLATFORMS as readonly string[]).includes(value);
}

const WECHAT_HOME_URL = "https://mp.weixin.qq.com/";
const WECHAT_OPERATE_URL = "https://mp.weixin.qq.com/cgi-bin/operate_appmsg";

export interface PageDriverDeps {
  evaluateInPage: (
    platform: PlatformId,
    url: string,
    script: string,
    options?: { keepOpen?: boolean; timeoutMs?: number },
  ) => Promise<unknown>;
  readAsset?: (src: string) => Promise<MediaAsset | null>;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return typeof value === "object" && value !== null ? (value as JsonRecord) : {};
}

function assertFetchStatus(platform: PageDriverPlatform, status: unknown): void {
  if (status === 401 || status === 403) throw new SessionExpiredError(platform);
  if (typeof status === "number" && (status < 200 || status >= 300)) {
    throw new Error(`page context fetch failed: platform=${platform} status=${status}`);
  }
}

export async function fetchPageContextSnapshot(
  deps: PageDriverDeps,
  platform: PlatformId,
): Promise<AccountMetricSnapshot | null> {
  if (isPhase2DriverPlatform(platform)) {
    const definition = PHASE2_DRIVER_DEFINITIONS[platform];
    const raw = asRecord(
      await deps.evaluateInPage(
        platform,
        definition.url,
        buildPhase2SnapshotScript(platform),
      ),
    );
    assertFetchStatus(platform, raw.status);
    if (raw.body === null || raw.body === undefined) {
      throw new AdapterParseError(platform, "$", "missing metrics body");
    }
    return parsePhase2Snapshot(platform, raw.body, new Date().toISOString());
  }
  switch (platform) {
    case "xiaohongshu": {
      const raw = asRecord(
        await deps.evaluateInPage("xiaohongshu", XHS_CONTEXT_URL, buildXhsSnapshotScript()),
      );
      assertFetchStatus("xiaohongshu", raw.profileStatus);
      assertFetchStatus("xiaohongshu", raw.statsStatus);
      return buildXhsSnapshot(parseXhsProfile(raw.profile), parseXhsStats(raw.stats), "xiaohongshu");
    }
    case "douyin": {
      const raw = asRecord(
        await deps.evaluateInPage("douyin", DOUYIN_CONTEXT_URL, buildDouyinSnapshotScript()),
      );
      assertFetchStatus("douyin", raw.profileStatus);
      assertFetchStatus("douyin", raw.listStatus);
      return buildDouyinSnapshot(
        parseDouyinProfile(raw.profile),
        parseDouyinItemList(raw.itemList),
        "douyin",
      );
    }
    default:
      return null;
  }
}

async function readWechatMeta(deps: PageDriverDeps): Promise<WechatAuthMeta | null> {
  const html = await deps.evaluateInPage("wechat-mp", WECHAT_HOME_URL, buildWechatAuthMetaScript(), {
    keepOpen: true,
  });
  return typeof html === "string" ? extractWechatAuthMeta(html) : null;
}

function toWechatHtml(markdown: string): string {
  return markdown
    .split(/\n{2,}/)
    .map((block) => `<p>${block.replace(/\n/g, "<br/>")}</p>`)
    .join("");
}

function readRemoteDraftId(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function mapDraftError(error: unknown): never {
  if (error instanceof DraftUnsupportedError) throw error;
  if (error instanceof HumanActionRequiredError) throw error;
  if (error instanceof SessionExpiredError) throw error;
  if (error instanceof SessionNotReadyError) throw error;
  throw error;
}

// Phase-2 creators have no public draft API. The driver discovers the editor
// entry from the authenticated creator console, fills it, and clicks a
// draft-save control (publish controls are excluded). This is the production
// dispatch path, so selecting a Phase-2 platform never stalls on a missing
// pre-configured endpoint.
async function pushPhase2Draft(
  deps: PageDriverDeps,
  platform: Phase2DriverPlatform,
  input: DraftPushInput,
): Promise<DraftPushResult> {
  const definition = PHASE2_DRIVER_DEFINITIONS[platform];
  const origin = new URL(definition.url).origin;
  const discovery = parsePhase2DraftDiscovery(
    await deps.evaluateInPage(
      platform,
      definition.draft.consoleUrl,
      buildPhase2DraftDiscoveryScript(platform),
      { keepOpen: true },
    ),
    origin,
  );
  if (!discovery.editorUrl) {
    throw new DraftUnsupportedError(
      platform,
      "draft editor link not found in the authenticated creator console",
    );
  }
  const fill = parsePhase2DraftFill(
    await deps.evaluateInPage(
      platform,
      discovery.editorUrl,
      buildPhase2DraftFillScript({ title: input.title, body: input.markdown }),
    ),
    discovery.editorUrl,
  );
  if (!fill.filledTitle || !fill.filledBody) {
    throw new HumanActionRequiredError(platform);
  }
  if (!fill.clickedSave || !fill.savedAsDraft) {
    throw new HumanActionRequiredError(platform);
  }
  return { remoteDraftId: fill.remoteDraftId, url: fill.editorUrl };
}

export function createPageContextDraftTransport(
  deps: PageDriverDeps,
  fallback?: DraftPushTransport,
): DraftPushTransport {
  return {
    async pushToDraftBox(input: DraftPushInput): Promise<DraftPushResult> {
      try {
        switch (input.platform) {
          case "wechat-mp": {
            const meta = await readWechatMeta(deps);
            if (!meta) throw new SessionNotReadyError("wechat-mp");
            const content = stripWechatExternalLinks(toWechatHtml(input.markdown));
            const form = buildWechatOperateAppmsgForm({
              token: meta.token,
              title: input.title,
              content,
              cdnUrl: "",
              fileId: "",
            });
            const formUrl = `${WECHAT_OPERATE_URL}?t=ajax-response&sub=create&type=77&token=${encodeURIComponent(meta.token)}&lang=zh_CN`;
            const payload = await deps.evaluateInPage(
              "wechat-mp",
              WECHAT_OPERATE_URL,
              buildWechatDraftCreateScript(formUrl, form),
            );
            const result = parseWechatCreateDraftResponse(payload, meta.token);
            return { remoteDraftId: readRemoteDraftId(result.appMsgId), url: result.editUrl };
          }
          case "xiaohongshu": {
            const raw = asRecord(
              await deps.evaluateInPage(
                "xiaohongshu",
                XHS_PUBLISH_URL,
                buildXhsPublishDraftScript({ title: input.title, body: input.markdown }),
              ),
            );
            if (raw.savedAsDraft !== true) throw new HumanActionRequiredError("xiaohongshu");
            return {
              remoteDraftId: readRemoteDraftId(raw.remoteDraftId),
              url: XHS_PUBLISH_URL,
            };
          }
          case "douyin": {
            const raw = asRecord(
              await deps.evaluateInPage(
                "douyin",
                DOUYIN_UPLOAD_URL,
                buildDouyinDraftScript({ title: input.title, body: input.markdown }),
              ),
            );
            if (raw.savedAsDraft !== true) throw new HumanActionRequiredError("douyin");
            return {
              remoteDraftId: readRemoteDraftId(raw.remoteDraftId),
              url: DOUYIN_UPLOAD_URL,
            };
          }
          default:
            if (isPhase2DriverPlatform(input.platform)) {
              return await pushPhase2Draft(deps, input.platform, input);
            }
            if (fallback) return await fallback.pushToDraftBox(input);
            throw new DraftUnsupportedError(String(input.platform), "unsupported platform");
        }
      } catch (error) {
        mapDraftError(error);
      }
    },
  };
}

function mapMediaError(
  platform: MediaPlatform,
  error: unknown,
): MediaUploadUnavailableError | MediaUploadAssetError {
  if (error instanceof MediaUploadUnavailableError || error instanceof MediaUploadAssetError) {
    return error;
  }
  if (error instanceof SessionExpiredError) {
    return new MediaUploadUnavailableError(platform, "session_expired");
  }
  if (error instanceof HumanActionRequiredError) {
    return new MediaUploadUnavailableError(platform, "human_action_required");
  }
  return new MediaUploadUnavailableError(platform, "session_unavailable");
}

export function createPageContextMediaUploader(
  deps: PageDriverDeps,
  fallback?: MediaUploader,
): MediaUploader {
  return {
    async upload({ platform, src }) {
      if (platform !== "wechat-mp") {
        if (fallback) return fallback.upload({ platform, src, alt: "" });
        throw new MediaUploadUnavailableError(platform, "session_unavailable");
      }
      if (!deps.readAsset) throw new MediaUploadAssetError(platform);
      try {
        const asset = await deps.readAsset(src);
        if (!asset) throw new MediaUploadAssetError(platform);
        const meta = await readWechatMeta(deps);
        if (!meta) throw new MediaUploadUnavailableError(platform, "session_unavailable");
        const uploadUrl = buildWechatFiletransferUrl(meta, 1, Math.random());
        const script = buildWechatMaterialUploadScript(
          {
            name: asset.fileName,
            bytesBase64: Buffer.from(asset.bytes).toString("base64"),
            contentType: asset.contentType,
            lastModifiedDate: Date.now(),
          },
          uploadUrl,
        );
        const raw = asRecord(await deps.evaluateInPage("wechat-mp", WECHAT_HOME_URL, script));
        const cdnUrl = typeof raw.cdn_url === "string" ? raw.cdn_url : "";
        if (!cdnUrl) throw new MediaUploadUnavailableError(platform, "session_unavailable");
        return { url: cdnUrl };
      } catch (error) {
        throw mapMediaError(platform, error);
      }
    },
  };
}
