import {
  ChannelVariantError,
  validateChannelVariant,
} from "../../../../packages/core/src/studio/channel-variants.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import {
  fail,
  isPlatform,
  isRecord,
  nonEmptyString,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

function mapVariantError(error: unknown): IpcResult<never> {
  if (error instanceof ChannelVariantError) {
    return fail(error.code === "INVALID_VARIANT" ? "INVALID_VARIANT" : "INTERNAL_ERROR");
  }
  return fail("INTERNAL_ERROR");
}

export function createVariantHandlers(
  context: StudioInputContext,
): Record<string, StudioHandler> {
  const getVariant: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId || !isPlatform(payload.platform)) return fail("INVALID_PAYLOAD");
    const store = context.runtime.variantStore;
    if (!store) return fail("INTERNAL_ERROR");
    try {
      return ok({ variant: await store.get(draftId, payload.platform) });
    } catch (error) {
      return mapVariantError(error);
    }
  };

  const saveVariant: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    const { title, body, inheritTitle, inheritBody } = payload;
    if ((inheritTitle !== undefined && typeof inheritTitle !== "boolean") ||
        (inheritBody !== undefined && typeof inheritBody !== "boolean")) return fail("INVALID_PAYLOAD");
    if (!draftId || typeof title !== "string" || typeof body !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    const validation = validateChannelVariant({ platform: payload.platform, title, body });
    if (!validation.ok) return fail("INVALID_VARIANT", validation.message);
    const store = context.runtime.variantStore;
    if (!store) return fail("INTERNAL_ERROR");
    try {
      const variant = await store.save({ draftId, platform: validation.platform, title, body,
        inheritTitle: inheritTitle === true, inheritBody: inheritBody === true });
      return ok({ variant });
    } catch (error) {
      return mapVariantError(error);
    }
  };

  const removeVariant: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId || !isPlatform(payload.platform)) return fail("INVALID_PAYLOAD");
    const store = context.runtime.variantStore;
    if (!store) return fail("INTERNAL_ERROR");
    try {
      return ok({ removed: await store.remove(draftId, payload.platform) });
    } catch (error) {
      return mapVariantError(error);
    }
  };

  return {
    "studio:get-variant": getVariant,
    "studio:save-variant": saveVariant,
    "studio:remove-variant": removeVariant,
  };
}
