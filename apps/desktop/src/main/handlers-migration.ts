import { migrateLegacyLibrary, MigrationInputError } from "./library-migration.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";

export function libraryMigrationHandlers(deps: DesktopIpcDependencies): Partial<IpcHandlers> {
  return {
    "library:migrate": async (payload) => {
      if (!isRecord(payload) || payload.op !== "migrate" || !deps.dataDir) {
        return fail("INVALID_PAYLOAD", "请填写旧库数据目录。");
      }
      const simulateEnospc = process.env.MEDIADESK_E2E === "1" && process.env.MEDIADESK_E2E_MIGRATION_ENOSPC === "1";
      try {
        return ok(await migrateLegacyLibrary(deps.dataDir, payload.source, simulateEnospc ? { failAfterFiles: 1 } : undefined));
      } catch (error) {
        if (error instanceof MigrationInputError) return fail("INVALID_PAYLOAD", error.message);
        return fail("INTERNAL_ERROR", "迁移未完成，旧库未被修改。");
      }
    },
  };
}
