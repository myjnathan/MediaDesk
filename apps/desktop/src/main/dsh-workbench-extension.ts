import { spawn as spawnProcess } from "node:child_process";
import { cp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export interface PrepareDshWorkbenchExtensionOptions {
  readonly nodePath: string;
  readonly entryPath: string;
  readonly extensionSource: string;
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
  readonly timeoutMs?: number;
}
export interface PreparedDshWorkbenchExtension { readonly patchPath: string }

/** Initializes only the throwaway profile and installs the pinned read-only client extension. */
export async function prepareDshWorkbenchExtension(options: PrepareDshWorkbenchExtensionOptions): Promise<PreparedDshWorkbenchExtension> {
  const home = options.env.DSH_HOME;
  if (!home) throw Error("isolated DSH_HOME is required");
  await new Promise<void>((resolve, reject) => {
    const child = spawnProcess(options.nodePath, [options.entryPath, "--profile", "web", "--help"], {
      cwd: options.cwd, env: options.env, stdio: "ignore", detached: false, windowsHide: true,
    });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(Error("profile initialization timed out")); }, options.timeoutMs ?? 10_000);
    child.once("error", () => finish(Error("profile initialization failed to spawn")));
    child.once("exit", code => {
      if (code === 0) finish();
      else finish(Error(`profile initialization exited ${String(code)}`));
    });
  });
  const installed = path.join(home, "profiles", "web", "node_modules", "@mediadesk", "dsh-web-extension");
  await mkdir(path.dirname(installed), { recursive: true });
  await cp(options.extensionSource, installed, { recursive: true, force: false, errorOnExist: true });
  const patchPath = path.join(options.cwd, "mediadesk-web-extension.overlay.yml");
  await writeFile(patchPath, "- insert:\n    - id: mediadesk-web-extension\n      name: '@mediadesk/dsh-web-extension'\n      config: {}\n", { encoding: "utf8", mode: 0o600 });
  return Object.freeze({ patchPath });
}
