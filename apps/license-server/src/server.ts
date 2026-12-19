import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

export interface LicenseClaims {
  userId: string;
  tier: "free" | "pro";
  monthlyQuota: number;
  expiresAt: string;
}

export interface LicenseServerOptions {
  licenseSecret: string;
  issueSecret: string;
  paymentWebhookSecret: string;
  now?: () => Date;
  storeFilePath?: string;
}

export interface PaymentEvent {
  eventId: string;
  orderId: string;
  userId: string;
  tier: "free" | "pro";
  monthlyQuota: number;
  expiresAt: string;
  status: string;
}

export interface PaymentActivation {
  eventId: string;
  orderId: string;
  userId: string;
  token: string;
  claims: LicenseClaims;
  activatedAt: string;
}

export function signLicense(claims: LicenseClaims, secret: string): string {
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyLicense(token: string, secret: string, now = new Date()): LicenseClaims | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expected);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!isValidLicenseClaims(parsed)) return null;
  if (Date.parse(parsed.expiresAt) <= now.getTime()) return null;
  return parsed;
}

function isValidLicenseClaims(value: unknown): value is LicenseClaims {
  if (!isRecord(value)) return false;
  const { userId, tier, monthlyQuota, expiresAt } = value;
  return typeof userId === "string" && userId.trim().length > 0 && (tier === "free" || tier === "pro") && typeof monthlyQuota === "number" && Number.isInteger(monthlyQuota) && monthlyQuota >= 0 && typeof expiresAt === "string" && Number.isFinite(Date.parse(expiresAt));
}

const MAX_BODY_BYTES = 64 * 1024;
const SIGNATURE_PREFIX = "sha256=";

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safeEqual(left: string, right: string): boolean {
  const leftBuf = Buffer.from(left, "utf8");
  const rightBuf = Buffer.from(right, "utf8");
  if (leftBuf.length !== rightBuf.length) return false;
  return crypto.timingSafeEqual(leftBuf, rightBuf);
}

function hasIssueBearer(req: http.IncomingMessage, issueSecret: string): boolean {
  const header = req.headers.authorization ?? "";
  if (!header.startsWith("Bearer ")) return false;
  return safeEqual(header.slice(7).trim(), issueSecret);
}

async function readRawBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function validateIssue(body: Record<string, unknown>, current: Date): LicenseClaims | null {
  const { userId, tier, monthlyQuota, expiresAt } = body;
  if (typeof userId !== "string" || userId.trim().length === 0) return null;
  if (tier !== "free" && tier !== "pro") return null;
  if (typeof monthlyQuota !== "number" || !Number.isInteger(monthlyQuota) || monthlyQuota < 0) {
    return null;
  }
  if (typeof expiresAt !== "string") return null;
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= current.getTime()) return null;
  return { userId, tier, monthlyQuota, expiresAt };
}

function validatePaymentEvent(body: Record<string, unknown>, current: Date): PaymentEvent | null {
  const { eventId, orderId, userId, tier, monthlyQuota, expiresAt, status } = body;
  if (typeof eventId !== "string" || eventId.trim().length === 0) return null;
  if (typeof orderId !== "string" || orderId.trim().length === 0) return null;
  if (typeof userId !== "string" || userId.trim().length === 0) return null;
  if (tier !== "free" && tier !== "pro") return null;
  if (typeof monthlyQuota !== "number" || !Number.isInteger(monthlyQuota) || monthlyQuota < 0) {
    return null;
  }
  if (typeof expiresAt !== "string") return null;
  const expiry = Date.parse(expiresAt);
  if (!Number.isFinite(expiry) || expiry <= current.getTime()) return null;
  if (typeof status !== "string" || status.trim().length === 0) return null;
  return { eventId, orderId, userId, tier, monthlyQuota, expiresAt, status };
}

function paymentFingerprint(event: PaymentEvent): string {
  return JSON.stringify([
    event.eventId,
    event.orderId,
    event.userId,
    event.tier,
    event.monthlyQuota,
    event.expiresAt,
    event.status,
  ]);
}

interface StoredActivation {
  fingerprint: string;
  activation: PaymentActivation;
}

function hydrateActivations(storeFilePath: string): Map<string, StoredActivation> {
  const activations = new Map<string, StoredActivation>();
  let raw: string;
  try {
    raw = fs.readFileSync(storeFilePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return activations;
    console.warn(`License activation store could not be read: ${storeFilePath}`, error);
    return activations;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.activations)) throw new Error("invalid activation store format");
    for (const entry of parsed.activations) {
      if (!isRecord(entry) || typeof entry.fingerprint !== "string") continue;
      if (!isRecord(entry.activation) || typeof entry.activation.eventId !== "string") continue;
      activations.set(entry.activation.eventId, { fingerprint: entry.fingerprint, activation: entry.activation as unknown as PaymentActivation });
    }
  } catch (error) {
    console.warn(`License activation store is corrupt; continuing with an empty store: ${storeFilePath}`, error);
  }
  return activations;
}

function persistActivations(storeFilePath: string, activations: Map<string, StoredActivation>): void {
  fs.mkdirSync(path.dirname(storeFilePath), { recursive: true });
  const tempPath = `${storeFilePath}.${process.pid}.tmp`;
  const body = JSON.stringify({ version: 1, activations: [...activations.values()] }, null, 2);
  fs.writeFileSync(tempPath, body, "utf8");
  fs.renameSync(tempPath, storeFilePath);
}

function verifyPaymentSignature(rawBody: string, header: string, secret: string): boolean {
  if (!header.startsWith(SIGNATURE_PREFIX)) return false;
  const provided = Buffer.from(header.slice(SIGNATURE_PREFIX.length), "utf8");
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(provided.toString("utf8"), expected);
}

export function createLicenseServer(options: LicenseServerOptions): http.Server {
  const activations = options.storeFilePath ? hydrateActivations(options.storeFilePath) : new Map<string, StoredActivation>();
  const now = options.now ?? (() => new Date());

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = url.pathname;
      const method = req.method ?? "GET";

      if (method === "GET" && pathname === "/health") {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === "POST" && pathname === "/v1/licenses/issue") {
        if (!hasIssueBearer(req, options.issueSecret)) {
          sendJson(res, 401, { error: "UNAUTHORIZED" });
          return;
        }
        let body: unknown;
        try {
          body = JSON.parse(await readRawBody(req));
        } catch (error) {
          const tooLarge = error instanceof Error && error.message === "BODY_TOO_LARGE";
          sendJson(res, tooLarge ? 413 : 400, { error: tooLarge ? "BODY_TOO_LARGE" : "INVALID_BODY" });
          return;
        }
        if (!isRecord(body)) {
          sendJson(res, 400, { error: "INVALID_BODY" });
          return;
        }
        const claims = validateIssue(body, now());
        if (!claims) {
          sendJson(res, 400, { error: "INVALID_BODY" });
          return;
        }
        sendJson(res, 201, { token: signLicense(claims, options.licenseSecret), claims });
        return;
      }

      if (method === "POST" && pathname === "/v1/licenses/verify") {
        let body: unknown;
        try {
          body = JSON.parse(await readRawBody(req));
        } catch {
          sendJson(res, 400, { valid: false });
          return;
        }
        const token = isRecord(body) && typeof body.token === "string" ? body.token : null;
        const claims = token ? verifyLicense(token, options.licenseSecret, now()) : null;
        if (claims) {
          sendJson(res, 200, { valid: true, claims });
        } else {
          sendJson(res, 401, { valid: false });
        }
        return;
      }

      if (method === "POST" && pathname === "/v1/webhooks/payment") {
        let raw: string;
        try {
          raw = await readRawBody(req);
        } catch {
          sendJson(res, 413, { error: "BODY_TOO_LARGE" });
          return;
        }
        const signature = req.headers["x-payment-signature"];
        if (
          typeof signature !== "string" ||
          !verifyPaymentSignature(raw, signature, options.paymentWebhookSecret)
        ) {
          sendJson(res, 401, { error: "UNAUTHORIZED" });
          return;
        }
        let body: unknown;
        try {
          body = JSON.parse(raw);
        } catch {
          sendJson(res, 400, { error: "INVALID_BODY" });
          return;
        }
        if (!isRecord(body)) {
          sendJson(res, 400, { error: "INVALID_BODY" });
          return;
        }
        const event = validatePaymentEvent(body, now());
        if (!event) {
          sendJson(res, 400, { error: "INVALID_BODY" });
          return;
        }
        if (event.status !== "paid") {
          sendJson(res, 202, { status: "ignored" });
          return;
        }

        const fingerprint = paymentFingerprint(event);
        const existing = activations.get(event.eventId);
        if (existing) {
          if (existing.fingerprint === fingerprint) {
            sendJson(res, 200, { status: "duplicate", activation: existing.activation });
          } else {
            sendJson(res, 409, { error: "IDEMPOTENCY_CONFLICT" });
          }
          return;
        }

        const claims: LicenseClaims = {
          userId: event.userId,
          tier: event.tier,
          monthlyQuota: event.monthlyQuota,
          expiresAt: event.expiresAt,
        };
        const activation: PaymentActivation = {
          eventId: event.eventId,
          orderId: event.orderId,
          userId: event.userId,
          token: signLicense(claims, options.licenseSecret),
          claims,
          activatedAt: now().toISOString(),
        };
        activations.set(event.eventId, { fingerprint, activation });
        if (options.storeFilePath) persistActivations(options.storeFilePath, activations);
        sendJson(res, 201, { status: "activated", activation });
        return;
      }

      sendJson(res, 404, { error: "NOT_FOUND" });
    } catch {
      if (!res.headersSent) sendJson(res, 500, { error: "INTERNAL_ERROR" });
    }
  });
}
