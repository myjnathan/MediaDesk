import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import test from "node:test";
import {
  WebhookDeliveryError,
  WebhookDispatcher,
  signWebhookPayload,
  verifyWebhookSignature,
} from "../apps/desktop/src/billing/webhook-dispatcher.ts";

const SECRET = "whsec_unit_test_secret";

async function startReceiver(
  handler: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void,
): Promise<{ server: http.Server; baseUrl: string }> {
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => handler(req, res, Buffer.concat(chunks).toString("utf8")));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

test("signWebhookPayload signs timestamp.body with lowercase hex HMAC-SHA256", () => {
  const timestamp = 1_700_000_000;
  const body = '{"type":"quota.warning","data":{"remaining":0}}';
  const expected = crypto
    .createHmac("sha256", SECRET)
    .update(`${timestamp}.${body}`)
    .digest("hex");
  const signature = signWebhookPayload(SECRET, timestamp, body);
  assert.equal(signature, expected);
  assert.match(signature, /^[0-9a-f]{64}$/);
});

test("verifyWebhookSignature accepts genuine signatures and rejects tampering, replay windows, and malformed headers", () => {
  const timestamp = 1_700_000_000;
  const body = '{"ok":true}';
  const signature = `sha256=${signWebhookPayload(SECRET, timestamp, body)}`;
  const now = new Date((timestamp + 10) * 1000);

  assert.equal(verifyWebhookSignature(SECRET, timestamp, body, signature, now), true);
  assert.equal(verifyWebhookSignature(SECRET, timestamp, `${body} `, signature, now), false);
  assert.equal(
    verifyWebhookSignature(SECRET, timestamp, body, `sha256=${"0".repeat(64)}`, now),
    false,
  );
  assert.equal(verifyWebhookSignature(SECRET, timestamp, body, signature, new Date((timestamp + 301) * 1000)), false);
  assert.equal(verifyWebhookSignature(SECRET, timestamp, body, signature, new Date((timestamp + 299) * 1000)), true);
  assert.equal(
    verifyWebhookSignature(SECRET, timestamp, body, signWebhookPayload(SECRET, timestamp, body), now),
    false,
  );
  assert.equal(verifyWebhookSignature(SECRET, timestamp, body, "sha256=deadbeef", now), false);
});

test("dispatch delivers signed headers and payload that a local receiver can verify", async () => {
  let receivedHeaders: http.IncomingHttpHeaders = {};
  let receivedBody = "";
  const { server, baseUrl } = await startReceiver((req, res, body) => {
    receivedHeaders = req.headers;
    receivedBody = body;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ received: true }));
  });
  try {
    const dispatcher = new WebhookDispatcher({ url: `${baseUrl}/hooks/creatorhub`, secret: SECRET });
    const event = { type: "quota.warning", data: { remaining: 0, tier: "pro" } };
    const delivery = await dispatcher.dispatch(event);

    assert.equal(delivery.ok, true);
    assert.equal(delivery.status, 200);
    assert.ok(delivery.deliveryId.length > 0);
    assert.equal(receivedHeaders["x-creatorhub-event"], "quota.warning");
    assert.equal(receivedHeaders["x-creatorhub-delivery"], delivery.deliveryId);
    assert.equal(receivedHeaders["content-type"], "application/json");
    assert.equal(receivedHeaders["x-creatorhub-signature"], `sha256=${delivery.signature}`);

    const timestamp = Number(receivedHeaders["x-creatorhub-timestamp"]);
    assert.equal(timestamp, delivery.timestamp);
    assert.equal(
      verifyWebhookSignature(
        SECRET,
        timestamp,
        receivedBody,
        String(receivedHeaders["x-creatorhub-signature"]),
        new Date((timestamp + 1) * 1000),
      ),
      true,
    );
    assert.deepEqual(JSON.parse(receivedBody), event);
  } finally {
    server.close();
  }
});

test("dispatch throws WebhookDeliveryError on non-2xx without leaking the secret", async () => {
  const { server, baseUrl } = await startReceiver((_req, res) => {
    res.writeHead(500);
    res.end("upstream exploded");
  });
  try {
    const dispatcher = new WebhookDispatcher({ url: baseUrl, secret: SECRET });
    await assert.rejects(
      () => dispatcher.dispatch({ type: "quota.warning" }),
      (error: unknown) => {
        assert.ok(error instanceof WebhookDeliveryError);
        assert.equal(error.status, 500);
        assert.ok(!error.message.includes(SECRET));
        return true;
      },
    );
  } finally {
    server.close();
  }
});

test("dispatch throws WebhookDeliveryError when the receiver times out or is unreachable", async () => {
  const { server, baseUrl } = await startReceiver((_req, res) => {
    setTimeout(() => {
      try {
        res.writeHead(200);
        res.end();
      } catch {
        // connection already aborted
      }
    }, 500);
  });
  try {
    const dispatcher = new WebhookDispatcher({ url: baseUrl, secret: SECRET, timeoutMs: 50 });
    await assert.rejects(
      () => dispatcher.dispatch({ type: "ping" }),
      (error: unknown) => {
        assert.ok(error instanceof WebhookDeliveryError);
        assert.ok(!error.message.includes(SECRET));
        return true;
      },
    );
  } finally {
    server.close();
    server.closeAllConnections();
  }

  const unreachable = new WebhookDispatcher({ url: "http://127.0.0.1:1/hook", secret: SECRET });
  await assert.rejects(
    () => unreachable.dispatch({ type: "ping" }),
    (error: unknown) => {
      assert.ok(error instanceof WebhookDeliveryError);
      assert.ok(!error.message.includes(SECRET));
      return true;
    },
  );
});
