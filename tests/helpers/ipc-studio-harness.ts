import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { MediaAsset } from "../../apps/desktop/src/adapters/media-upload.ts";
import type { BriefingByokConfig, LlmClient } from "../../apps/desktop/src/core/briefing-engine.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "../../apps/desktop/src/main/index.ts";
import { createIpcHandlers } from "../../apps/desktop/src/main/index.ts";
import type { SessionCaptureManager } from "../../apps/desktop/src/main/session-capture.ts";
import { registerGuardrailSubagent } from "../../apps/desktop/src/main/studio.ts";
import { LocalCredentialVault } from "../../apps/desktop/src/vault/credential-vault.ts";
import type { DraftPushInput, DraftPushTransport } from "../../packages/core/src/studio/draft-first.ts";
import type { DraftTargetPlatform } from "../../packages/core/src/studio/draft-first.ts";
import { ChannelVariantStore } from "../../packages/core/src/studio/channel-variants.ts";
import { decodePngToRgba, type RgbaImage } from "../../packages/core/src/studio/brand-kit-png.ts";
import { MediaDeskRuntime } from "../../packages/core/src/facade/media-desk-runtime.ts";
import { MediaLibrary } from "../../packages/core/src/media/media-library.ts";
import type { McpClientManager } from "../../packages/core/src/mcp-client/manager.ts";
import type {
  McpContentSource,
  McpDraft,
  McpDraftRequest,
} from "../../packages/core/src/mcp-client/index.ts";
import { FileStorageDriver } from "../../packages/core/src/storage/storage-driver.ts";
import { makeHarness } from "./ipc-base-harness.ts";

export const STUDIO_TOKENS_FIXTURE = `
:root {
  --studio-bg: #ffffff;
  --studio-fg: #1d1d1f;
  --studio-muted: #6e6e73;
  --studio-accent: #007aff;
  --studio-rule: #d2d2d7;
  --studio-quote-bg: #f5f5f7;
  --studio-code-bg: #f5f5f7;
  --studio-title: #1d1d1f;
}
.studio-theme-apple { --studio-bg: #ffffff; }
.studio-theme-paper { --studio-bg: #fbf7ef; }
.studio-theme-ink { --studio-bg: #14161a; --studio-fg: #f5f5f7; }
`;

export const PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

export interface StudioHarness {
  deps: DesktopIpcDependencies;
  runtime: MediaDeskRuntime;
  storage: FileStorageDriver;
  vault: LocalCredentialVault;
  handlers: IpcHandlers;
  draftId: string;
  pushes: DraftPushInput[];
  prompts: { prompt: string; config: BriefingByokConfig }[];
  mediaLibrary: MediaLibrary;
}

export interface StudioHarnessOptions {
  withApiKey?: boolean;
  withTransport?: boolean;
  draftTransport?: DraftPushTransport;
  llmClient?: LlmClient;
  captureCardHtml?: (
    html: string,
    page: { index: number; width: number; height: number },
  ) => Promise<string>;
  draftMarkdown?: string;
  draftTitle?: string;
  styleMarkdown?: string;
  transportError?: Error;
  clipboard?: {
    write(data: { text: string; html?: string }): void;
    writeText?(text: string): void;
  };
  openExternal?: (url: string) => void | Promise<void>;
  chooseDirectory?: () => Promise<string | null>;
  writeFile?: (path: string, data: Uint8Array) => Promise<void>;
  revealPath?: (path: string) => void;
  sessions?: SessionCaptureManager;
  readMediaAsset?: (src: string) => Promise<MediaAsset | null>;
  transportErrorFor?: Partial<Record<string, Error>>;
  scheduleStore?: {
    markReadyForDraft(
      draftId: string,
      platform: DraftTargetPlatform,
      remoteDraftId?: string,
    ): Promise<unknown>;
    markAttentionForDraft(
      draftId: string,
      platform: DraftTargetPlatform,
      reason: string,
    ): Promise<unknown>;
  };
  sleep?: (ms: number) => Promise<void>;
  sampleImageRgba?: (bytes: Uint8Array) => Promise<RgbaImage>;
  withMediaLibrary?: boolean;
}

export async function makeStudioHarness(
  options: StudioHarnessOptions = {},
): Promise<StudioHarness> {
  const base = await makeHarness({ quota: 7 });
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-studio-"));
  const storage = new FileStorageDriver({ rootDir: dir });
  const rendererDir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-renderer-"));
  await fsp.writeFile(path.join(rendererDir, "design-tokens.css"), STUDIO_TOKENS_FIXTURE, "utf8");
  if (options.styleMarkdown !== undefined) {
    await storage.writeText("style/STYLE.md", options.styleMarkdown);
  }
  if (options.withApiKey !== false) {
    base.vault.setSecret("llm:apiKey", "sk-test-secret");
    base.vault.setSecret(
      "llm:config",
      JSON.stringify({
        model: "gpt-studio",
        baseUrl: "https://api.example.com/v1",
        temperature: 0.2,
      }),
    );
  }

  const pushes: DraftPushInput[] = [];
  const transport: DraftPushTransport | undefined =
    options.withTransport === false
      ? undefined
      : {
          pushToDraftBox: async (input) => {
            const platformError = options.transportErrorFor?.[input.platform];
            if (platformError) throw platformError;
            if (options.transportError) throw options.transportError;
            pushes.push(input);
            return { remoteDraftId: "remote-1", url: "https://drafts.example.com/remote-1" };
          },
        };

  const prompts: { prompt: string; config: BriefingByokConfig }[] = [];
  const llmClient: LlmClient = options.llmClient ?? {
    complete: async (prompt, config) => {
      prompts.push({ prompt, config });
      return "  改写后的正文  ";
    },
  };

  const source: McpContentSource = {
    listServers: () => [],
    async fetchDocumentAsDraft(input: McpDraftRequest): Promise<McpDraft> {
      return {
        id: `fixture:${input.documentId}`,
        serverId: input.serverId,
        source: "notion",
        sourceDocumentId: input.documentId,
        title: options.draftTitle ?? "原始标题",
        markdown: options.draftMarkdown ?? "# 原始标题\n\n原始正文",
        fetchedAt: "2026-12-06T00:00:00.000Z",
      };
    },
  };

  const runtime = new MediaDeskRuntime({
    storage,
    mcp: source,
    now: () => new Date("2026-12-06T00:00:00.000Z"),
    draftTransport: options.draftTransport ?? transport,
    variantStore: new ChannelVariantStore({ storage }),
  });
  registerGuardrailSubagent(runtime);
  const draft = await runtime.importMcpDraft({ serverId: "fixture", documentId: "page-1" });

  const mediaLibrary = new MediaLibrary({ storage, rootDir: dir });

  const deps: DesktopIpcDependencies = {
    ...base.deps,
    runtime,
    storage,
    mcp: source as unknown as McpClientManager,
    llmClient,
    rendererDir,
  };
  if (options.withMediaLibrary) deps.mediaLibrary = mediaLibrary;
  if (options.captureCardHtml) deps.captureCardHtml = options.captureCardHtml;
  if (options.clipboard) deps.clipboard = options.clipboard;
  if (options.openExternal) deps.openExternal = options.openExternal;
  if (options.chooseDirectory) deps.chooseDirectory = options.chooseDirectory;
  if (options.writeFile) deps.writeFile = options.writeFile;
  if (options.revealPath) deps.revealPath = options.revealPath;
  if (options.sessions) deps.sessions = options.sessions;
  if (options.readMediaAsset) deps.readMediaAsset = options.readMediaAsset;
  if (options.scheduleStore) {
    deps.scheduleStore = options.scheduleStore as unknown as NonNullable<
      DesktopIpcDependencies["scheduleStore"]
    >;
  }
  if (options.sleep) deps.sleep = options.sleep;
  deps.sampleImageRgba =
    options.sampleImageRgba ?? (async (bytes) => decodePngToRgba(bytes));

  return {
    deps,
    runtime,
    storage,
    vault: base.vault,
    handlers: createIpcHandlers(deps),
    draftId: draft.id,
    pushes,
    prompts,
    mediaLibrary,
  };
}
