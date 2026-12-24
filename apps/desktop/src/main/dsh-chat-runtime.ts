import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LlmProviderView } from "../../../../packages/core/src/llm/index.ts";
import { pathToFileURL } from "node:url";
import type { DshChatSnapshot } from "../shared/dsh-chat.ts";
import { DshChatService } from "./dsh-chat-service.ts";
import { DshHostBridge } from "./dsh-host-bridge.ts";
import { listBilingualDocuments, loadBilingualDocument } from "./bilingual-store.ts";
import { currentCreatorScopeId } from "./creator-account.ts";
import { StructuredCandidateStore } from "./structured-candidate-store.ts";
import { resolveDshModelLimits } from "./dsh-model-limits.ts";

export interface DshRuntimePaths {
  readonly nodePath: string;
  readonly entryPath: string;
  readonly policyPath: string;
  readonly pluginPath: string;
}

export type ProviderRoute = Pick<LlmProviderView, "model" | "apiFormat" | "baseUrl">;

/** Official SDK routing patch. The secret is supplied only through the child environment. */
export function buildDshProviderPatch(provider: ProviderRoute): string {
  const limits = resolveDshModelLimits(provider.model);
  return [
    "# Generated in MediaDesk's private runtime directory. No credential belongs in this file.",
    "- id: llm-pi-ai",
    "  config:",
    "    providers:",
    "      mediadesk:",
    "        displayName: MediaDesk current model",
    "        apiKeyEnv: MEDIADESK_DSH_PROVIDER_KEY",
    `        api: ${JSON.stringify(provider.apiFormat)}`,
    `        baseURL: ${JSON.stringify(provider.baseUrl)}`,
    "        models:",
    `          - id: ${JSON.stringify(provider.model)}`,
    "            name: MediaDesk current model",
    `            contextWindow: ${limits.contextWindow}`,
    `            maxTokens: ${limits.maxTokens}`,
    "- id: agent-default-model",
    "  config:",
    "    provider: mediadesk",
    `    model: ${JSON.stringify(provider.model)}`,
    "",
  ].join("\n");
}

/**
 * Packaged builds use fixed resources only. Development/E2E may point at an
 * explicitly supplied Node+official installation; no renderer input is used.
 */
export function resolveDshRuntimePaths(options: {
  readonly isPackaged: boolean;
  readonly resourcesPath: string;
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
}): DshRuntimePaths | null {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const root = options.isPackaged ? path.join(options.resourcesPath, "dsh") : path.join(cwd, "apps", "desktop", "resources", "dsh");
  const candidate: DshRuntimePaths = options.isPackaged
    ? {
        nodePath: path.join(root, "runtime", "node", "node_modules", "node", "bin", "node"),
        entryPath: path.join(root, "runtime", "dsh", "node_modules", "@deepseek-ai", "dsh", "lib", "bin.js"),
        policyPath: path.join(root, "mediadesk-policy.patch.yml"),
        pluginPath: path.join(root, "plugins", "mediadesk-business.mjs"),
      }
    : {
        nodePath: env.MEDIADESK_DSH_OFFICIAL_NODE ?? "",
        entryPath: env.MEDIADESK_DSH_OFFICIAL_ENTRY ?? "",
        policyPath: env.MEDIADESK_DSH_POLICY_PATCH ?? path.join(root, "mediadesk-policy.patch.yml"),
        pluginPath: path.join(root, "plugins", "mediadesk-business.mjs"),
      };
  if (!Object.values(candidate).every((entry) => entry.length > 0 && path.isAbsolute(entry) && existsSync(entry))) return null;
  return candidate;
}

/** Creates the service synchronously but does not start Node or contact a provider until send(). */
export async function createConfiguredDshChat(options: {
  readonly dataDir: string;
  readonly runtimeKey?: string;
  readonly provider: ProviderRoute;
  readonly secret: string;
  readonly paths: DshRuntimePaths;
  readonly onSnapshot?: (snapshot: DshChatSnapshot) => void;
  readonly listDelegates?: (limit: number) => Promise<readonly import("./dsh-host-bridge.ts").DelegateProjection[]>;
  readonly proposeDelegatePause?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly proposeDelegateResume?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly proposeDelegateRevoke?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly proposeDelegateCreate?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly listSchedule?: (limit: number) => Promise<readonly import("./dsh-host-bridge.ts").ScheduleProjection[]>;
  readonly proposeTaskCancel?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly listWorkCards?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly proposeWorkReorder?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly proposeWorkApprove?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly proposeWorkEdit?: (input: unknown) => Promise<Record<string, unknown>>;
  readonly generateStory?: (input: unknown) => Promise<Record<string, unknown>>;
  /** Auxiliary structured generation uses a strict no-business-tool session. */
  readonly businessTools?: boolean;
  readonly resolveArtifact?: (id: string) => import("../shared/dsh-chat.ts").DshChatArtifact | null;
  readonly renderIllustration?: (input: { title: string; html?: string; subtitle?: string; badge?: string; theme?: string; width?: number; height?: number }) => Promise<Record<string, unknown>>;
  readonly storage?: import("../../../../packages/core/src/storage/storage-driver.ts").StorageDriver;
}): Promise<DshChatService | null> {
  if (!options.secret.trim() || !options.provider.model.trim() || !options.provider.baseUrl.trim()) return null;
  if (options.runtimeKey && !/^[A-Za-z0-9._:-]{1,96}$/.test(options.runtimeKey)) return null;
  const root = options.runtimeKey
    ? path.join(options.dataDir, "agent-runtime", options.runtimeKey)
    : path.join(options.dataDir, "agent-runtime");
  const runtimeHome = path.join(root, "home");
  const cwd = path.join(root, "workspace");
  mkdirSync(runtimeHome, { recursive: true, mode: 0o700 });
  mkdirSync(cwd, { recursive: true, mode: 0o700 });
  const providerPatch = path.join(root, "provider.patch.yml");
  writeFileSync(providerPatch, buildDshProviderPatch(options.provider), { encoding: "utf8", mode: 0o600 });
  chmodSync(providerPatch, 0o600);
  const toolsPath = path.resolve(path.dirname(options.paths.entryPath), "..", "..", "dsh-tools", "lib", "index.js");
  const businessTools = options.businessTools !== false;
  if (businessTools && (!existsSync(options.paths.pluginPath) || !existsSync(toolsPath))) return null;
  const pluginPatch = path.join(root, "plugin.patch.yml");
  if (businessTools) writeFileSync(pluginPatch, [
    "# MediaDesk-owned business tool plugin loaded into the official Cordis runtime.",
    "- insert:",
    "    - id: mediadesk-business",
    `      name: ${JSON.stringify(pathToFileURL(options.paths.pluginPath).href)}`,
    "      config: {}",
    "",
  ].join("\n"), { encoding: "utf8", mode: 0o600 });
  const bridge = businessTools ? new DshHostBridge({
    recentWorks: async (limit) => {
      const rows = await listBilingualDocuments(options.dataDir);
      return rows.slice(0, limit).map((work) => ({
        id: work.id, goal: work.goal, updatedAt: work.updatedAt,
        xhs: { title: work.xhs.title, revision: work.xhs.revision, approval: work.xhs.approval, cards: work.xhs.cards },
        x: { text: work.x.text, revision: work.x.revision, approval: work.x.approval, posts: work.x.posts },
      }));
    },
    ...(options.listDelegates ? { listDelegates: options.listDelegates } : {}),
    ...(options.proposeDelegatePause ? { proposeDelegatePause: options.proposeDelegatePause } : {}),
    ...(options.proposeDelegateResume ? { proposeDelegateResume: options.proposeDelegateResume } : {}),
    ...(options.proposeDelegateRevoke ? { proposeDelegateRevoke: options.proposeDelegateRevoke } : {}),
    ...(options.proposeDelegateCreate ? { proposeDelegateCreate: options.proposeDelegateCreate } : {}),
    ...(options.listSchedule ? { listSchedule: options.listSchedule } : {}),
    ...(options.proposeTaskCancel ? { proposeTaskCancel: options.proposeTaskCancel } : {}),
    ...(options.listWorkCards ? { listWorkCards: options.listWorkCards } : {}),
    ...(options.proposeWorkReorder ? { proposeWorkReorder: options.proposeWorkReorder } : {}),
    ...(options.proposeWorkApprove ? { proposeWorkApprove: options.proposeWorkApprove } : {}),
    ...(options.proposeWorkEdit ? { proposeWorkEdit: options.proposeWorkEdit } : {}),
    ...(options.generateStory ? { generateStory: options.generateStory } : {}),
    ...(options.renderIllustration ? { renderIllustration: options.renderIllustration } : {}),
    readWork: async (workId) => {
      const accountId = await currentCreatorScopeId(options.dataDir);
      const doc = await loadBilingualDocument(options.dataDir, workId, accountId);
      if (!doc) return null;
      return {
        id: doc.id, goal: doc.goal, createdAt: doc.createdAt, updatedAt: doc.updatedAt, notice: doc.notice,
        sources: doc.sources ?? [],
        xhs: {
          title: doc.xhs.title, body: doc.xhs.body, tags: [...doc.xhs.tags], revision: doc.xhs.revision, approval: doc.xhs.approval,
          cards: doc.xhs.cards.map(card => ({ title: card.title, caption: card.caption, locked: card.locked === true })),
        },
        x: { text: doc.x.text, posts: [...doc.x.posts], includeCards: doc.x.includeCards, revision: doc.x.revision, approval: doc.x.approval },
      };
    },
    ...(options.storage ? {
      listCandidates: async (limit) => {
        const store = new StructuredCandidateStore(options.storage!);
        const accountId = await currentCreatorScopeId(options.dataDir);
        const rows = await store.list(accountId);
        return rows.slice(-limit).reverse().map(candidate => ({
          candidateId: candidate.candidateId, createdAt: candidate.createdAt, sourceDigest: candidate.sourceDigest,
          payload: candidate.payload, provenance: candidate.provenance,
        }));
      },
      readCandidate: async (candidateId) => {
        const accountId = await currentCreatorScopeId(options.dataDir);
        const candidate = await new StructuredCandidateStore(options.storage!).get(accountId, candidateId);
        return candidate ? {
          candidateId: candidate.candidateId, createdAt: candidate.createdAt, sourceDigest: candidate.sourceDigest,
          payload: candidate.payload, provenance: candidate.provenance,
        } : null;
      },
    } : {}),
  }) : null;
  await bridge?.ready();
  return new DshChatService({
    runtime: {
      nodePath: options.paths.nodePath,
      entryPath: options.paths.entryPath,
      runtimeHome,
      cwd,
      patchFiles: [options.paths.policyPath, ...(businessTools ? [pluginPatch] : []), providerPatch],
      initialize: { cwd, provider: "mediadesk", model: options.provider.model, maxTokens: resolveDshModelLimits(options.provider.model).maxTokens },
      explicitEnv: {
        MEDIADESK_DSH_PROVIDER_KEY: options.secret,
        ...(bridge ? {
          MEDIADESK_DSH_TOOLS_PATH: toolsPath,
          MEDIADESK_HOST_BRIDGE_URL: bridge.endpoint,
          MEDIADESK_HOST_BRIDGE_TOKEN: bridge.token,
        } : {}),
      },
      requestTimeoutMs: 30_000,
      shutdownTimeoutMs: 5_000,
    },
    onSnapshot: options.onSnapshot,
    onShutdown: () => bridge?.close(),
    ...(options.resolveArtifact ? { resolveArtifact: options.resolveArtifact } : {}),
  });
}
