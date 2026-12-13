import type { CompanionMode } from "../../../../packages/server/src/index.ts";

export type { CompanionMode };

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
