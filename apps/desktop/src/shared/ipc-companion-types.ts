import type { CompanionMode } from "../../../../packages/server/src/index.ts";

export type { CompanionMode };

export const COMPANION_MODE_OPTIONS: ReadonlyArray<{
  value: CompanionMode;
  label: string;
  hint: string;
}> = [
  { value: "disabled", label: "关闭", hint: "不启动伴侣服务" },
  { value: "localhost", label: "本机", hint: "仅 127.0.0.1 可访问" },
  { value: "tailscale", label: "Tailscale", hint: "通过 Tailscale 私网访问 iPhone" },
  { value: "lan", label: "局域网", hint: "通过同一 Wi-Fi 的私网地址访问" },
];

export interface CompanionDeviceInfo {
  id: string;
  name: string;
  maskedToken: string;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  revoked: boolean;
}

export interface CompanionStatus {
  mode: CompanionMode;
  running: boolean;
  host: string | null;
  port: number | null;
  baseUrl: string | null;
  tailscaleHost: string | null;
  lanHost: string | null;
  offerExpiresAt: string | null;
  devices: CompanionDeviceInfo[];
}

export interface CompanionQrView {
  size: number;
  cells: number[];
}

export interface CompanionPairingOfferView {
  uri: string;
  code: string;
  expiresAt: string;
  qr: CompanionQrView;
}

export interface CompanionConfigureInput {
  mode: CompanionMode;
  host?: string;
  port?: number;
}
