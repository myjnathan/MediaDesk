import { creatorResearch, creatorTurn } from "./creator-tools.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";
import type { DelegateRunner } from "./background-delegate.ts";
import { generateWithDsh, type DshStoryConfig } from "./dsh-story-runner.ts";
import { StructuredCandidateStore } from "./structured-candidate-store.ts";
import { CREATOR_BUILTIN_ACCOUNT_SCOPE } from "../shared/creator-account.ts";

export function createBackgroundDelegateRunner(deps: DesktopIpcDependencies, officialDraft?: DshStoryConfig | null): DelegateRunner {
  if (!officialDraft) {
    const unavailable: DelegateRunner = async () => {
      throw new Error("官方DSH后台运行时尚未配置，不回退旧模型。");
    };
    Object.defineProperties(unavailable, { abortOnPause: { value: true }, directExecution: { value: true } });
    return unavailable;
  }
  const runner: DelegateRunner = async ({ delegate, step, signal, prior }) => {
    if (step === "research") {
      const research = await creatorResearch(deps, delegate.draftId, signal);
      signal.throwIfAborted();
      return {
        sources: research.sources.slice(0, 5),
        query: research.query,
        notice: research.notice,
        context: research.context,
      };
    }
    signal.throwIfAborted();
    const accountId = delegate.accountId ?? CREATOR_BUILTIN_ACCOUNT_SCOPE;
    const priorContext = prior?.context ?? "";
    const priorSources = prior?.sources ?? [];
    const turn = priorContext || priorSources.length > 0
      ? null
      : await creatorTurn(deps, delegate.draftId, delegate.platform, signal, true, false, delegate.accountId);
    signal.throwIfAborted();
    return await generateWithDsh(officialDraft, {
      delegateId: delegate.id, draftId: delegate.draftId, platform: delegate.platform, signal,
      context: priorContext || turn?.context || "", sources: priorSources.length > 0 ? priorSources : (turn?.sources ?? []),
      structured: {
        accountId,
        persist: async envelope => { await new StructuredCandidateStore(deps.storage).save(envelope); },
      },
    });
  };
  Object.defineProperties(runner, { abortOnPause: { value: true }, directExecution: { value: true } });
  return runner;
}
