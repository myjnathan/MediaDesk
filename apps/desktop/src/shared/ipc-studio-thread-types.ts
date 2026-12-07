import type { ThreadPlan } from "../../../../packages/core/src/studio/thread-split.ts";

export type { ThreadPost, ThreadPlan } from "../../../../packages/core/src/studio/thread-split.ts";
export {
  X_THREAD_DEFAULT_LIMIT,
  THREAD_LIMIT_BOUNDS,
  composeThreadPlan,
  joinThreadPosts,
} from "../../../../packages/core/src/studio/thread-split.ts";

export interface StudioThreadPlanRequest {
  draftId?: string;
  markdown?: string;
  limit?: number;
  numbering?: boolean;
}

export type StudioThreadPlanResponse = ThreadPlan;
