import {
  executeBilingualStory, resolveAttachment, StoryExecutionError,
  type BilingualRunContext, type BilingualRunOutcome,
} from "./story-bilingual.ts";

/** Product-level story execution. Agent scheduling is owned by the bundled DSH kernel after migration. */
export async function runBilingualStory(ctx: BilingualRunContext): Promise<BilingualRunOutcome> {
  const { checkpoints, key, signal } = ctx;
  if (signal.aborted) return { ok: false, code: "EDIT_FAILED", message: "已停止，本次不会保存新作品。" };
  const attachment = await resolveAttachment(ctx.attachment);
  if ("error" in attachment) return { ok: false, ...attachment.error };
  const initialOp = checkpoints.beginOperation(key);
  let latestOp = initialOp;
  ctx.controls.setOperation(initialOp);
  const runtimeContext: BilingualRunContext = {
    ...ctx,
    controls: {
      ...ctx.controls,
      setOperation: (operation) => {
        latestOp = operation;
        ctx.controls.setOperation(operation);
      },
    },
  };
  try {
    const value = await executeBilingualStory(runtimeContext, attachment.material, initialOp);
    if (value.ok) checkpoints.clear(key);
    return value;
  } catch (error) {
    if (error instanceof StoryExecutionError && (error.code === "STORY_DISCARDED" || error.code === "STORY_CANCELLED")) {
      checkpoints.cancelOperation(key, latestOp.opId);
      return { ok: false, code: "EDIT_FAILED", message: error.message };
    }
    if (error instanceof StoryExecutionError) throw error.original ?? error;
    checkpoints.cancelOperation(key, latestOp.opId);
    throw error;
  }
}
