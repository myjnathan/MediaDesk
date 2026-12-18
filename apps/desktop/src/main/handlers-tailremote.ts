import path from "node:path";
import {
  defaultCliRunner,
  fetchLocalTailRemoteStatus,
  installTailRemoteMac,
  isValidWakeTarget,
  manageTailRemoteDisplayApi,
  normalizeTailRemoteStatus,
  resolveTailRemoteBinary,
  updateTailRemoteDirectApi,
  type CliRunner,
  type TailRemoteDirectInput,
  type TailRemoteDisplayInput,
  type TailRemoteStatus,
  type TailRemoteWakeResult,
} from "../../../../packages/core/src/tailremote/index.ts";
import type { DesktopIpcDependencies, IpcHandlers } from "./ipc-types.ts";
import { fail, isRecord, ok, readOptionalRecord } from "./ipc-result.ts";

export interface TailRemoteHandlerOverrides {
  fetchImpl?: typeof fetch;
  runner?: CliRunner;
  resolveBinary?: () => Promise<string | null>;
  baseUrl?: string;
}

type TailRemoteHandlers = Partial<
  Pick<
    IpcHandlers,
    | "tailremote:status"
    | "tailremote:install"
    | "tailremote:start"
    | "tailremote:stop"
    | "tailremote:open-app"
    | "tailremote:direct"
    | "tailremote:display"
    | "tailremote:wake"
  >
>;

export function createTailRemoteHandlers(
  deps: DesktopIpcDependencies,
  overrides: TailRemoteHandlerOverrides = {},
): TailRemoteHandlers {
  const runner = overrides.runner ?? defaultCliRunner;
  const httpOptions = {
    ...(overrides.baseUrl ? { baseUrl: overrides.baseUrl } : {}),
    ...(overrides.fetchImpl ? { fetchImpl: overrides.fetchImpl } : {}),
  };
  const findBinary = overrides.resolveBinary ?? (() => resolveTailRemoteBinary({ runner }));

  const readStatus = async (): Promise<TailRemoteStatus> => {
    const binaryPath = await findBinary();
    const raw = await fetchLocalTailRemoteStatus(httpOptions);
    return normalizeTailRemoteStatus(raw, {
      installed: Boolean(binaryPath) || raw !== null,
      binaryPath,
    });
  };

  return {
    "tailremote:status": async () => {
      try {
        return ok(await readStatus());
      } catch {
        return fail("INTERNAL_ERROR", "无法读取 TailRemote 状态");
      }
    },

    "tailremote:install": async () => {
      try {
        const result = await installTailRemoteMac({
          fetchImpl: overrides.fetchImpl,
          runner,
        });
        const status = await readStatus();
        return ok({ ...result, status });
      } catch (error) {
        const message = error instanceof Error ? error.message : "安装 TailRemote 失败";
        return fail("INTERNAL_ERROR", message);
      }
    },

    "tailremote:start": async () => {
      const binaryPath = await findBinary();
      if (!binaryPath) {
        return fail("COMPANION_UNAVAILABLE", "尚未安装 TailRemote，请先点击「一键安装」。");
      }
      const res = await runner(binaryPath, ["start"], 25_000);
      const status = await readStatus();
      if (res.exitCode !== 0 && !status.running) {
        const detail = (res.stderr || res.stdout).trim();
        return fail("INTERNAL_ERROR", detail || "启动 TailRemote 失败");
      }
      return ok(status);
    },

    "tailremote:stop": async () => {
      const binaryPath = await findBinary();
      if (!binaryPath) {
        return ok(await readStatus());
      }
      await runner(binaryPath, ["stop"], 10_000);
      return ok(await readStatus());
    },

    "tailremote:open-app": async () => {
      const binaryPath = await findBinary();
      if (!binaryPath) {
        if (deps.openExternal) {
          await deps.openExternal("https://github.com/LewisOrton/tailremote/releases/latest");
          return ok({ opened: true, mode: "download" });
        }
        return fail("COMPANION_UNAVAILABLE", "尚未安装 TailRemote。");
      }
      if (process.platform === "darwin") {
        const appBundle = binaryPath.includes(".app/Contents/MacOS/")
          ? binaryPath.slice(0, binaryPath.indexOf(".app/") + 4)
          : path.dirname(binaryPath);
        await runner("open", ["-a", appBundle], 10_000);
      } else {
        await runner(binaryPath, [], 5_000);
      }
      return ok({ opened: true, mode: "app" });
    },

    "tailremote:direct": async (payload) => {
      const record = readOptionalRecord(payload);
      if (!record) return fail("INVALID_PAYLOAD");
      const input: TailRemoteDirectInput = {};
      if (record.enabled !== undefined) {
        if (typeof record.enabled !== "boolean") return fail("INVALID_PAYLOAD");
        input.enabled = record.enabled;
      }
      if (record.port !== undefined) {
        if (
          typeof record.port !== "number" ||
          !Number.isInteger(record.port) ||
          record.port < 1024 ||
          record.port > 65_535 ||
          record.port === 7443 ||
          record.port === 17581
        ) {
          return fail("INVALID_PAYLOAD", "直连端口须在 1024–65535 之间（不能为 7443 或 17581）");
        }
        input.port = record.port;
      }
      if (record.rotateToken === true) input.rotateToken = true;

      const apiResult = await updateTailRemoteDirectApi(input, httpOptions);
      if (!apiResult.ok && apiResult.notRunning) {
        const binaryPath = await findBinary();
        if (!binaryPath) {
          return fail("COMPANION_UNAVAILABLE", "尚未安装 TailRemote。");
        }
        const args = input.rotateToken
          ? ["direct", "rotate-token"]
          : input.enabled === false
            ? ["direct", "off"]
            : ["direct", "on", ...(input.port ? ["--port", String(input.port)] : [])];
        const cli = await runner(binaryPath, args, 10_000);
        if (cli.exitCode !== 0) {
          return fail("INTERNAL_ERROR", (cli.stderr || cli.stdout).trim() || "更新直连设置失败");
        }
      } else if (!apiResult.ok) {
        return fail("INTERNAL_ERROR", apiResult.error);
      }
      return ok(await readStatus());
    },

    "tailremote:display": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const action = payload.action;
      if (action !== "add" && action !== "remove") return fail("INVALID_PAYLOAD");
      const input: TailRemoteDisplayInput = { action };
      if (action === "add") {
        const width = typeof payload.width === "number" ? payload.width : 1920;
        const height = typeof payload.height === "number" ? payload.height : 1080;
        if (width < 800 || width > 7680 || height < 600 || height > 4320) {
          return fail("INVALID_PAYLOAD", "虚拟屏分辨率超出支持范围");
        }
        input.width = Math.round(width);
        input.height = Math.round(height);
        input.hiDPI = payload.hiDPI !== false;
      } else if (typeof payload.id === "string" && payload.id.trim().length > 0) {
        input.id = payload.id.trim();
      }

      const apiResult = await manageTailRemoteDisplayApi(input, httpOptions);
      if (!apiResult.ok) {
        return fail(apiResult.notRunning ? "COMPANION_NOT_RUNNING" : "INTERNAL_ERROR", apiResult.error);
      }
      return ok(await readStatus());
    },

    "tailremote:wake": async (payload) => {
      if (!isRecord(payload)) return fail("INVALID_PAYLOAD");
      const target = typeof payload.target === "string" ? payload.target.trim() : "";
      if (!isValidWakeTarget(target)) {
        return fail("INVALID_PAYLOAD", "请输入合法的 Tailnet 设备名或 MAC 地址（XX:XX:XX:XX:XX:XX）");
      }
      const binaryPath = await findBinary();
      if (!binaryPath) {
        return fail("COMPANION_UNAVAILABLE", "尚未安装 TailRemote，请先点击「一键安装」。");
      }
      const cli = await runner(binaryPath, ["wake", target], 15_000);
      if (cli.exitCode !== 0) {
        return fail("INTERNAL_ERROR", (cli.stderr || cli.stdout).trim() || `无法唤醒 ${target}`);
      }
      const result: TailRemoteWakeResult = {
        sent: true,
        target,
        message: cli.stdout.trim() || `已向 ${target} 发送 Wake-on-LAN 唤醒包。`,
      };
      return ok(result);
    },
  };
}
