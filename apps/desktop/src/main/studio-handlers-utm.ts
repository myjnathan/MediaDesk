import { UtmStoreError } from "../../../../packages/core/src/studio/utm-store.ts";
import { resolveDraftSource } from "./studio-guardrail.ts";
import {
  StudioRequestError,
  fail,
  isPlatform,
  isRecord,
  ok,
  type StudioHandler,
  type StudioInputContext,
} from "./studio-support.ts";

export function createUtmHandlers(context: StudioInputContext): Record<string, StudioHandler> {
  const getConfig: StudioHandler = async (payload) => {
    if (payload !== undefined && payload !== null && !isRecord(payload)) {
      return fail("INVALID_PAYLOAD");
    }
    const record = isRecord(payload) ? payload : {};
    if (record.platform !== undefined && !isPlatform(record.platform)) {
      return fail("INVALID_PAYLOAD");
    }
    if (!context.utmStore) return fail("INTERNAL_ERROR");
    try {
      const presets = record.platform
        ? [await context.utmStore.get(record.platform)]
        : await context.utmStore.list();
      return ok({ presets });
    } catch {
      return fail("INTERNAL_ERROR");
    }
  };

  const saveConfig: StudioHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    if (!context.utmStore) return fail("INTERNAL_ERROR");
    try {
      const preset = await context.utmStore.save(payload);
      return ok({ preset });
    } catch (error) {
      if (error instanceof UtmStoreError && error.code === "INVALID_CONFIG") {
        return fail("UTM_INVALID_CONFIG", error.message);
      }
      return fail("INTERNAL_ERROR");
    }
  };

  const preview: StudioHandler = async (payload) => {
    if (!isRecord(payload) || !isPlatform(payload.platform)) return fail("INVALID_PAYLOAD");
    if (!context.utmStore) return fail("INTERNAL_ERROR");
    try {
      const source = await resolveDraftSource(context.runtime, payload);
      const preset = await context.utmStore.get(payload.platform);
      const tagged = await context.utmStore.tagMarkdown(source.markdown, payload.platform);
      return ok({
        platform: payload.platform,
        enabled: preset.enabled,
        links: tagged.links,
        warnings: tagged.warnings,
      });
    } catch (error) {
      if (error instanceof StudioRequestError) return fail(error.code);
      if (error instanceof UtmStoreError) return fail("INTERNAL_ERROR");
      return fail("INTERNAL_ERROR");
    }
  };

  return {
    "studio:utm-config-get": getConfig,
    "studio:utm-config-save": saveConfig,
    "studio:utm-preview": preview,
  };
}
