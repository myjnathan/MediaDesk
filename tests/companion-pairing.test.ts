import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import {
  DEVICE_TOKEN_TTL_MS,
  PAIRING_CODE_LENGTH,
  PAIRING_TTL_MS,
  PairingService,
  PairingServiceError,
  type PairingDeviceRecord,
} from "../packages/server/src/pairing.ts";
import {
  CompanionBindError,
  assertCompanionHostAllowed,
  detectLanHost,
  detectTailscaleHost,
  isLoopbackHost,
  isPrivateLanHost,
  isTailscaleHost,
  resolveCompanionHost,
} from "../packages/server/src/bind.ts";
import { QrCapacityError, encodeQr } from "../packages/server/src/qr.ts";

const START = Date.parse("2026-12-07T00:00:00.000Z");

function clock(startMs: number): { now: () => Date; advance: (ms: number) => void } {
  let current = startMs;
  return {
    now: () => new Date(current),
    advance: (ms: number) => {
      current += ms;
    },
  };
}

function serviceAt(startMs = START, options: { initialDevices?: PairingDeviceRecord[] } = {}) {
  const time = clock(startMs);
  const service = new PairingService({ now: time.now, initialDevices: options.initialDevices });
  return { service, time };
}

function assertPairingError(fn: () => unknown, code: string): void {
  assert.throws(fn, (error: unknown) => {
    assert.ok(error instanceof PairingServiceError);
    assert.equal(error.code, code);
    return true;
  });
}

test("pairing offer expires after exactly five minutes", () => {
  const { service, time } = serviceAt();
  const offer = service.createOffer();
  assert.equal(PAIRING_TTL_MS, 5 * 60 * 1000);
  assert.equal(offer.code.length, PAIRING_CODE_LENGTH);
  assert.equal(Date.parse(offer.expiresAt) - Date.parse(offer.createdAt), PAIRING_TTL_MS);
  assert.ok(service.currentOffer());

  time.advance(PAIRING_TTL_MS - 1);
  assert.ok(service.currentOffer());
  time.advance(1);
  assertPairingError(() => service.exchange({ token: offer.token, code: offer.code }), "offer_expired");
  assert.equal(service.currentOffer(), null);
});

test("an offer is one-time: replay after exchange is rejected", () => {
  const { service } = serviceAt();
  const offer = service.createOffer();
  const issued = service.exchange({ token: offer.token, code: offer.code, deviceName: "iPhone" });
  assert.ok(issued.token.startsWith("md_"));

  // E2E check 1: the same QR token/code cannot be exchanged twice.
  assertPairingError(() => service.exchange({ token: offer.token, code: offer.code }), "offer_missing");
  assert.equal(service.listDevices().length, 1);
});

test("five failed attempts invalidate the offer", () => {
  const { service } = serviceAt();
  const offer = service.createOffer();
  for (let attempt = 1; attempt < 5; attempt++) {
    assertPairingError(
      () => service.exchange({ token: offer.token, code: "000000" }),
      "invalid_pairing",
    );
  }
  assertPairingError(
    () => service.exchange({ token: offer.token, code: "000000" }),
    "too_many_attempts",
  );
  assertPairingError(() => service.exchange({ token: offer.token, code: offer.code }), "offer_missing");
});

test("only the SHA-256 digest of a device token is persisted", () => {
  const { service } = serviceAt();
  const offer = service.createOffer();
  const issued = service.exchange({ token: offer.token, code: offer.code });
  const [record] = service.exportDevices();
  assert.equal(record!.tokenSha256, crypto.createHash("sha256").update(issued.token).digest("hex"));
  assert.ok(!JSON.stringify(record).includes(issued.token));
  const view = service.listDevices()[0]!;
  assert.equal(view.maskedToken, `${issued.token.slice(0, 8)}****`);
  assert.ok(!JSON.stringify(view).includes(issued.token));
});

test("device bearer tokens authenticate until the 30-day expiry", () => {
  const { service, time } = serviceAt();
  const offer = service.createOffer();
  const issued = service.exchange({ token: offer.token, code: offer.code });
  assert.equal(DEVICE_TOKEN_TTL_MS, 30 * 24 * 60 * 60 * 1000);

  time.advance(DEVICE_TOKEN_TTL_MS - 1);
  assert.ok(service.authenticate(issued.token));
  time.advance(1);
  assert.equal(service.authenticate(issued.token), null);
  assert.equal(service.authenticate("md_unknown"), null);
  assert.equal(service.authenticate(undefined), null);
});

test("revoking a device rejects it immediately", () => {
  const { service } = serviceAt();
  const offer = service.createOffer();
  const issued = service.exchange({ token: offer.token, code: offer.code, deviceName: "Pixel" });
  assert.ok(service.authenticate(issued.token));

  assert.equal(service.revokeDevice(issued.device.id), true);
  // E2E check 2: revoked device can no longer authenticate.
  assert.equal(service.authenticate(issued.token), null);
  assert.equal(service.listDevices()[0]!.revoked, true);
  assert.equal(service.revokeDevice(issued.device.id), false);
  assert.equal(service.revokeDevice("missing"), false);
});

test("lastSeenAt is touched at most once per minute", () => {
  const { service, time } = serviceAt();
  const offer = service.createOffer();
  const issued = service.exchange({ token: offer.token, code: offer.code });

  assert.ok(service.authenticate(issued.token));
  const firstSeen = service.listDevices()[0]!.lastSeenAt;
  assert.equal(firstSeen, new Date(START).toISOString());

  time.advance(30 * 1000);
  assert.ok(service.authenticate(issued.token));
  assert.equal(service.listDevices()[0]!.lastSeenAt, firstSeen);

  time.advance(31 * 1000);
  assert.ok(service.authenticate(issued.token));
  assert.equal(service.listDevices()[0]!.lastSeenAt, new Date(START + 61 * 1000).toISOString());
});

test("persisted device records reload and malformed ones are dropped", () => {
  const { service, time } = serviceAt();
  const offer = service.createOffer();
  const issued = service.exchange({ token: offer.token, code: offer.code });
  const persisted = service.exportDevices();
  assert.equal(persisted.length, 1);

  const reloaded = new PairingService({
    now: time.now,
    initialDevices: [
      ...persisted,
      { id: "", name: "bad", tokenSha256: "nope", prefix: "x", createdAt: "x", lastSeenAt: null, expiresAt: "x", revokedAt: null } as PairingDeviceRecord,
    ],
  });
  assert.equal(reloaded.listDevices().length, 1);
  assert.ok(reloaded.authenticate(issued.token));
});

test("persistence callback fires on exchange, authentication touch, and revocation", () => {
  const time = clock(START);
  const snapshots: number[] = [];
  const service = new PairingService({
    now: time.now,
    onDevicesChanged: (devices) => snapshots.push(devices.length),
  });
  const offer = service.createOffer();
  const issued = service.exchange({ token: offer.token, code: offer.code });
  assert.equal(snapshots.length, 1);

  service.authenticate(issued.token);
  assert.equal(snapshots.length, 2);
  service.revokeDevice(issued.device.id);
  assert.equal(snapshots.length, 3);
  assert.deepEqual(snapshots, [1, 1, 1]);
});

test("device names are sanitized and capped", () => {
  const { service } = serviceAt();
  const offer = service.createOffer();
  const control = String.fromCharCode(0, 10);
  const issued = service.exchange({
    token: offer.token,
    code: offer.code,
    deviceName: `  iPhone${control}${"x".repeat(80)}  `,
  });
  const name = issued.device.name;
  assert.equal(name.length, 60);
  assert.ok(!name.includes(String.fromCharCode(0)));
  assert.ok(!name.includes("\n"));

  const blank = service.createOffer();
  const fallback = service.exchange({ token: blank.token, code: blank.code, deviceName: "   " });
  assert.equal(fallback.device.name, "iPhone 伴侣");
});

test("binding refuses wildcard and public hosts but allows loopback, Tailscale, and LAN", () => {
  for (const host of ["0.0.0.0", "::", "[::]", "::0", "0:0:0:0:0:0:0:0", ""]) {
    assert.throws(() => assertCompanionHostAllowed(host), CompanionBindError);
  }
  assert.throws(() => assertCompanionHostAllowed("8.8.8.8"), CompanionBindError);
  for (const host of ["127.0.0.1", "localhost", "::1", "[::1]", "100.64.0.5", "100.127.9.9", "10.0.0.2", "172.16.4.4", "172.31.9.9", "192.168.1.20"]) {
    assert.doesNotThrow(() => assertCompanionHostAllowed(host));
  }

  assert.equal(isLoopbackHost("127.8.9.10"), true);
  assert.equal(isLoopbackHost("[::1]"), true);
  assert.equal(isLoopbackHost("10.0.0.1"), false);
  assert.equal(isTailscaleHost("100.63.0.1"), false);
  assert.equal(isTailscaleHost("100.128.0.1"), false);
  assert.equal(isPrivateLanHost("172.32.0.1"), false);
  assert.equal(isPrivateLanHost("172.15.0.1"), false);
  assert.equal(isPrivateLanHost("192.169.0.1"), false);
});

test("resolveCompanionHost honors mode, explicit host, and interface detection", () => {
  const interfaces = {
    lo0: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
    utun: [{ address: "100.101.102.103", family: "IPv4", internal: false }],
    en0: [{ address: "192.168.1.42", family: "IPv4", internal: false }],
  };
  assert.equal(resolveCompanionHost("disabled", { interfaces }), null);
  assert.equal(resolveCompanionHost("localhost", { interfaces }), "127.0.0.1");
  assert.equal(resolveCompanionHost("tailscale", { interfaces }), "100.101.102.103");
  assert.equal(resolveCompanionHost("lan", { interfaces }), "192.168.1.42");
  assert.equal(resolveCompanionHost("lan", { host: "10.1.2.3", interfaces }), "10.1.2.3");
  assert.equal(detectTailscaleHost(interfaces), "100.101.102.103");
  assert.equal(detectLanHost(interfaces), "192.168.1.42");

  assert.throws(() => resolveCompanionHost("bogus", { interfaces }), CompanionBindError);
  assert.throws(
    () => resolveCompanionHost("tailscale", { interfaces: { en0: interfaces.en0 } }),
    (error: unknown) => error instanceof CompanionBindError && error.code === "tailscale_unavailable",
  );
  assert.throws(
    () => resolveCompanionHost("lan", { interfaces: { lo0: interfaces.lo0 } }),
    (error: unknown) => error instanceof CompanionBindError && error.code === "lan_unavailable",
  );
  assert.throws(
    () => resolveCompanionHost("lan", { host: "0.0.0.0", interfaces }),
    (error: unknown) => error instanceof CompanionBindError && error.code === "unspecified_host",
  );
});

test("QR encoder produces a square, well-formed matrix for pairing URIs", () => {
  const text = "mediadesk://pair?v=1&base=http%3A%2F%2F100.64.0.5%3A47825&token=" + "a".repeat(43);
  const qr = encodeQr(text);
  assert.equal((qr.size - 17) % 4, 0);
  assert.ok(qr.size >= 21);
  assert.equal(qr.cells.length, qr.size * qr.size);
  assert.ok(qr.cells.every((cell) => cell === 0 || cell === 1));

  const at = (x: number, y: number): number => qr.cells[y * qr.size + x]!;
  // Finder pattern: dark outer ring, light ring, dark 3x3 core.
  assert.equal(at(0, 0), 1);
  assert.equal(at(1, 1), 0);
  assert.equal(at(3, 3), 1);
  assert.equal(at(6, 6), 1);
  assert.equal(at(7, 7), 0);
  assert.equal(at(qr.size - 1, 0), 1);
  assert.equal(at(0, qr.size - 1), 1);
  // Mandatory dark module above the bottom-left format area.
  assert.equal(at(8, qr.size - 8), 1);

  // A long payload picks a larger version; over-capacity throws.
  const bigger = encodeQr("x".repeat(200));
  assert.ok(bigger.size > qr.size);
  assert.throws(() => encodeQr("x".repeat(4000)), QrCapacityError);
});
