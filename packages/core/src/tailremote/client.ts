import { encodeQr } from "../qr/qr.ts";
import type {
  TailRemoteDirectInput,
  TailRemoteDirectState,
  TailRemoteDisplay,
  TailRemoteDisplayInput,
  TailRemoteQrView,
  TailRemoteSession,
  TailRemoteStatus,
} from "./types.ts";

export const TAILREMOTE_LOCAL_API = "http://127.0.0.1:17581";
const DEFAULT_DIRECT_PORT = 7444;
const DEFAULT_TIMEOUT_MS = 4_000;

export interface TailRemoteHttpOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface TailRemoteStatusContext {
  installed: boolean;
  binaryPath: string | null;
  platform?: NodeJS.Platform;
  arch?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function numOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function safeQr(url: string | null): TailRemoteQrView | null {
  if (!url || url.trim().length === 0) return null;
  try {
    return encodeQr(url);
  } catch {
    return null;
  }
}

export function isTailRemoteSupportedPlatform(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): boolean {
  if (platform === "darwin") return arch === "arm64";
  if (platform === "win32") return arch === "x64";
  if (platform === "linux") return arch === "x64";
  return false;
}

export function tailRemoteInstallHint(
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): string {
  if (platform === "darwin" && arch === "arm64") {
    return "支持 macOS Apple Silicon (0.50 MB 官方签名版，可一键校验安装)。";
  }
  if (platform === "darwin") {
    return "TailRemote macOS 原生端仅支持 Apple Silicon (M 系列芯片)。";
  }
  if (platform === "win32" && arch === "x64") {
    return "支持 Windows x64，可从 GitHub Releases 下载 0.47 MB 安装包。";
  }
  if (platform === "linux" && arch === "x64") {
    return "支持 Arch / Hyprland x86_64（pacman 安装 tailremote 包）。";
  }
  return "当前系统架构暂不支持 TailRemote 原生端。";
}

function parseDisplays(raw: unknown): TailRemoteDisplay[] {
  if (!Array.isArray(raw)) return [];
  const list: TailRemoteDisplay[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    const width = numOr(rec.width, 0);
    const height = numOr(rec.height, 0);
    list.push({
      id: stringOrNull(rec.id) ?? `display-${list.length + 1}`,
      width,
      height,
      pixelWidth: numOr(rec.pixelWidth, width),
      pixelHeight: numOr(rec.pixelHeight, height),
      isVirtual: rec.isVirtual === true,
    });
  }
  return list;
}

function parseSessions(raw: unknown): TailRemoteSession[] {
  if (!Array.isArray(raw)) return [];
  const list: TailRemoteSession[] = [];
  for (const item of raw) {
    const rec = asRecord(item);
    if (!rec) continue;
    list.push({
      id: stringOrNull(rec.id) ?? `session-${list.length + 1}`,
      networkPath: stringOrNull(rec.networkPath) ?? "direct",
      codec: stringOrNull(rec.codec) ?? "hevc",
      frames: numOr(rec.frames, 0),
      iceState: stringOrNull(rec.iceState) ?? "connected",
    });
  }
  return list;
}

function parseDirect(raw: unknown): TailRemoteDirectState {
  const rec = asRecord(raw);
  if (!rec) {
    return { enabled: false, listening: false, port: DEFAULT_DIRECT_PORT, urls: [], error: null };
  }
  const urls = Array.isArray(rec.urls)
    ? rec.urls.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
  return {
    enabled: rec.enabled === true,
    listening: rec.listening === true,
    port: numOr(rec.port, DEFAULT_DIRECT_PORT),
    urls,
    error: stringOrNull(rec.error),
  };
}

export function normalizeTailRemoteStatus(
  raw: Record<string, unknown> | null,
  ctx: TailRemoteStatusContext,
): TailRemoteStatus {
  const platform = ctx.platform ?? process.platform;
  const arch = ctx.arch ?? process.arch;
  const platformSupported = isTailRemoteSupportedPlatform(platform, arch);
  const installHint = tailRemoteInstallHint(platform, arch);

  if (!raw) {
    const actionsRequired: string[] = [];
    if (!ctx.installed) {
      actionsRequired.push("尚未安装 TailRemote 原生端，点击「一键安装」下载并校验官方签名包。");
    } else {
      actionsRequired.push("TailRemote 服务尚未启动，点击「启动服务」在后台拉起远程桌面。");
    }
    return {
      installed: ctx.installed,
      binaryPath: ctx.binaryPath,
      running: false,
      version: null,
      availableVersion: null,
      url: null,
      networkError: null,
      screenRecording: false,
      accessibility: false,
      direct: { enabled: false, listening: false, port: DEFAULT_DIRECT_PORT, urls: [], error: null },
      displays: [],
      sessions: [],
      actionsRequired,
      hints: [],
      shareUrl: null,
      qr: null,
      platformSupported,
      installHint,
    };
  }

  const screenRecording = raw.screenRecording === true;
  const accessibility = raw.accessibility === true;
  const url = stringOrNull(raw.url);
  const networkError = stringOrNull(raw.networkError);
  const direct = parseDirect(raw.direct);
  const displays = parseDisplays(raw.displays);
  const sessions = parseSessions(raw.sessions);
  const update = asRecord(raw.update);
  const version = stringOrNull(update?.current) ?? stringOrNull(update?.currentVersion);
  const availableVersion = stringOrNull(update?.available);

  const actionsRequired: string[] = [];
  if (platform === "darwin" && !screenRecording) {
    actionsRequired.push("请在系统设置 → 隐私与安全性 → 录屏与系统录音中允许 TailRemote。");
  }
  if (platform === "darwin" && !accessibility) {
    actionsRequired.push("请在系统设置 → 隐私与安全性 → 辅助功能中允许 TailRemote，以支持远程键鼠控制。");
  }
  const tailscaleReady = Boolean(url) && !networkError;
  const directReady = direct.enabled && direct.listening && direct.urls.length > 0 && !direct.error;
  if (!tailscaleReady && !directReady) {
    actionsRequired.push(
      direct.error ??
        networkError ??
        "连接 Tailscale 并开启 HTTPS 证书，或开启下方「局域网 / VPN 直连」模式。",
    );
  }
  if (displays.length === 0) {
    actionsRequired.push("未检测到显示器，点击「新建 1080p HiDPI 虚拟屏」即可无头远控。");
  }

  const hints: string[] = [];
  const relayed = sessions.filter((s) => s.networkPath.startsWith("relay:"));
  if (relayed.length > 0) {
    hints.push(`当前有 ${relayed.length} 个会话经由 DERP 中继转发，如遇延迟可检查 UDP 直连或 IPv6。`);
  }

  const shareUrl = tailscaleReady ? url : (direct.urls[0] ?? url ?? null);
  return {
    installed: true,
    binaryPath: ctx.binaryPath,
    running: true,
    version,
    availableVersion: availableVersion && availableVersion !== version ? availableVersion : null,
    url,
    networkError,
    screenRecording,
    accessibility,
    direct,
    displays,
    sessions,
    actionsRequired,
    hints,
    shareUrl,
    qr: safeQr(shareUrl),
    platformSupported,
    installHint,
  };
}

async function localApiFetch(
  method: "GET" | "POST" | "DELETE",
  endpointPath: string,
  body: Record<string, unknown> | null,
  options: TailRemoteHttpOptions = {},
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; notRunning: boolean; error: string }> {
  const baseUrl = (options.baseUrl ?? TAILREMOTE_LOCAL_API).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${endpointPath}`, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      notRunning: !isAbort,
      error: isAbort ? "连接 TailRemote 本地守护进程超时" : "TailRemote 本地服务未运行",
    };
  }
  clearTimeout(timer);

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  const record = asRecord(parsed) ?? {};
  if (!response.ok) {
    const errText = stringOrNull(record.error) ?? `HTTP ${response.status}`;
    return { ok: false, notRunning: false, error: errText };
  }
  return { ok: true, data: record };
}

export async function fetchLocalTailRemoteStatus(
  options: TailRemoteHttpOptions = {},
): Promise<Record<string, unknown> | null> {
  const result = await localApiFetch("GET", "/api/status", null, options);
  return result.ok ? result.data : null;
}

export async function updateTailRemoteDirectApi(
  input: TailRemoteDirectInput,
  options: TailRemoteHttpOptions = {},
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; notRunning: boolean; error: string }> {
  const payload: Record<string, unknown> = {};
  if (typeof input.enabled === "boolean") payload.enabled = input.enabled;
  if (typeof input.port === "number" && Number.isInteger(input.port)) payload.port = input.port;
  if (input.rotateToken === true) payload.rotateToken = true;
  return localApiFetch("POST", "/api/direct", payload, options);
}

export async function manageTailRemoteDisplayApi(
  input: TailRemoteDisplayInput,
  options: TailRemoteHttpOptions = {},
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; notRunning: boolean; error: string }> {
  if (input.action === "add") {
    return localApiFetch(
      "POST",
      "/api/displays",
      {
        width: input.width ?? 1920,
        height: input.height ?? 1080,
        hiDPI: input.hiDPI ?? true,
      },
      options,
    );
  }
  const targetId = input.id?.trim();
  if (!targetId) {
    const current = await fetchLocalTailRemoteStatus(options);
    const displays = parseDisplays(current?.displays);
    const virtual = displays.find((item) => item.isVirtual);
    if (!virtual) {
      return { ok: false, notRunning: false, error: "当前没有已创建的虚拟显示器" };
    }
    return localApiFetch("DELETE", `/api/displays/${encodeURIComponent(virtual.id)}`, null, options);
  }
  return localApiFetch("DELETE", `/api/displays/${encodeURIComponent(targetId)}`, null, options);
}
