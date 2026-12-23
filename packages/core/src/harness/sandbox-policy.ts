import fs from "node:fs/promises";
import path from "node:path";
import { HarnessWorkerError } from "./types.ts";

export type HarnessSandboxMode = "read-only" | "workspace-write";

export interface HarnessSandboxPolicy {
  mode?: HarnessSandboxMode;
  workspaceRoot: string;
  additionalWritableRoots?: string[];
}

export interface ResolvedSandboxPolicy {
  mode: HarnessSandboxMode;
  workspaceRoot: string;
  additionalWritableRoots: string[];
}

function invalidRoot(message: string): HarnessWorkerError {
  return new HarnessWorkerError("SANDBOX_INVALID_ROOT", message, false);
}

async function canonicalRoot(value: unknown, requireCanonical: boolean): Promise<string> {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0") ||
    /[*?,]/.test(value) || !path.isAbsolute(value)) {
    throw invalidRoot("sandbox root must be an absolute non-NUL path");
  }
  const absolute = path.resolve(value);
  let real: string;
  try {
    real = await fs.realpath(absolute);
    if (!(await fs.stat(real)).isDirectory()) throw invalidRoot("sandbox root must be a directory");
  } catch (error) {
    if (error instanceof HarnessWorkerError) throw error;
    throw invalidRoot("sandbox root is missing or unreadable");
  }
  if (requireCanonical && real !== absolute) {
    throw new HarnessWorkerError("SANDBOX_ROOT_CHANGED", "sandbox root was replaced by a symlink", false);
  }
  if (/[*?,]/.test(real)) throw invalidRoot("sandbox root contains a permission wildcard or separator");
  return real;
}

export async function resolveSandboxPolicy(
  input: HarnessSandboxPolicy,
  options: { requireCanonical?: boolean } = {},
): Promise<ResolvedSandboxPolicy> {
  const mode = input.mode ?? "read-only";
  if (mode !== "read-only" && mode !== "workspace-write") {
    throw new HarnessWorkerError("SANDBOX_INVALID_MODE", "unsupported sandbox mode", false);
  }
  const roots = input.additionalWritableRoots ?? [];
  if (!Array.isArray(roots)) throw invalidRoot("additionalWritableRoots must be an array");
  const workspaceRoot = await canonicalRoot(input.workspaceRoot, options.requireCanonical === true);
  const additional = new Set<string>();
  for (const root of roots) {
    const resolved = await canonicalRoot(root, options.requireCanonical === true);
    if (resolved !== workspaceRoot) additional.add(resolved);
  }
  return { mode, workspaceRoot, additionalWritableRoots: [...additional] };
}
