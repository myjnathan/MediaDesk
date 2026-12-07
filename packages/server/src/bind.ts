import os from "node:os";

export type CompanionMode = "disabled" | "localhost" | "tailscale" | "lan";

export const COMPANION_MODES: readonly CompanionMode[] = [
  "disabled",
  "localhost",
  "tailscale",
  "lan",
];

export interface NetworkAddressInfo {
  address: string;
  family: string | number;
  internal?: boolean;
}

export type NetworkInterfaceMap = Record<string, NetworkAddressInfo[] | undefined>;

export type CompanionBindErrorCode =
  | "unspecified_host"
  | "public_host"
  | "tailscale_unavailable"
  | "lan_unavailable"
  | "invalid_mode";

export class CompanionBindError extends Error {
  readonly code: CompanionBindErrorCode;

  constructor(code: CompanionBindErrorCode, message: string) {
    super(`CompanionBindError: ${code}: ${message}`);
    this.name = "CompanionBindError";
    this.code = code;
  }
}

export function isCompanionMode(value: unknown): value is CompanionMode {
  return typeof value === "string" && (COMPANION_MODES as readonly string[]).includes(value);
}

function ipv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  if (octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return null;
  return octets as [number, number, number, number];
}

export function isLoopbackHost(host: string): boolean {
  if (host === "localhost" || host === "::1" || host === "[::1]") return true;
  const octets = ipv4Octets(host);
  return octets !== null && octets[0] === 127;
}

function isUnspecifiedHost(host: string): boolean {
  return (
    host.length === 0 ||
    host === "0.0.0.0" ||
    host === "::" ||
    host === "[::]" ||
    host === "::0" ||
    host === "0:0:0:0:0:0:0:0"
  );
}

// Tailscale hands out addresses from the CGNAT block 100.64.0.0/10.
export function isTailscaleHost(host: string): boolean {
  const octets = ipv4Octets(host);
  return octets !== null && octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
}

export function isPrivateLanHost(host: string): boolean {
  const octets = ipv4Octets(host);
  if (octets === null) return false;
  if (octets[0] === 10) return true;
  if (octets[0] === 192 && octets[1] === 168) return true;
  return octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31;
}

export function assertCompanionHostAllowed(host: string): void {
  if (isUnspecifiedHost(host)) {
    throw new CompanionBindError(
      "unspecified_host",
      "companion server must never bind a wildcard address such as 0.0.0.0",
    );
  }
  if (!isLoopbackHost(host) && !isTailscaleHost(host) && !isPrivateLanHost(host)) {
    throw new CompanionBindError(
      "public_host",
      `companion server refuses non-private host ${host}`,
    );
  }
}

function interfaceAddresses(interfaces: NetworkInterfaceMap): NetworkAddressInfo[] {
  const result: NetworkAddressInfo[] = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.internal === true) continue;
      if (String(entry.family) !== "IPv4" && entry.family !== 4) continue;
      result.push(entry);
    }
  }
  return result;
}

export function detectTailscaleHost(
  interfaces: NetworkInterfaceMap = os.networkInterfaces(),
): string | null {
  for (const entry of interfaceAddresses(interfaces)) {
    if (isTailscaleHost(entry.address)) return entry.address;
  }
  return null;
}

export function detectLanHost(
  interfaces: NetworkInterfaceMap = os.networkInterfaces(),
): string | null {
  for (const entry of interfaceAddresses(interfaces)) {
    if (isPrivateLanHost(entry.address)) return entry.address;
  }
  return null;
}

export interface ResolveCompanionHostOptions {
  host?: string;
  interfaces?: NetworkInterfaceMap;
}

export function resolveCompanionHost(
  mode: CompanionMode | string,
  options: ResolveCompanionHostOptions = {},
): string | null {
  if (!isCompanionMode(mode)) {
    throw new CompanionBindError("invalid_mode", `unknown companion mode ${mode}`);
  }
  if (mode === "disabled") return null;

  if (typeof options.host === "string" && options.host.trim().length > 0) {
    const host = options.host.trim();
    assertCompanionHostAllowed(host);
    return host;
  }

  if (mode === "localhost") return "127.0.0.1";

  const interfaces = options.interfaces ?? os.networkInterfaces();
  if (mode === "tailscale") {
    const host = detectTailscaleHost(interfaces);
    if (!host) {
      throw new CompanionBindError(
        "tailscale_unavailable",
        "no Tailscale 100.64.0.0/10 address was detected on this machine",
      );
    }
    return host;
  }

  const host = detectLanHost(interfaces);
  if (!host) {
    throw new CompanionBindError(
      "lan_unavailable",
      "no private LAN IPv4 address was detected on this machine",
    );
  }
  return host;
}
