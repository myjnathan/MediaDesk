export interface TailRemoteDisplay {
  id: string;
  width: number;
  height: number;
  pixelWidth: number;
  pixelHeight: number;
  isVirtual: boolean;
}

export interface TailRemoteDirectState {
  enabled: boolean;
  listening: boolean;
  port: number;
  urls: string[];
  error: string | null;
}

export interface TailRemoteSession {
  id: string;
  networkPath: string;
  codec: string;
  frames: number;
  iceState: string;
}

export interface TailRemoteQrView {
  size: number;
  cells: number[];
}

export interface TailRemoteStatus {
  installed: boolean;
  binaryPath: string | null;
  running: boolean;
  version: string | null;
  availableVersion: string | null;
  url: string | null;
  networkError: string | null;
  screenRecording: boolean;
  accessibility: boolean;
  direct: TailRemoteDirectState;
  displays: TailRemoteDisplay[];
  sessions: TailRemoteSession[];
  actionsRequired: string[];
  hints: string[];
  shareUrl: string | null;
  qr: TailRemoteQrView | null;
  platformSupported: boolean;
  installHint: string;
}

export interface TailRemoteDirectInput {
  enabled?: boolean;
  port?: number;
  rotateToken?: boolean;
}

export interface TailRemoteDisplayInput {
  action: "add" | "remove";
  width?: number;
  height?: number;
  hiDPI?: boolean;
  id?: string;
}

export interface TailRemoteWakeResult {
  sent: boolean;
  target: string;
  message: string;
}

export interface TailRemoteInstallResult {
  installed: boolean;
  binaryPath: string;
  appPath: string;
  sha256: string;
  message: string;
}
