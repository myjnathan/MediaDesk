import { offlineRe } from "../shared/story-intent.ts";
import { searchNeed } from "./creator-search.ts";
import { BriefingUpstreamError } from "../core/briefing-engine.ts";
import { readCreatorSettings, restrictedCreatorGoal } from "./creator-tools.ts";
import { currentCreatorAccountId } from "./creator-account.ts";
import { accountLocation, assertNoSymlinks, readLibraryDoc } from "./creator-library-store.ts";
import { readWikiDoc } from "./creator-wiki-store.ts";
import { runBilingualStory } from "./story-runtime.ts";
import { fail, ok } from "./ipc-result.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import { readLlmSettings } from "./studio-support.ts";
import { resolveDshRuntimePaths } from "./dsh-chat-runtime.ts";
import { getProviderSecret, listLlmProviders } from "./llm-provider-store.ts";
import {
  StoryCheckpointStore, createStoryPlan, planSnapshot, storyFingerprint,
  type CheckpointOperation, type StoryPlan,
} from "./story-checkpoint.ts";

function failure(err: unknown) {
  if (err instanceof BriefingUpstreamError) {
    if (err.reason === "timeout") return "模型响应超时。请稍后重试，或在「API 与密钥」中换用更快的模型。";
    if (err.reason === "network") return "无法连接模型，请检查网络和模型服务地址。";
    if ([401, 403].includes(err.status)) return "模型鉴权失败，请在「API 与密钥」中检查密钥和访问权限。";
    if (err.status === 429) return "模型服务限流或额度不足，请检查用量后重试。";
    if (err.status === 402) return "模型服务要求付费，请检查可用余额。";
    if (err.status >= 400) return "模型服务返回错误（" + err.status + "），请核对模型和服务地址。";
    return "模型没有返回可用内容，请检查接口格式。";
  }
  if (err instanceof Error && err.message === "source") return "资料不足或引文无法核对，未保存成品。";
  if (err instanceof Error && err.message === "layout") return "自动修正后画面仍未通过检查，请更换模型或简化主题。";
  if (err instanceof Error && err.message === "completion") return "模型结果已返回，但完成记录未保存；请核对模型用量后明确确认重试。";
  if (err instanceof Error && "code" in err && ["EACCES", "ENOSPC", "EROFS"].includes(String(err.code))) return "本机写入失败，请检查存储空间与文件权限。";
  return "创作中断，未保存新作品。请重试。";
}

async function attachmentBlocked(dataDir: string, attachment: unknown): Promise<string | null> {
  if (!attachment || typeof attachment !== "object" || Array.isArray(attachment)) return null;
  const record = attachment as Record<string, unknown>;
  const folderIds = new Set<string>();
  if (typeof record.folderId === "string") folderIds.add(record.folderId);
  if (Array.isArray(record.folderIds)) for (const value of record.folderIds) if (typeof value === "string") folderIds.add(value);
  const topicId = typeof record.topicId === "string" ? record.topicId : undefined;
  const hasAccount = "accountId" in record && record.accountId !== undefined;
  if (folderIds.size === 0 && !topicId && !hasAccount) return null;
  try {
    const accountId = await currentCreatorAccountId(dataDir);
    if (hasAccount && (record.accountId ?? null) !== accountId) {
      return "本次引用来自其他创作身份，请重新选择资料。";
    }
    if (folderIds.size === 0 && !topicId) return null;
    const libraryLocation = accountLocation(dataDir, "library.json", accountId);
    await assertNoSymlinks(libraryLocation);
    const library = await readLibraryDoc(libraryLocation.file);
    const active = new Set(library.folders.filter((folder) => !folder.revokedAt).map((folder) => folder.id));
    if (topicId) {
      const wikiLocation = accountLocation(dataDir, "wiki.json", accountId);
      await assertNoSymlinks(wikiLocation);
      const wiki = await readWikiDoc(wikiLocation.file);
      const topic = wiki.topics.find((item) => item.id === topicId);
      if (!topic) return "引用的专题已不可用，请重新选择资料。";
      for (const citation of topic.citations) {
        if (!active.has(citation.folderId)) return "引用的资料已撤销授权或不属于当前身份，请重新选择资料。";
      }
      if (topic.excludedCitations > 0) {
        return "引用的专题依据已撤销授权，请重新选择资料。";
      }
    }
    for (const id of folderIds) {
      if (!active.has(id)) return "引用的资料已撤销授权或不属于当前身份，请重新选择资料。";
    }
    return null;
  } catch {
    return "无法核对引用的资料，请重新选择资料。";
  }
}

export function storyTools(deps: DesktopIpcDependencies) {
  let active: AbortController | undefined;
  let activeKey: string | undefined;
  let activeOp: CheckpointOperation | undefined;
  let plan: StoryPlan | undefined;
  const checkpoints = deps.checkpoints ?? new StoryCheckpointStore(Date.now, deps.storage);
  const handler = async (input: Record<string, unknown>) => {
    if (input.op === "story-stop") {
      if (activeKey && activeOp) checkpoints.cancelOperation(activeKey, activeOp.opId);
      active?.abort();
      return ok(true);
    }
    if (input.op !== "story-bilingual") return fail("INVALID_PAYLOAD");
    const settings = readLlmSettings(deps.vault);
    const goal = input.goal;
    if (typeof goal !== "string" || !goal.trim() || goal.length > 1500 || !deps.dataDir) return fail("INVALID_PAYLOAD");
    const blocked = await attachmentBlocked(deps.dataDir, input.attachment);
    if (blocked) return fail("EDIT_FAILED", blocked);
    if (restrictedCreatorGoal(goal)) {
      return fail("EDIT_FAILED", offlineRe.test(goal.replace(/\s/g, "")) ? "已遵守本地限制。新主题需要调用模型，请改用离线示例。" : "私人内容仅在本机处理，未调用模型或检索。");
    }
    const creator = await readCreatorSettings(deps);
    if (creator.searchMode === "off") return fail("EDIT_FAILED", "已关闭联网检索，未调用模型或检索。请先在「设置 → 工具中心 → 联网检索」中开启。");
    if (!settings?.model) return fail("MISSING_API_KEY", "请先在设置中配置模型。");
    if (active) return fail("REQUEST_CONFLICT", "仍有任务执行中，请稍后再试。");
    const controller = new AbortController();
    active = controller;
    let key = "";
    const signal = controller.signal;
    const need = searchNeed(goal);
    const attachmentKind = input.attachment === undefined ? "none" :
      input.attachment && typeof input.attachment === "object" && "localText" in input.attachment ? "local" : "mcp";
    plan = createStoryPlan({ intent: need === "none" ? "local" : "public", searchNeed: need, attachment: attachmentKind });
    try {
      const accountId = await currentCreatorAccountId(deps.dataDir);
      key = storyFingerprint("bilingual:" + goal, input.attachment, accountId);
      activeKey = key;
      const saved = checkpoints.peek(key);
      if ((saved?.status === "unknown" || saved?.status === "pending") && input.confirmRetry !== true) {
        return fail("CONFIRM_RETRY_REQUIRED", "上次模型请求结果未知，可能已经计费。为避免重复扣费已停止自动重试，请核对模型用量后明确选择重试。");
      }
      if (!deps.officialStory) {
        const { app } = await import("electron");
        const paths = resolveDshRuntimePaths({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath });
        const provider = listLlmProviders(deps.vault).providers.find(item => item.isActive);
        const secret = provider ? getProviderSecret(deps.vault, provider.id) : "";
        if (paths && provider && secret.trim()) deps.officialStory = { dataDir: deps.dataDir, paths, provider, secret };
      }
      if (!deps.officialStory) {
        return fail("EDIT_FAILED", "官方DSH故事运行时尚未配置，请核对官方路径、激活模型与密钥；未回退旧模型。");
      }
      const outcome = await runBilingualStory({
        deps, goal, attachment: input.attachment, settings, checkpoints, key, accountId, signal, need, plan, confirmRetry: input.confirmRetry === true,
        controls: {
          setOperation: next => { activeOp = next; },
          setPhase: () => {},
          setModelInFlight: () => {},
        },
      });
      if (!outcome.ok) return fail(outcome.code, outcome.message);
      return ok({ ...outcome.data, plan: planSnapshot(plan) });
    } catch (err) {
      const unknown = Boolean(!signal.aborted && key && checkpoints.peek(key)?.status === "unknown");
      return fail(unknown ? "CONFIRM_RETRY_REQUIRED" : "EDIT_FAILED", signal.aborted ? "已停止，本次不会保存新作品。" : failure(err));
    } finally {
      plan = undefined; active = undefined; activeKey = undefined; activeOp = undefined;
    }
  };
  return Object.assign(handler, {
    async status() {
      if (!activeKey || !activeOp || !active) return null;
      return {
        status: "running",
        steps: [{ id: "bilingual", title: "双语故事生成", status: "running", attempts: 1 }],
      };
    },
  });
}
