import { currentCreatorAccountId } from "./creator-account.ts";
import { creatorLibrary } from "./creator-library.ts";
import { creatorWiki } from "./creator-wiki.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";

const LIBRARY_OPS = new Set([
  "state", "folders", "attach", "revoke", "browse", "read", "note", "changes", "search", "recall",
  "organize",
]);
const WIKI_OPS = new Set([
  "wiki-list", "wiki-read", "wiki-create", "wiki-opinion", "wiki-refresh", "wiki-recall",
]);

function failureReason(error: unknown): string {
  return error instanceof Error && /^[一-鿿]/.test(error.message)
    ? error.message
    : "无法处理资料库操作，请检查本地文件与权限。";
}

export function libraryHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  return {
    "creator:library": async (payload) => {
      if (!isRecord(payload) || !deps.dataDir) return fail("INVALID_PAYLOAD");
      const op = typeof payload.op === "string" ? payload.op : "";
      if (!LIBRARY_OPS.has(op) && !WIKI_OPS.has(op) && op !== "references") {
        return fail("INVALID_PAYLOAD", "未知的资料库操作。");
      }
      try {
        const accountId = await currentCreatorAccountId(deps.dataDir);
        if (op === "attach") {
          const given = typeof payload.path === "string" ? payload.path : "";
          if (given.trim().length === 0 && deps.pickLibraryFolder) {
            const picked = await deps.pickLibraryFolder();
            if (!picked) return ok({ canceled: true });
            return ok(await creatorLibrary(deps.dataDir, { ...payload, path: picked, accountId }));
          }
          return ok(await creatorLibrary(deps.dataDir, { ...payload, accountId }));
        }
        if (LIBRARY_OPS.has(op)) {
          return ok(await creatorLibrary(deps.dataDir, { ...payload, accountId }));
        }
        const wikiOp = op === "references" ? "references" : op.slice("wiki-".length);
        return ok(await creatorWiki(deps.dataDir, { ...payload, op: wikiOp, accountId }));
      } catch (error) {
        return fail("INVALID_PAYLOAD", failureReason(error));
      }
    },
  };
}
