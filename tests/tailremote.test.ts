import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  fetchLocalTailRemoteStatus,
  installTailRemoteMac,
  isTailRemoteSupportedPlatform,
  isValidWakeTarget,
  manageTailRemoteDisplayApi,
  normalizeTailRemoteStatus,
  parseSha256File,
  TAILREMOTE_LOCAL_API,
  TAILREMOTE_MAC_DMG,
  TAILREMOTE_MAC_SHA256,
  TAILREMOTE_RELEASE_BASES,
  tailRemoteInstallHint,
  updateTailRemoteDirectApi,
  verifySha256,
  type CliRunner,
} from "../packages/core/src/tailremote/index.ts";
import { createTailRemoteHandlers } from "../apps/desktop/src/main/handlers-tailremote.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/ipc-types.ts";

test("normalizeTailRemoteStatus produces QR codes, permissions, actions and DERP hints", () => {
  assert.equal(isTailRemoteSupportedPlatform("darwin", "arm64"), true);
  assert.equal(isTailRemoteSupportedPlatform("darwin", "x64"), false);
  assert.ok(tailRemoteInstallHint("darwin", "arm64").includes("Apple Silicon"));
  assert.ok(TAILREMOTE_LOCAL_API.startsWith("http://127.0.0.1:"));
  assert.ok(TAILREMOTE_RELEASE_BASES.length >= 2);

  const missing = normalizeTailRemoteStatus(null, {
    installed: false,
    binaryPath: null,
    platform: "darwin",
    arch: "arm64",
  });
  assert.equal(missing.installed, false);
  assert.equal(missing.running, false);
  assert.equal(missing.qr, null);
  assert.ok(missing.actionsRequired.some((line) => line.includes("一键安装")));

  const running = normalizeTailRemoteStatus(
    {
      url: "https://studio-mac.tailnet.ts.net:7443",
      screenRecording: true,
      accessibility: false,
      direct: { enabled: true, listening: true, port: 7444, urls: ["http://192.168.1.20:7444/?token=abc"] },
      displays: [{ id: "1", width: 1920, height: 1080, pixelWidth: 3840, pixelHeight: 2160, isVirtual: true }],
      sessions: [{ id: "s1", networkPath: "relay:sin", codec: "hevc", frames: 120, iceState: "connected" }],
      update: { current: "2.1.0", available: "2.2.0" },
    },
    { installed: true, binaryPath: "/Applications/TailRemote.app/Contents/MacOS/TailRemote", platform: "darwin", arch: "arm64" },
  );
  assert.equal(running.running, true);
  assert.equal(running.version, "2.1.0");
  assert.equal(running.availableVersion, "2.2.0");
  assert.equal(running.shareUrl, "https://studio-mac.tailnet.ts.net:7443");
  assert.ok(running.qr && running.qr.size > 20);
  assert.ok(running.actionsRequired.some((line) => line.includes("辅助功能")));
  assert.ok(running.hints.some((line) => line.includes("DERP")));
});

test("SHA-256 verification and Wake-on-LAN target validator reject unsafe inputs", () => {
  const bytes = Buffer.from("tailremote-dmg-fixture");
  const digest = crypto.createHash("sha256").update(bytes).digest("hex");
  const parsed = parseSha256File(`${digest}  ${TAILREMOTE_MAC_DMG}\n`, TAILREMOTE_MAC_DMG);
  assert.equal(parsed, digest);
  assert.equal(verifySha256(bytes, digest), true);
  assert.equal(verifySha256(Buffer.from("tampered"), digest), false);
  assert.equal(verifySha256(bytes, "not-a-hex-digest"), false);

  assert.equal(isValidWakeTarget("studio-mac"), true);
  assert.equal(isValidWakeTarget("AA:BB:CC:DD:EE:FF"), true);
  assert.equal(isValidWakeTarget("--broadcast"), false);
  assert.equal(isValidWakeTarget("host; rm -rf /"), false);
  assert.equal(isValidWakeTarget(""), false);
});

test("installTailRemoteMac enforces SHA-256 and codesign before copying into target dir", async () => {
  const dmgBytes = Buffer.from("signed-dmg-bytes");
  const validSha = crypto.createHash("sha256").update(dmgBytes).digest("hex");
  const tempTarget = await fs.mkdtemp(path.join(os.tmpdir(), "mediadesk-tr-install-"));

  try {
    // 1. Mismatched SHA-256 must abort before mounting.
    const badFetch = (async (url: string | URL) => {
      if (String(url).endsWith(TAILREMOTE_MAC_SHA256)) {
        return new Response(`${"0".repeat(64)}  ${TAILREMOTE_MAC_DMG}\n`, { status: 200 });
      }
      return new Response(dmgBytes, { status: 200 });
    }) as typeof fetch;
    let runnerCalled = false;
    await assert.rejects(
      installTailRemoteMac({
        platform: "darwin",
        arch: "arm64",
        targetAppDir: tempTarget,
        fetchImpl: badFetch,
        runner: async () => {
          runnerCalled = true;
          return { stdout: "", stderr: "", exitCode: 0 };
        },
      }),
      /SHA-256/,
    );
    assert.equal(runnerCalled, false);

    // 2. Valid SHA-256 + passing codesign succeeds and detaches DMG cleanly.
    const goodFetch = (async (url: string | URL) => {
      if (String(url).endsWith(TAILREMOTE_MAC_SHA256)) {
        return new Response(`${validSha}  ${TAILREMOTE_MAC_DMG}\n`, { status: 200 });
      }
      return new Response(dmgBytes, { status: 200 });
    }) as typeof fetch;
    const cmds: string[] = [];
    const mockRunner: CliRunner = async (command, args) => {
      cmds.push(`${command} ${args[0] ?? ""}`.trim());
      return { stdout: "ok", stderr: "", exitCode: 0 };
    };
    const installed = await installTailRemoteMac({
      platform: "darwin",
      arch: "arm64",
      targetAppDir: tempTarget,
      fetchImpl: goodFetch,
      runner: mockRunner,
    });
    assert.equal(installed.installed, true);
    assert.equal(installed.sha256, validSha);
    assert.deepEqual(cmds, ["hdiutil attach", "codesign --verify", "ditto " + cmds[2]!.slice(6), "hdiutil detach"]);
  } finally {
    await fs.rm(tempTarget, { recursive: true, force: true });
  }
});

test("TailRemote local API client and IPC handlers manage status, direct mode, displays and WoL", async () => {
  let directEnabled = false;
  let displays = [{ id: "1", width: 1440, height: 900, pixelWidth: 2880, pixelHeight: 1800, isVirtual: false }];
  const mockFetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.pathname === "/api/status" && method === "GET") {
      return new Response(
        JSON.stringify({
          url: "https://mac.tailnet.ts.net:7443",
          screenRecording: true,
          accessibility: true,
          direct: {
            enabled: directEnabled,
            listening: directEnabled,
            port: 7444,
            urls: directEnabled ? ["http://192.168.1.9:7444/?token=xyz"] : [],
          },
          displays,
          sessions: [],
          update: { current: "2.1.0" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.pathname === "/api/direct" && method === "POST") {
      const body = JSON.parse(String(init?.body ?? "{}")) as { enabled?: boolean };
      if (typeof body.enabled === "boolean") directEnabled = body.enabled;
      return new Response(JSON.stringify({ enabled: directEnabled, port: 7444 }), { status: 200 });
    }
    if (url.pathname === "/api/displays" && method === "POST") {
      displays = [
        ...displays,
        { id: "v1", width: 1920, height: 1080, pixelWidth: 3840, pixelHeight: 2160, isVirtual: true },
      ];
      return new Response(JSON.stringify(displays[displays.length - 1]), { status: 200 });
    }
    if (url.pathname === "/api/displays/v1" && method === "DELETE") {
      displays = displays.filter((item) => item.id !== "v1");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;

  const raw = await fetchLocalTailRemoteStatus({ fetchImpl: mockFetch });
  assert.ok(raw);
  const directRes = await updateTailRemoteDirectApi({ enabled: true }, { fetchImpl: mockFetch });
  assert.equal(directRes.ok, true);
  const addDisplayRes = await manageTailRemoteDisplayApi({ action: "add" }, { fetchImpl: mockFetch });
  assert.equal(addDisplayRes.ok, true);

  const cliCalls: string[][] = [];
  const handlers = createTailRemoteHandlers({} as DesktopIpcDependencies, {
    fetchImpl: mockFetch,
    resolveBinary: async () => "/Applications/TailRemote.app/Contents/MacOS/TailRemote",
    runner: async (_cmd, args) => {
      cliCalls.push([...args]);
      return { stdout: "Wake packet sent via studio-mac (AA:BB:CC:DD:EE:FF).", stderr: "", exitCode: 0 };
    },
  });

  const statusResult = await handlers["tailremote:status"]!(undefined);
  assert.equal(statusResult.ok, true);
  if (statusResult.ok) {
    const data = statusResult.data as { running: boolean; direct: { enabled: boolean }; displays: unknown[] };
    assert.equal(data.running, true);
    assert.equal(data.direct.enabled, true);
    assert.equal(data.displays.length, 2);
  }

  const removeResult = await handlers["tailremote:display"]!({ action: "remove" });
  assert.equal(removeResult.ok, true);
  if (removeResult.ok) {
    assert.equal((removeResult.data as { displays: unknown[] }).displays.length, 1);
  }

  const badPort = await handlers["tailremote:direct"]!({ enabled: true, port: 7443 });
  assert.equal(badPort.ok, false);

  const wakeOk = await handlers["tailremote:wake"]!({ target: "studio-mac" });
  assert.equal(wakeOk.ok, true);
  assert.deepEqual(cliCalls[0], ["wake", "studio-mac"]);

  const wakeBad = await handlers["tailremote:wake"]!({ target: "--invalid" });
  assert.equal(wakeBad.ok, false);
});
