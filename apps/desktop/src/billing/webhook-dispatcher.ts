import crypto from "node:crypto";

export interface WebhookEvent {
  type: string;
  data?: unknown;
}

export interface WebhookDelivery {
  deliveryId: string;
  status: number;
  timestamp: number;
  signature: string;
  ok: boolean;
}

type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number }>;

export interface WebhookDispatcherOptions {
  url: string;
  secret: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  now?: () => Date;
  deliveryId?: () => string;
}

export class WebhookDeliveryError extends Error {
  readonly status: number | undefined;
  readonly reason: string;

  constructor(reason: string, status?: number) {
    super(`Webhook delivery failed (${reason}${status === undefined ? "" : `, HTTP ${status}`})`);
    this.name = "WebhookDeliveryError";
    this.reason = reason;
    this.status = status;
  }
}

const SIGNATURE_PREFIX = "sha256=";

export function signWebhookPayload(
  secret: string,
  timestampSeconds: number,
  rawBody: string,
): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${rawBody}`)
    .digest("hex");
}

export function verifyWebhookSignature(
  secret: string,
  timestamp: number,
  rawBody: string,
  signature: string,
  now: Date = new Date(),
  toleranceSeconds = 300,
): boolean {
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;
  const nowSeconds = Math.floor(now.getTime() / 1000);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  if (typeof signature !== "string" || !signature.startsWith(SIGNATURE_PREFIX)) return false;

  const provided = Buffer.from(signature.slice(SIGNATURE_PREFIX.length), "utf8");
  const expected = Buffer.from(signWebhookPayload(secret, timestamp, rawBody), "utf8");
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

export class WebhookDispatcher {
  readonly #url: string;
  readonly #secret: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;
  readonly #now: () => Date;
  readonly #deliveryId: () => string;

  constructor(options: WebhookDispatcherOptions) {
    this.#url = options.url;
    this.#secret = options.secret;
    this.#fetch = options.fetchImpl ?? (fetch as unknown as FetchLike);
    this.#timeoutMs = options.timeoutMs ?? 10_000;
    this.#now = options.now ?? (() => new Date());
    this.#deliveryId = options.deliveryId ?? (() => crypto.randomUUID());
  }

  async dispatch(event: WebhookEvent): Promise<WebhookDelivery> {
    const timestamp = Math.floor(this.#now().getTime() / 1000);
    const rawBody = JSON.stringify(event);
    const signature = signWebhookPayload(this.#secret, timestamp, rawBody);
    const deliveryId = this.#deliveryId();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs);
    let response: { ok: boolean; status: number };
    try {
      response = await this.#fetch(this.#url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CreatorHub-Timestamp": String(timestamp),
          "X-CreatorHub-Signature": `${SIGNATURE_PREFIX}${signature}`,
          "X-CreatorHub-Event": event.type,
          "X-CreatorHub-Delivery": deliveryId,
        },
        body: rawBody,
        signal: controller.signal,
      });
    } catch (error) {
      const aborted =
        typeof error === "object" &&
        error !== null &&
        (error as { name?: string }).name === "AbortError";
      throw new WebhookDeliveryError(aborted ? "TIMEOUT" : "NETWORK_ERROR");
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) throw new WebhookDeliveryError("NON_2XX", response.status);
    return { deliveryId, status: response.status, timestamp, signature, ok: true };
  }
}
