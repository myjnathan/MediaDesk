import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { AdapterParseError } from "../apps/desktop/src/adapters/base-adapter.ts";
import {
  LIVE_ENDPOINTS,
  buildMetricsRequest,
  parseLiveMetrics,
  type LiveMetricsPlatform,
} from "../apps/desktop/src/adapters/live-metrics.ts";
import {
  LIVE_DRAFT_PLATFORMS,
  DraftUnsupportedError,
  buildDraftRequest,
  createLiveDraftTransport,
} from "../apps/desktop/src/adapters/draft-push.ts";
import {
  SESSION_COOKIE_DOMAINS,
  HumanActionRequiredError,
  SessionExpiredError,
  isSessionCookie,
  type SessionContext,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import {
  DRAFT_TARGETS,
  isDraftTarget,
  pushToDrafts,
} from "../packages/core/src/studio/draft-first.ts";
import {
  PHASE2_DRIVER_DEFINITIONS,
  PHASE2_DRIVER_PLATFORMS,
  buildPhase2DraftDiscoveryScript,
  buildPhase2DraftFillScript,
  buildPhase2SnapshotScript,
  isPhase2DriverPlatform,
  parsePhase2DraftDiscovery,
  parsePhase2Snapshot,
} from "../apps/desktop/src/adapters/phase2-drivers.ts";
import {
  createPageContextDraftTransport,
  fetchPageContextSnapshot,
  isPageDriverPlatform,
} from "../apps/desktop/src/main/page-drivers.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const LIVE_FIXTURES = path.join(REPO_ROOT, "tests/fixtures/adapters/live");
const CAPTURED_AT = "2026-12-07T00:00:00.000Z";

const PHASE2 = ["wechat-channels", "woshipm", "sspai", "uisdc"] as const;

function liveFixture(platform: string): string {
  return fs.readFileSync(path.join(LIVE_FIXTURES, `${platform}.json`), "utf8");
}

function sessionFor(platform: LiveMetricsPlatform, overrides: Partial<SessionContext> = {}): SessionContext {
  return {
    platform,
    partition: `persist:mediadesk-${platform}`,
    cookieHeader: "sessionid=phase2-secret",
    userAgent: "Phase2Agent/1.0",
    capturedAt: CAPTURED_AT,
    ...(PHASE2.includes(platform as (typeof PHASE2)[number])
      ? { draftEndpoint: `https://verified.example/${platform}/draft` }
      : {}),
    ...overrides,
  };
}

test("phase-2 platforms expose live metric endpoints built from their adapter mappings", () => {
  const expected = {
    "wechat-channels": { accountName: "视频号创作者", followers: 9900, viewsLast7d: 120000 },
    woshipm: { accountName: "产品经理", followers: 3400, viewsLast7d: 41000 },
    sspai: { accountName: "少数派作者", followers: 5600, viewsLast7d: 23000 },
    uisdc: { accountName: "优设设计师", followers: 2700, viewsLast7d: 18000 },
  } as const;

  for (const platform of PHASE2) {
    const request = buildMetricsRequest(platform, sessionFor(platform));
    assert.equal(request.init.method, "GET");
    assert.deepEqual(request.init.headers, {
      Cookie: "sessionid=phase2-secret",
      "User-Agent": "Phase2Agent/1.0",
    });
    assert.equal(request.url, LIVE_ENDPOINTS[platform].url);
    assert.ok(request.url.startsWith("https://"));

    const snapshot = parseLiveMetrics(
      platform,
      liveFixture(platform),
      "application/json",
      CAPTURED_AT,
    );
    assert.deepEqual(snapshot, {
      platform,
      ...expected[platform],
      syncedAt: CAPTURED_AT,
    });
  }
});

test("phase-2 live metric parsing fails loudly on malformed payloads", () => {
  assert.throws(
    () => parseLiveMetrics("sspai", "{not-json", "application/json", CAPTURED_AT),
    (error: unknown) => error instanceof AdapterParseError && error.fieldPath === "$",
  );
  assert.throws(
    () => parseLiveMetrics("uisdc", JSON.stringify({ member: { name: "优设" } }), "application/json", CAPTURED_AT),
    (error: unknown) => error instanceof AdapterParseError && error.fieldPath === "followers",
  );
});

test("session cookie allowlist accepts every phase-2 creator domain", () => {
  for (const domain of [".sspai.com", ".woshipm.com", ".uisdc.com", ".weixin.qq.com"]) {
    assert.ok(SESSION_COOKIE_DOMAINS.includes(domain), `${domain} missing from allowlist`);
  }
  for (const domain of ["channels.weixin.qq.com", "www.woshipm.com", "sspai.com", "www.uisdc.com"]) {
    assert.equal(isSessionCookie({ domain }), true, `${domain} should be accepted`);
  }
  assert.equal(isSessionCookie({ domain: ".example.com" }), false);
  assert.equal(isSessionCookie({ domain: "evilsspai.com" }), false);
});

test("draft targets and live draft platforms include the phase-2 creators", () => {
  for (const platform of PHASE2) {
    assert.equal(isDraftTarget(platform), true);
    assert.ok((DRAFT_TARGETS as readonly string[]).includes(platform));
    assert.ok((LIVE_DRAFT_PLATFORMS as readonly string[]).includes(platform));
  }
  assert.equal(isDraftTarget("weibo"), false);
});

test("pushToDrafts treats phase-2 targets as drafts-only", async () => {
  const calls: string[] = [];
  const transport = {
    async pushToDraftBox(input: { platform: string }) {
      calls.push(input.platform);
      return { remoteDraftId: `remote_${input.platform}` };
    },
  };
  const result = await pushToDrafts(
    { platform: "sspai", draftId: "d1", title: "标题", markdown: "# 正文" },
    transport as never,
  );
  assert.equal(result.mode, "drafts");
  assert.equal(result.autoPublish, false);
  assert.equal(result.platform, "sspai");
  assert.deepEqual(calls, ["sspai"]);
});

test("phase-2 draft requests require a verified https endpoint and keep the body drafts-only", () => {
  const input = { platform: "sspai" as const, draftId: "d1", title: "标题", markdown: "# 正文" };

  assert.throws(
    () => buildDraftRequest("sspai", sessionFor("sspai", { draftEndpoint: undefined }), input),
    (error: unknown) =>
      error instanceof Error && error.name === "DraftUnsupportedError" &&
      /missing verified draft endpoint/.test(error.message),
  );
  assert.throws(
    () => buildDraftRequest("woshipm", sessionFor("woshipm", { draftEndpoint: "http://insecure.example" }), input),
    /missing verified draft endpoint/,
  );

  const request = buildDraftRequest("sspai", sessionFor("sspai"), input);
  assert.equal(request.url, "https://verified.example/sspai/draft");
  assert.equal(request.init.method, "POST");
  const body = JSON.parse(String(request.init.body)) as Record<string, unknown>;
  assert.deepEqual(body, { title: "标题", content: "# 正文", draft: true });
  assert.equal("publish" in body, false);
  assert.equal("autoPublish" in body, false);
});

test("createLiveDraftTransport pushes phase-2 drafts through the verified session endpoint", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const transport = createLiveDraftTransport({
    getSession: async (platform) => sessionFor(platform),
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ remoteDraftId: "remote-phase2" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  for (const platform of PHASE2) {
    const result = await transport.pushToDraftBox({
      platform,
      draftId: `draft-${platform}`,
      title: "标题",
      markdown: "# 正文",
    });
    assert.equal(result.remoteDraftId, "remote-phase2");
  }
  assert.deepEqual(
    calls.map((call) => call.url),
    PHASE2.map((platform) => `https://verified.example/${platform}/draft`),
  );

  const expired = createLiveDraftTransport({
    getSession: async (platform) => sessionFor(platform),
    fetchImpl: async () => new Response("", { status: 401 }),
  });
  await assert.rejects(
    expired.pushToDraftBox({ platform: "uisdc", draftId: "d1", title: "t", markdown: "m" }),
    (error: unknown) => error instanceof SessionExpiredError,
  );
});

test("phase-2 page drivers fetch same-origin metrics and map them to snapshots", async () => {
  for (const platform of PHASE2) {
    const definition = PHASE2_DRIVER_DEFINITIONS[platform];
    assert.equal(definition.url, LIVE_ENDPOINTS[platform].url);
    assert.equal(isPhase2DriverPlatform(platform), true);
    assert.equal(isPageDriverPlatform(platform), true);
    assert.match(buildPhase2SnapshotScript(platform), /credentials: "include"/);

    const snapshot = parsePhase2Snapshot(platform, JSON.parse(liveFixture(platform)), CAPTURED_AT);
    assert.equal(snapshot.platform, platform);
    assert.ok(snapshot.followers > 0);
  }
});

test("fetchPageContextSnapshot reads phase-2 metrics inside the authenticated page context", async () => {
  const urls: string[] = [];
  const snapshot = await fetchPageContextSnapshot(
    {
      evaluateInPage: async (_platform, url) => {
        urls.push(url);
        return { status: 200, body: JSON.parse(liveFixture("sspai")) };
      },
    },
    "sspai",
  );
  assert.ok(snapshot);
  assert.equal(snapshot.accountName, "少数派作者");
  assert.equal(snapshot.followers, 5600);
  assert.equal(snapshot.viewsLast7d, 23000);
  assert.deepEqual(urls, [PHASE2_DRIVER_DEFINITIONS.sspai.url]);

  await assert.rejects(
    fetchPageContextSnapshot(
      { evaluateInPage: async () => ({ status: 403, body: null }) },
      "woshipm",
    ),
    (error: unknown) => error instanceof SessionExpiredError,
  );
});

test("phase-2 draft discovery only accepts same-origin https editor links", () => {
  const origin = new URL(PHASE2_DRIVER_DEFINITIONS.sspai.url).origin;
  for (const platform of PHASE2) {
    assert.match(buildPhase2DraftDiscoveryScript(platform), /MEDIADESK_PHASE2_DISCOVERY/);
  }
  assert.equal(
    parsePhase2DraftDiscovery({ editorUrl: `${origin}/write/1`, editorHint: "写文章" }, origin).editorUrl,
    `${origin}/write/1`,
  );
  assert.equal(parsePhase2DraftDiscovery({ editorUrl: "https://evil.example/editor" }, origin).editorUrl, null);
  assert.equal(parsePhase2DraftDiscovery({ editorUrl: "http://sspai.com/editor" }, origin).editorUrl, null);
  assert.equal(parsePhase2DraftDiscovery(null, origin).editorUrl, null);
});

test("phase-2 fill script clicks a draft-save control and never a publish control", () => {
  const script = buildPhase2DraftFillScript({ title: "标题", body: "正文" });
  assert.match(script, /MEDIADESK_PHASE2_FILL/);
  assert.match(script, /publishWords/);
  assert.match(script, /clickedSave/);
  assert.equal(script.includes("autoPublish"), false);
});

test("createPageContextDraftTransport discovers and fills phase-2 editor pages", async () => {
  const origin = new URL(PHASE2_DRIVER_DEFINITIONS.woshipm.url).origin;
  const calls: Array<{ url: string; script: string }> = [];
  const transport = createPageContextDraftTransport({
    evaluateInPage: async (_platform, url, script) => {
      calls.push({ url, script });
      if (script.includes("MEDIADESK_PHASE2_DISCOVERY")) {
        return { editorUrl: `${origin}/creator/editor/42`, editorHint: "写文章" };
      }
      return {
        filledTitle: true,
        filledBody: true,
        clickedSave: true,
        savedAsDraft: true,
        remoteDraftId: "42",
        editorUrl: `${origin}/creator/editor/42`,
      };
    },
  });
  const result = await transport.pushToDraftBox({
    platform: "woshipm",
    draftId: "d1",
    title: "标题",
    markdown: "# 正文",
  });
  assert.equal(result.remoteDraftId, "42");
  assert.equal(result.url, `${origin}/creator/editor/42`);
  assert.equal(calls[0]!.url, PHASE2_DRIVER_DEFINITIONS.woshipm.draft.consoleUrl);
  assert.match(calls[1]!.script, /MEDIADESK_PHASE2_FILL/);
});

test("createPageContextDraftTransport fails loudly when no phase-2 editor is found", async () => {
  const transport = createPageContextDraftTransport({
    evaluateInPage: async () => ({ editorUrl: null }),
  });
  await assert.rejects(
    transport.pushToDraftBox({ platform: "sspai", draftId: "d1", title: "t", markdown: "m" }),
    (error: unknown) =>
      error instanceof DraftUnsupportedError &&
      error.reason.includes("draft editor link not found") &&
      !error.reason.includes("missing verified draft endpoint"),
  );
});

test("createPageContextDraftTransport requires a draft-save control for phase-2", async () => {
  const origin = new URL(PHASE2_DRIVER_DEFINITIONS.uisdc.url).origin;
  const transport = createPageContextDraftTransport({
    evaluateInPage: async (_platform, _url, script) =>
      script.includes("MEDIADESK_PHASE2_DISCOVERY")
        ? { editorUrl: `${origin}/editor/9` }
        : { filledTitle: true, filledBody: true, clickedSave: false, savedAsDraft: false },
  });
  await assert.rejects(
    transport.pushToDraftBox({ platform: "uisdc", draftId: "d1", title: "t", markdown: "m" }),
    (error: unknown) => error instanceof HumanActionRequiredError,
  );
});
