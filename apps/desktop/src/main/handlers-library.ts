import {
  BUILT_IN_DRAFT_VIEWS,
  DraftViewStore,
  LibraryError,
  applyDraftView,
  buildDraftRows,
  normalizeGroupBy,
  normalizeSortRules,
  normalizeViewFilter,
  queueDraftSelection,
  type DraftRow,
  type DraftViewDefinition,
  type LibraryCategoryLookup,
  type LibraryDraft,
} from "../../../../packages/core/src/library/index.ts";
import { CONTENT_MIX_STORAGE_KEY } from "../../../../packages/core/src/schedule/index.ts";
import type {
  LibraryQueueSelectionResponse,
  LibraryRowsResponse,
  LibraryViewDeleteResponse,
  LibraryViewListResponse,
  LibraryViewSaveResponse,
} from "../shared/ipc-library-types.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";

const MAX_SELECTION = 200;

function makeViewStore(deps: DesktopIpcDependencies): DraftViewStore | null {
  return deps.storage ? new DraftViewStore({ storage: deps.storage }) : null;
}

function nowOf(deps: DesktopIpcDependencies): Date {
  return deps.now?.() ?? new Date();
}

function loadCategories(raw: unknown): LibraryCategoryLookup {
  const assignments: Record<string, Record<string, string>> = {};
  const labels: Record<string, string> = {};
  if (!isRecord(raw)) return { assignments, labels };
  if (isRecord(raw.platforms)) {
    const platforms = raw.platforms;
    for (const platform of Object.keys(platforms).sort()) {
      const targets = platforms[platform];
      if (!Array.isArray(targets)) continue;
      for (const target of targets as unknown[]) {
        if (!isRecord(target)) continue;
        const categoryId = typeof target.categoryId === "string" ? target.categoryId : "";
        const label = typeof target.label === "string" ? target.label : "";
        if (categoryId.length > 0 && label.length > 0 && !(categoryId in labels)) {
          labels[categoryId] = label;
        }
      }
    }
  }
  if (isRecord(raw.assignments)) {
    for (const [draftId, value] of Object.entries(raw.assignments)) {
      if (!isRecord(value)) continue;
      const byPlatform: Record<string, string> = {};
      for (const [platform, categoryId] of Object.entries(value)) {
        if (typeof categoryId === "string") byPlatform[platform] = categoryId;
      }
      assignments[draftId] = byPlatform;
    }
  }
  return { assignments, labels };
}

async function collectRows(deps: DesktopIpcDependencies): Promise<DraftRow[]> {
  if (!deps.runtime || !deps.scheduleStore) return [];
  const drafts: LibraryDraft[] = (await deps.runtime.listDrafts()).map((draft) => ({
    id: draft.id,
    title: draft.title,
    markdown: draft.markdown,
    createdAt: draft.createdAt,
    updatedAt: draft.updatedAt,
    sourceStatus: draft.status,
    ...(typeof draft.pushedAt === "string" ? { pushedAt: draft.pushedAt } : {}),
    ...(draft.platform ? { platform: draft.platform } : {}),
  }));
  const scheduleItems = await deps.scheduleStore.list();
  const categories = deps.storage
    ? loadCategories(await deps.storage.readJson(CONTENT_MIX_STORAGE_KEY))
    : { assignments: {}, labels: {} };
  const deadlines = deps.writingGoals ? (await deps.writingGoals.getState()).deadlines : {};
  return buildDraftRows({ drafts, scheduleItems, categories, deadlines });
}

function failLibrary(error: unknown): ReturnType<typeof fail> {
  if (error instanceof LibraryError) {
    if (error.code === "INVALID_VIEW") return fail("LIBRARY_INVALID_VIEW", error.detail);
    if (error.code === "VIEW_NOT_FOUND") return fail("LIBRARY_VIEW_NOT_FOUND", error.detail);
  }
  return fail("INTERNAL_ERROR");
}

async function resolveView(
  store: DraftViewStore,
  payload: Record<string, unknown>,
): Promise<DraftViewDefinition | null> {
  const rawId = payload.viewId;
  if (typeof rawId !== "string" || rawId.trim().length === 0) {
    return {
      id: "inline:rows",
      name: "临时视图",
      filter: {},
      sort: [],
      groupBy: null,
    };
  }
  const viewId = rawId.trim();
  const builtIn = BUILT_IN_DRAFT_VIEWS.find((view) => view.id === viewId);
  if (builtIn) return builtIn;
  const saved = await store.get(viewId);
  if (!saved) return null;
  return saved;
}

export function createLibraryHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  const store = makeViewStore(deps);

  return {
    "library:rows": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const base = await resolveView(store, payload);
        if (!base) return fail("INVALID_PAYLOAD", "unknown view");
        const view: DraftViewDefinition = {
          id: base.id,
          name: base.name,
          filter:
            payload.filter !== undefined ? normalizeViewFilter(payload.filter) : base.filter,
          sort: payload.sort !== undefined ? normalizeSortRules(payload.sort) : base.sort,
          groupBy:
            payload.groupBy !== undefined ? normalizeGroupBy(payload.groupBy) : base.groupBy,
          ...(base.builtIn ? { builtIn: true } : {}),
        };
        const result = applyDraftView(await collectRows(deps), view, nowOf(deps));
        return ok<LibraryRowsResponse>(result);
      } catch (error) {
        return failLibrary(error);
      }
    },

    "library:view-list": async () => {
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const response: LibraryViewListResponse = {
          builtIns: [...BUILT_IN_DRAFT_VIEWS],
          views: await store.list(),
        };
        return ok(response);
      } catch (error) {
        return failLibrary(error);
      }
    },

    "library:view-save": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const view = await store.save(payload);
        const response: LibraryViewSaveResponse = { view, views: await store.list() };
        return ok(response);
      } catch (error) {
        return failLibrary(error);
      }
    },

    "library:view-delete": async (payload) => {
      if (!isRecord(payload) || typeof payload.id !== "string") return fail("INVALID_PAYLOAD");
      if (!store) return fail("INTERNAL_ERROR");
      try {
        const response: LibraryViewDeleteResponse = await store.delete(payload.id);
        return ok(response);
      } catch (error) {
        return failLibrary(error);
      }
    },

    "library:queue-selection": async (payload) => {
      if (!isRecord(payload) || !Array.isArray(payload.draftIds)) return fail("INVALID_PAYLOAD");
      const { draftIds } = payload;
      if (draftIds.length === 0 || draftIds.length > MAX_SELECTION) return fail("INVALID_PAYLOAD");
      if (!draftIds.every((id) => typeof id === "string")) return fail("INVALID_PAYLOAD");
      if (!deps.scheduleQueue) return fail("LIBRARY_QUEUE_UNAVAILABLE");
      try {
        const result = await queueDraftSelection({
          draftIds: draftIds as string[],
          rows: await collectRows(deps),
          port: deps.scheduleQueue,
        });
        return ok<LibraryQueueSelectionResponse>(result);
      } catch (error) {
        return failLibrary(error);
      }
    },
  };
}
