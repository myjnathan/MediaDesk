import { IdeaStore } from "../../../../packages/core/src/ideas/index.ts";
import type { IdeaStoreOptions } from "../../../../packages/core/src/ideas/index.ts";
import type { DesktopIpcDependencies } from "./ipc-types.ts";

export function createIdeasRuntime(deps: DesktopIpcDependencies): IdeaStore | null {
  if (!deps.storage || !deps.runtime || !deps.scheduleQueue) return null;
  const options: IdeaStoreOptions = {
    storage: deps.storage,
    createDraft: async (input) => ({ id: (await deps.runtime!.createDraft(input)).id }),
    queueNextSlot: (input) => deps.scheduleQueue!.queueNextSlot(input),
  };
  if (deps.now) options.now = deps.now;
  return new IdeaStore(options);
}
