import { execFile } from "node:child_process";

export const DEFAULT_KEYCHAIN_TIMEOUT_MS = 3000;
const KEYCHAIN_NOT_FOUND_EXIT_CODE = 44;

export type KeychainExecError = (Error & { code?: string | number | null }) | null;

export type KeychainExecCallback = (
  error: KeychainExecError,
  stdout: string,
  stderr: string,
) => void;

export type KeychainExecFile = (
  file: string,
  args: string[],
  options: { timeout: number; encoding: "utf8" },
  callback: KeychainExecCallback,
) => unknown;

export class KeychainError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(`KeychainError: ${code}: ${message}`);
    this.name = "KeychainError";
    this.code = code;
  }
}

export interface GenericPasswordQuery {
  service: string;
  account: string;
  platform?: string;
  timeoutMs?: number;
  execFileImpl?: KeychainExecFile;
  securityBinary?: string;
}

export interface WriteGenericPasswordInput extends GenericPasswordQuery {
  password: string;
}

const defaultExecFile: KeychainExecFile = (file, args, options, callback) => {
  execFile(file, args, options, (error, stdout, stderr) => {
    callback(error, stdout, stderr);
  });
};

export function readGenericPassword(query: GenericPasswordQuery): Promise<string | null> {
  const platform = query.platform ?? process.platform;
  if (platform !== "darwin") return Promise.resolve(null);
  if (!query.service || !query.account) {
    return Promise.reject(
      new KeychainError("invalid_query", "service and account are required"),
    );
  }

  const timeoutMs = query.timeoutMs ?? DEFAULT_KEYCHAIN_TIMEOUT_MS;
  const exec = query.execFileImpl ?? defaultExecFile;
  const securityBinary = query.securityBinary ?? "security";

  return new Promise<string | null>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new KeychainError(
          "keychain_timeout",
          `Keychain lookup exceeded ${timeoutMs}ms`,
        ),
      );
    }, timeoutMs);

    const finish = (error: KeychainExecError, stdout: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        if (Number(error.code) === KEYCHAIN_NOT_FOUND_EXIT_CODE) {
          resolve(null);
          return;
        }
        reject(new KeychainError("keychain_error", "Keychain lookup failed"));
        return;
      }
      const password = stdout.replace(/\r?\n$/, "");
      resolve(password.length > 0 ? password : null);
    };

    try {
      exec(
        securityBinary,
        ["find-generic-password", "-s", query.service, "-a", query.account, "-w"],
        { timeout: timeoutMs, encoding: "utf8" },
        (error, stdout) => finish(error, stdout),
      );
    } catch (error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new KeychainError(
          "keychain_error",
          error instanceof Error ? error.message : "Keychain lookup failed",
        ),
      );
    }
  });
}

export function writeGenericPassword(input: WriteGenericPasswordInput): Promise<boolean> {
  const platform = input.platform ?? process.platform;
  if (platform !== "darwin") return Promise.resolve(false);
  if (!input.service || !input.account || !input.password) {
    return Promise.reject(new KeychainError("invalid_query", "service, account, and password are required"));
  }

  const timeoutMs = input.timeoutMs ?? DEFAULT_KEYCHAIN_TIMEOUT_MS;
  const exec = input.execFileImpl ?? defaultExecFile;
  const securityBinary = input.securityBinary ?? "security";

  return new Promise<boolean>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new KeychainError("keychain_timeout", `Keychain write exceeded ${timeoutMs}ms`));
    }, timeoutMs);

    const finish = (error: KeychainExecError): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        reject(new KeychainError("keychain_error", "Keychain write failed"));
        return;
      }
      resolve(true);
    };

    try {
      exec(
        securityBinary,
        ["add-generic-password", "-U", "-s", input.service, "-a", input.account, "-w", input.password],
        { timeout: timeoutMs, encoding: "utf8" },
        (error) => finish(error),
      );
    } catch (error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new KeychainError("keychain_error", error instanceof Error ? error.message : "Keychain write failed"));
    }
  });
}
