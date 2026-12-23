import { createCreatorAccount, getCreatorAccountState, selectCreatorAccount } from "./creator-account.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok } from "./ipc-result.ts";

export function creatorAccountHandlers(deps: DesktopIpcDependencies, revokePendingAuthority?: () => void): Partial<IpcHandlers> {
  return {
    "creator:accounts": async (payload) => {
      if (!isRecord(payload) || !deps.dataDir) return fail("INVALID_PAYLOAD");
      try {
        if (payload.op === "state") return ok(await getCreatorAccountState(deps.dataDir));
        if (payload.op === "select") {
          if (payload.id !== null && typeof payload.id !== "string") return fail("INVALID_PAYLOAD", "请选择有效的创作账号。");
          const selected = await selectCreatorAccount(deps.dataDir, payload.id);
          revokePendingAuthority?.();
          return ok(selected);
        }
        if (payload.op === "create") {
          if (typeof payload.name !== "string") return fail("INVALID_PAYLOAD", "请输入账号名称。");
          const created = await createCreatorAccount(deps.dataDir, payload.name);
          revokePendingAuthority?.();
          return ok(created);
        }
        return fail("INVALID_PAYLOAD", "未知的账号操作。");
      } catch (error) {
        const reason = error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message)
          ? error.message
          : "无法处理创作账号，请检查本地存储。";
        return fail("INVALID_PAYLOAD", reason);
      }
    },
  };
}
