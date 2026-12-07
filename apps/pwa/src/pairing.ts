export interface PairingTarget {
  baseUrl: string;
  token: string;
}

export function normalizePairingBaseUrl(value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username.length > 0 || url.password.length > 0) return null;
  if (url.hostname.length === 0) return null;
  return `${url.protocol}//${url.host}`;
}

export function parsePairingUri(value: string): PairingTarget | null {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (trimmed.length === 0) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "mediadesk:" || url.hostname !== "pair") return null;
  if (url.searchParams.get("v") !== "1") return null;
  const baseUrl = normalizePairingBaseUrl(url.searchParams.get("base") ?? "");
  const token = (url.searchParams.get("token") ?? "").trim();
  if (baseUrl === null || token.length < 16) return null;
  return { baseUrl, token };
}

export interface PairingInput {
  uri: string;
  token: string;
  code: string;
  pageOrigin: string;
}

export type PairingRequest = PairingTarget & { code: string };

export function buildPairingRequest(input: PairingInput): PairingRequest | null {
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) return null;
  const parsed = parsePairingUri(input.uri);
  if (parsed) return { ...parsed, code };
  const token = input.token.trim();
  if (token.length < 16) return null;
  const baseUrl = normalizePairingBaseUrl(input.pageOrigin);
  if (baseUrl === null) return null;
  return { baseUrl, token, code };
}

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

function barcodeDetectorConstructor(): BarcodeDetectorConstructor | null {
  const candidate = (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector;
  return typeof candidate === "function" ? (candidate as BarcodeDetectorConstructor) : null;
}

export interface QrScanHandle {
  stop(): void;
}

export async function startQrScan(
  video: HTMLVideoElement,
  onDetected: (value: string) => void,
  onError: (code: "camera_unsupported" | "camera_denied" | "camera_failed") => void,
): Promise<QrScanHandle | null> {
  const Detector = barcodeDetectorConstructor();
  if (!Detector) {
    onError("camera_unsupported");
    return null;
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    onError("camera_unsupported");
    return null;
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
  } catch {
    onError("camera_denied");
    return null;
  }

  const detector = new Detector({ formats: ["qr_code"] });
  video.srcObject = stream;
  let stopped = false;
  let timer = 0;
  let failures = 0;

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };

  const tick = async (): Promise<void> => {
    if (stopped) return;
    try {
      const codes = await detector.detect(video);
      const value = codes[0]?.rawValue;
      if (typeof value === "string" && value.length > 0) {
        stop();
        onDetected(value);
        return;
      }
      failures = 0;
    } catch {
      failures += 1;
      if (failures > 10) {
        stop();
        onError("camera_failed");
        return;
      }
    }
    timer = window.setTimeout(() => void tick(), 400);
  };

  try {
    await video.play();
  } catch {
    stop();
    onError("camera_failed");
    return null;
  }
  void tick();
  return { stop };
}
