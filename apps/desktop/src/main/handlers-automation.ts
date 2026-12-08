// IPC surface for automation rules: list, save/toggle/delete, dry-run preview
// and the execution log. Push/publish style actions never reach storage — the
// rule store returns INVALID_AUTOMATION_ACTION before anything is written.
import {
  AutomationError,
  type AutomationEngine,
  type AutomationStore,
} from "../../../../packages/core/src/automation/index.ts";
import { buildDraftContext } from "../../../../packages/core/src/automation/rules.ts";
import {
  MediaDeskRuntimeError,
  type MediaDeskRuntime,
} from "../../../../packages/core/src/facade/media-desk-runtime.ts";
import { fail, isRecord, nonEmptyString, ok } from "./ipc-result.ts";
import type { IpcResult } from "../shared/ipc-contract.ts";
import type { IpcHandler } from "./ipc-types.ts";

export interface AutomationHandlerDependencies {
  engine: AutomationEngine;
  store: AutomationStore;
  runtime: MediaDeskRuntime;
}

function failure(error: unknown): IpcResult<never> {
  if (error instanceof AutomationError) {
    return error.code === "INVALID_AUTOMATION_ACTION"
      ? fail("INVALID_AUTOMATION_ACTION", error.detail)
      : fail("INVALID_PAYLOAD", error.detail);
  }
  return fail("INTERNAL_ERROR");
}

export function createAutomationHandlers(
  deps: AutomationHandlerDependencies,
): Record<string, IpcHandler> {
  const listRules: IpcHandler = async () => {
    try {
      return ok({ rules: await deps.store.listRules() });
    } catch (error) {
      return failure(error);
    }
  };

  const saveRule: IpcHandler = async (payload) => {
    if (!isRecord(payload) || !isRecord(payload.rule)) return fail("INVALID_PAYLOAD");
    try {
      const rule = await deps.store.saveRule(payload.rule);
      return ok({ rule, rules: await deps.store.listRules() });
    } catch (error) {
      return failure(error);
    }
  };

  const toggleRule: IpcHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const id = nonEmptyString(payload.id);
    if (!id || typeof payload.enabled !== "boolean") return fail("INVALID_PAYLOAD");
    try {
      return ok({ rule: await deps.store.toggleRule(id, payload.enabled) });
    } catch (error) {
      return failure(error);
    }
  };

  const deleteRule: IpcHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const id = nonEmptyString(payload.id);
    if (!id) return fail("INVALID_PAYLOAD");
    try {
      return ok({ deleted: await deps.store.deleteRule(id) });
    } catch (error) {
      return failure(error);
    }
  };

  const preview: IpcHandler = async (payload) => {
    if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
    const draftId = nonEmptyString(payload.draftId);
    if (!draftId) return fail("INVALID_PAYLOAD");
    if (payload.title !== undefined && typeof payload.title !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    if (payload.markdown !== undefined && typeof payload.markdown !== "string") {
      return fail("INVALID_PAYLOAD");
    }
    let draft;
    try {
      draft = await deps.runtime.getDraft(draftId);
    } catch (error) {
      if (error instanceof MediaDeskRuntimeError && error.code === "draft_not_found") {
        return fail("DRAFT_NOT_FOUND");
      }
      return fail("INTERNAL_ERROR");
    }
    const patch: { title?: string; markdown?: string } = {};
    if (typeof payload.title === "string") patch.title = payload.title;
    if (typeof payload.markdown === "string") patch.markdown = payload.markdown;
    try {
      const executions = await deps.engine.preview(buildDraftContext(draft, patch));
      return ok({ executions });
    } catch (error) {
      return failure(error);
    }
  };

  const runLog: IpcHandler = async (payload) => {
    if (payload !== undefined && !isRecord(payload)) return fail("INVALID_PAYLOAD");
    let limit = 50;
    if (isRecord(payload) && payload.limit !== undefined) {
      if (typeof payload.limit !== "number" || !Number.isInteger(payload.limit) || payload.limit <= 0) {
        return fail("INVALID_PAYLOAD");
      }
      limit = payload.limit;
    }
    try {
      return ok({ executions: await deps.store.listExecutions(limit) });
    } catch (error) {
      return failure(error);
    }
  };

  return {
    "automation:list-rules": listRules,
    "automation:save-rule": saveRule,
    "automation:toggle-rule": toggleRule,
    "automation:delete-rule": deleteRule,
    "automation:preview": preview,
    "automation:run-log": runLog,
  };
}
