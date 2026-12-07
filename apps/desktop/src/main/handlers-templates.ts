import {
  resolveTemplate,
  TemplateStoreError,
} from "../../../../packages/core/src/templates/index.ts";
import type {
  TemplateResolveResponse,
  TemplatesListResponse,
  TemplateSaveResponse,
  TemplateDeleteResponse,
} from "../shared/ipc-contract.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";

function failTemplate(error: unknown): ReturnType<typeof fail> {
  if (error instanceof TemplateStoreError) return fail("INVALID_PAYLOAD", error.message);
  return fail("INTERNAL_ERROR");
}

function readOptionalString(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : null;
}

export function createTemplatesHandlers(
  deps: DesktopIpcDependencies,
): Partial<IpcHandlers> {
  const store = () => deps.runtime?.templatesStore;

  return {
    "templates:list": async () => {
      const templates = store();
      if (!templates) return fail("INTERNAL_ERROR");
      try {
        return ok<TemplatesListResponse>({ templates: await templates.list() });
      } catch (error) {
        return failTemplate(error);
      }
    },

    "templates:save": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      if (typeof payload.body !== "string") return fail("INVALID_PAYLOAD");
      const id = readOptionalString(payload.id);
      const name = readOptionalString(payload.name);
      const description = readOptionalString(payload.description);
      if (id === null || name === null || description === null) return fail("INVALID_PAYLOAD");
      const templates = store();
      if (!templates) return fail("INTERNAL_ERROR");
      try {
        const input: { id?: string; name?: string; body: string; description?: string } = {
          body: payload.body,
        };
        if (id !== undefined) input.id = id;
        if (name !== undefined) input.name = name;
        if (description !== undefined) input.description = description;
        return ok<TemplateSaveResponse>({ template: await templates.save(input) });
      } catch (error) {
        return failTemplate(error);
      }
    },

    "templates:delete": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const id = nonEmptyString(payload.id);
      if (!id) return fail("INVALID_PAYLOAD");
      const templates = store();
      if (!templates) return fail("INTERNAL_ERROR");
      try {
        return ok<TemplateDeleteResponse>(await templates.remove(id));
      } catch (error) {
        return failTemplate(error);
      }
    },

    "templates:resolve": async (payload) => {
      if (!isRecord(payload) || typeof payload.template !== "string") {
        return fail("INVALID_PAYLOAD");
      }
      const title = readOptionalString(payload.title);
      const platform = readOptionalString(payload.platform);
      const selection = readOptionalString(payload.selection);
      const timeZone = readOptionalString(payload.timeZone);
      if (title === null || platform === null || selection === null || timeZone === null) {
        return fail("INVALID_PAYLOAD");
      }
      const variables: Record<string, unknown> = {};
      if (title !== undefined) variables.title = title;
      if (platform !== undefined) variables.platform = platform;
      if (selection !== undefined) variables.selection = selection;
      const result = resolveTemplate({
        template: payload.template,
        variables,
        now: deps.now ? deps.now() : new Date(),
        ...(timeZone !== undefined ? { timeZone } : {}),
      });
      if (!result.ok) return fail("INVALID_PAYLOAD", result.message);
      return ok<TemplateResolveResponse>({
        text: result.text,
        unknownVariables: result.unknownVariables,
        cursorOffset: result.cursorOffset,
        timeZone: result.timeZone,
      });
    },
  };
}
