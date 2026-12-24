import { randomUUID } from "node:crypto";
import { currentCreatorScopeId } from "./creator-account.ts";
import type { DshRuntimePaths, ProviderRoute } from "./dsh-chat-runtime.ts";
import { generateWithDsh } from "./dsh-story-runner.ts";
import { StructuredCandidateStore } from "./structured-candidate-store.ts";

interface StoryToolDeps {
  readonly dataDir: string;
  readonly paths: DshRuntimePaths;
  readonly provider: ProviderRoute;
  readonly secret: string;
  readonly storage: ConstructorParameters<typeof StructuredCandidateStore>[0];
}

/** Host side of the official story_generate tool: validate, generate with the official runtime, persist one candidate. */
export function createDshStoryTool(deps: StoryToolDeps): (input: unknown) => Promise<Record<string, unknown>> {
  return async (input) => {
    const goal = typeof input === "object" && input !== null && typeof (input as { goal?: unknown }).goal === "string"
      ? (input as { goal: string }).goal.trim() : "";
    if (goal.length < 1 || goal.length > 500) throw new Error("STORY_GOAL_INVALID");
    const accountId = await currentCreatorScopeId(deps.dataDir);
    const nonce = randomUUID();
    const result = await generateWithDsh(
      { dataDir: deps.dataDir, paths: deps.paths, provider: deps.provider, secret: deps.secret },
      {
        delegateId: `story-tool-${nonce}`,
        draftId: `用户故事目标：${goal}`,
        platform: "小红书图文",
        context: "",
        sources: [],
        signal: AbortSignal.timeout(150_000),
        intent: "creative",
        structured: {
          accountId,
          persist: async (candidate) => { await new StructuredCandidateStore(deps.storage).save(candidate); },
        },
      },
    );
    const candidate = result.structuredCandidate;
    if (!candidate) throw new Error("STORY_CANDIDATE_NOT_SAVED");
    return { status: "candidate_saved", candidateId: candidate.candidateId, title: candidate.payload.title, reviewRequired: true };
  };
}
