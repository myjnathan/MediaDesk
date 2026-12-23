import { storyTools } from "./story-tools.ts";
import { bilingualWorks } from "./bilingual-works.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { StoryCheckpointStore } from "./story-checkpoint.ts";

export function workHandlers(
  deps: DesktopIpcDependencies,
  focusToken?: () => number | null,
): Partial<IpcHandlers> {
  const checkpoints = deps.checkpoints ?? new StoryCheckpointStore(Date.now, deps.storage);
  const sharedDeps = { ...deps, checkpoints };
  const story = storyTools(sharedDeps);
  const bilingual = bilingualWorks(deps);
  return {
    "studio:works": async (payload) => {
      if (!deps.dataDir || !isRecord(payload)) return fail("INVALID_PAYLOAD");
      if (payload.op === "focus-token") return ok(focusToken?.() ?? null);
      if (payload.op === "story-status") return ok(await story.status());
      if (payload.op === "story-bilingual" || payload.op === "story-stop") return await story(payload);
      if (String(payload.op).startsWith("bilingual-")) return await bilingual(payload);
      return fail("INVALID_PAYLOAD");
    },
  };
}
