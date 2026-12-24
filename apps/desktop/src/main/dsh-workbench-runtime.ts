import { accessSync, constants, readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Versioned runtime shipped as MediaDesk read-only application resources. */
export const PINNED_DSH_RUNTIME = Object.freeze({
  schemaVersion: 1,
  packageName: "@deepseek-ai/dsh",
  dshVersion: "0.3.0-rc.4",
  nodeVersion: "v24.22.3",
  license: "MIT",
  expectedEntries: Object.freeze({
    node: "node/node_modules/node/bin/node",
    dsh: "dsh/node_modules/@deepseek-ai/dsh/lib/bin.js",
  }),
});

export interface DshRuntimePaths {
  readonly nodePath: string;
  readonly entryPath: string;
  readonly policyPath: string;
  readonly pluginPath: string;
}

export type RuntimeValidationCode =
  | "MANIFEST_UNREADABLE" | "MANIFEST_INVALID" | "VERSION_MISMATCH"
  | "NODE_VERSION_MISMATCH" | "TARGET_MISMATCH" | "PATH_MISMATCH"
  | "FILE_MISSING" | "NODE_NOT_EXECUTABLE" | "ENTRY_SIZE_MISMATCH";

export type RuntimeValidation =
  | { readonly ok: true; readonly version: string; readonly manifest: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly code: RuntimeValidationCode; readonly message: string };

const MANIFEST_KEYS = ["schemaVersion", "runtime", "package", "version", "license", "nodeVersion", "platform", "arch", "entry", "node", "dshBytes"] as const;

function invalid(code: RuntimeValidationCode, message: string): RuntimeValidation {
  return Object.freeze({ ok: false, code, message });
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative.length > 0 && !relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative);
}

/**
 * Validates the pinned official runtime before a workbench process is allowed
 * to start. It reads metadata and sizes only; it never executes a target.
 */
export function validatePinnedDshRuntime(resourcesRoot: string, paths: Pick<DshRuntimePaths, "nodePath" | "entryPath">): RuntimeValidation {
  const root = path.resolve(resourcesRoot);
  const runtime = path.join(root, "runtime");
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path.join(runtime, "manifest.json"), "utf8"));
  } catch {
    return invalid("MANIFEST_UNREADABLE", "固定运行时 manifest 缺失或无法解析，请重新运行离线运行时打包。");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return invalid("MANIFEST_INVALID", "固定运行时 manifest 结构不合法。");
  const manifest = parsed as Record<string, unknown>;
  if (Object.keys(manifest).length !== MANIFEST_KEYS.length || MANIFEST_KEYS.some(key => !(key in manifest))) return invalid("MANIFEST_INVALID", "固定运行时 manifest 字段不完整或含未知字段。");
  if (manifest.schemaVersion !== PINNED_DSH_RUNTIME.schemaVersion || manifest.runtime !== "official DeepSeek Harness SDK"
    || manifest.package !== PINNED_DSH_RUNTIME.packageName || manifest.license !== PINNED_DSH_RUNTIME.license
    || manifest.entry !== PINNED_DSH_RUNTIME.expectedEntries.dsh || manifest.node !== PINNED_DSH_RUNTIME.expectedEntries.node
    || typeof manifest.dshBytes !== "number" || !Number.isSafeInteger(manifest.dshBytes) || manifest.dshBytes <= 0) {
    return invalid("MANIFEST_INVALID", "固定运行时 manifest 标识、许可、入口或字节数不合法。");
  }
  if (manifest.version !== PINNED_DSH_RUNTIME.dshVersion) return invalid("VERSION_MISMATCH", `运行时版本必须固定为 ${PINNED_DSH_RUNTIME.dshVersion}。`);
  if (manifest.nodeVersion !== PINNED_DSH_RUNTIME.nodeVersion) return invalid("NODE_VERSION_MISMATCH", `随包 Node 必须固定为 ${PINNED_DSH_RUNTIME.nodeVersion}。`);
  if (manifest.platform !== process.platform || manifest.arch !== process.arch) return invalid("TARGET_MISMATCH", "固定运行时目标平台与当前主机不一致。");
  const expectedNode = path.join(runtime, ...PINNED_DSH_RUNTIME.expectedEntries.node.split("/"));
  const expectedEntry = path.join(runtime, ...PINNED_DSH_RUNTIME.expectedEntries.dsh.split("/"));
  const nodePath = path.resolve(paths.nodePath);
  const entryPath = path.resolve(paths.entryPath);
  if (!isInside(root, nodePath) || !isInside(root, entryPath) || nodePath !== expectedNode || entryPath !== expectedEntry) {
    return invalid("PATH_MISMATCH", "运行时入口或 Node 不在固定的随包目录中。");
  }
  try {
    if (!statSync(nodePath).isFile() || !statSync(entryPath).isFile()) return invalid("FILE_MISSING", "固定运行时入口必须是实际文件。");
  } catch {
    return invalid("FILE_MISSING", "固定运行时入口或 Node 缺失。");
  }
  try {
    accessSync(nodePath, constants.X_OK);
  } catch {
    return invalid("NODE_NOT_EXECUTABLE", "随包 Node 没有执行权限。");
  }
  if (statSync(entryPath).size !== manifest.dshBytes) return invalid("ENTRY_SIZE_MISMATCH", "官方 DSH 入口尺寸与锁定 manifest 不一致。");
  return Object.freeze({ ok: true, version: manifest.version, manifest: Object.freeze({ ...manifest }) });
}
