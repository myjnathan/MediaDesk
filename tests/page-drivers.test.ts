import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ApiKeyStore } from "../apps/desktop/src/api-server/local-api.ts";
import { QuotaLedger } from "../apps/desktop/src/billing/quota-ledger.ts";
import { BriefingEngine } from "../apps/desktop/src/core/briefing-engine.ts";
import { SnapshotStore } from "../apps/desktop/src/core/snapshot-store.ts";
import { LocalCredentialVault } from "../apps/desktop/src/vault/credential-vault.ts";
import type { DesktopIpcDependencies } from "../apps/desktop/src/main/index.ts";
import { createDesktopServices, createIpcHandlers } from "../apps/desktop/src/main/index.ts";
import type { SessionCaptureManager } from "../apps/desktop/src/main/session-capture.ts";
import { MediaUploadAssetError } from "../apps/desktop/src/adapters/media-upload.ts";
import type {
  SessionContext,
  SessionPhase,
  SessionStatusView,
} from "../apps/desktop/src/adapters/session-protocol.ts";
import { SessionExpiredError } from "../apps/desktop/src/adapters/session-protocol.ts";
import {
  createPageContextDraftTransport,
  createPageContextMediaUploader,
  fetchPageContextSnapshot,
  isPageDriverPlatform,
} from "../apps/desktop/src/main/page-drivers.ts";
import { XHS_CONTEXT_URL } from "../apps/desktop/src/adapters/xiaohongshu-driver.ts";
import { DOUYIN_CONTEXT_URL } from "../apps/desktop/src/adapters/douyin-driver.ts";
import type { AccountMetricSnapshot, PlatformId } from "../apps/desktop/src/adapters/platforms.ts";

const XHS_PAYLOAD = {
  profileStatus: 200,
  statsStatus: 200,
  profile: { data: { name: "小红书创作号", fans_count: 4321 } },
  stats: { data: { seven: { view_count: 900, like_count: 12, collect_count: 3 } } },
};

const DOUYIN_PAYLOAD = {
  profileStatus: 200,
  listStatus: 200,
  profile: { user_info: { nickname: "抖音创作号", follower_count: 8765 } },
  itemList: {
    item_list: [{ metrics: { play_count: 100 } }, { metrics: { play_count: 50 } }],
  },
};

const SAMPLE_HTML =
  '<script>data: { t: "123", ticket: "ticket-1", user_name: "gh_1", nick_name: "公众号", time: "1700000000" }</script>';

test("fetchPageContextSnapshot parses Xiaohongshu profile and seven-day metrics", async () => {
  const calls: Array<{ platform: PlatformId; url: string }> = [];
  const snapshot = await fetchPageContextSnapshot(
    {
      evaluateInPage: async (platform, url) => {
        calls.push({ platform, url });
        return XHS_PAYLOAD;
      },
    },
    "xiaohongshu",
  );
  assert.ok(snapshot);
  assert.equal(snapshot.platform, "xiaohongshu");
  assert.equal(snapshot.accountName, "小红书创作号");
  assert.equal(snapshot.followers, 4321);
  assert.equal(snapshot.viewsLast7d, 900);
  assert.equal(calls[0]!.url, XHS_CONTEXT_URL);
});

test("fetchPageContextSnapshot aggregates Douyin item list", async () => {
  const snapshot = await fetchPageContextSnapshot(
    { evaluateInPage: async (_platform, url) => (assert.equal(url, DOUYIN_CONTEXT_URL), DOUYIN_PAYLOAD) },
    "douyin",
  );
  assert.ok(snapshot);
  assert.equal(snapshot.accountName, "抖音创作号");
  assert.equal(snapshot.followers, 8765);
  assert.equal(snapshot.viewsLast7d, 150);
});

test("fetchPageContextSnapshot returns null for platforms without a page snapshot", async () => {
  let called = 0;
  const snapshot = await fetchPageContextSnapshot(
    {
      evaluateInPage: async () => {
        called += 1;
        return null;
      },
    },
    "wechat-mp",
  );
  assert.equal(snapshot, null);
  assert.equal(called, 0);
  assert.equal(isPageDriverPlatform("wechat-mp"), true);
  assert.equal(isPageDriverPlatform("x"), false);
});

test("fetchPageContextSnapshot maps 401/403 to SessionExpiredError", async () => {
  await assert.rejects(
    fetchPageContextSnapshot(
      { evaluateInPage: async () => ({ ...XHS_PAYLOAD, statsStatus: 401 }) },
      "xiaohongshu",
    ),
    (error: unknown) => error instanceof SessionExpiredError,
  );
});

test("createPageContextDraftTransport runs the WeChat meta to operate_appmsg flow", async () => {
  const evaluated: Array<{ url: string; script: string }> = [];
  const transport = createPageContextDraftTransport({
    evaluateInPage: async (_platform, url, script) => {
      evaluated.push({ url, script });
      if (url === "https://mp.weixin.qq.com/") return SAMPLE_HTML;
      return { base_resp: { ret: 0 }, appmsgid: 998877 };
    },
  });
  const result = await transport.pushToDraftBox({
    platform: "wechat-mp",
    draftId: "draft-1",
    title: "标题",
    markdown: '正文<a href="https://example.com/x">外链</a>',
  });
  assert.equal(result.remoteDraftId, "998877");
  assert.match(result.url!, /appmsgid=998877/);
  assert.equal(evaluated.length, 2);
  const operateScript = evaluated[1]!.script;
  assert.equal(operateScript.includes("example.com"), false);
  assert.match(operateScript, /外链/);
  assert.match(operateScript, /operate_appmsg/);
});

test("createPageContextDraftTransport fills the Xiaohongshu and Douyin draft pages", async () => {
  const xhs = createPageContextDraftTransport({
    evaluateInPage: async () => ({ filledTitle: true, savedAsDraft: true }),
  });
  const xhsResult = await xhs.pushToDraftBox({
    platform: "xiaohongshu",
    draftId: "draft-1",
    title: "标题",
    markdown: "正文",
  });
  assert.equal(xhsResult.remoteDraftId, undefined);
  assert.match(xhsResult.url!, /publish\/publish/);

  const douyin = createPageContextDraftTransport({
    evaluateInPage: async () => ({ filledTitle: true, savedAsDraft: true, remoteDraftId: "c1" }),
  });
  const douyinResult = await douyin.pushToDraftBox({
    platform: "douyin",
    draftId: "draft-1",
    title: "标题",
    markdown: "正文",
  });
  assert.equal(douyinResult.remoteDraftId, "c1");
  assert.match(douyinResult.url!, /content\/upload/);
});

test("createPageContextMediaUploader uploads WeChat assets through filetransfer", async () => {
  const calls: Array<{ url: string; script: string }> = [];
  const uploader = createPageContextMediaUploader({
    evaluateInPage: async (_platform, url, script) => {
      calls.push({ url, script });
      if (script.includes("filetransfer")) {
        return { cdn_url: "https://mmbiz.qpic.cn/cover.png", content: "file-1" };
      }
      return SAMPLE_HTML;
    },
    readAsset: async () => ({
      bytes: new Uint8Array([1, 2, 3]),
      fileName: "cover.png",
      contentType: "image/png",
    }),
  });
  const result = await uploader.upload({
    platform: "wechat-mp",
    src: "/tmp/cover.png",
    alt: "封面",
  });
  assert.equal(result.url, "https://mmbiz.qpic.cn/cover.png");
  assert.equal(calls.length, 2);
  assert.match(calls[1]!.script, /filetransfer/);
  assert.match(calls[1]!.script, /action=upload_material/);
});

function makeFakeSessions(): {
  manager: SessionCaptureManager;
  setAuthenticated(platform: PlatformId): void;
  evaluateCalls: Array<{ platform: PlatformId; url: string }>;
} {
  const states = new Map<PlatformId, SessionStatusView>();
  const contexts = new Map<PlatformId, SessionContext>();
  const evaluateCalls: Array<{ platform: PlatformId; url: string }> = [];
  const view = (platform: PlatformId, state: SessionPhase): SessionStatusView => ({
    platform,
    partition: `persist:mediadesk-${platform}`,
    state,
    challenge: null,
    updatedAt: "2026-12-06T00:00:00.000Z",
  });
  const manager = {
    status(platform: PlatformId): SessionStatusView {
      return states.get(platform) ?? view(platform, "idle");
    },
    async getContext(platform: PlatformId): Promise<SessionContext> {
      const context = contexts.get(platform);
      if (!context) throw new Error(`missing context for ${platform}`);
      return context;
    },
    async evaluateInPage(
      platform: PlatformId,
      url: string,
    ): Promise<unknown> {
      evaluateCalls.push({ platform, url });
      if (platform === "xiaohongshu") return XHS_PAYLOAD;
      if (platform === "douyin") return DOUYIN_PAYLOAD;
      return null;
    },
  };
  return {
    manager: manager as unknown as SessionCaptureManager,
    evaluateCalls,
    setAuthenticated(platform: PlatformId) {
      states.set(platform, view(platform, "authenticated"));
      contexts.set(platform, {
        platform,
        partition: `persist:mediadesk-${platform}`,
        cookieHeader: `sid=${platform}`,
        userAgent: "TestAgent/1.0",
        capturedAt: "2026-12-06T00:00:00.000Z",
      });
    },
  };
}

async function makeDeps(sessions?: SessionCaptureManager): Promise<DesktopIpcDependencies> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-page-drivers-"));
  const deps: DesktopIpcDependencies = {
    vault: new LocalCredentialVault(`test-passphrase-${Math.random()}`),
    snapshotStore: new SnapshotStore({ filePath: path.join(dir, "snapshots.json") }),
    briefingEngine: new BriefingEngine({ complete: async () => "" }, () => new Date()),
    ledger: new QuotaLedger("pro", 10),
    apiKeyStore: new ApiKeyStore(),
  };
  if (sessions) deps.sessions = sessions;
  return deps;
}

test("platforms:sync prefers page drivers when sessions are authenticated", async () => {
  const sessions = makeFakeSessions();
  for (const platform of ["xiaohongshu", "douyin", "wechat-mp"] as const) {
    sessions.setAuthenticated(platform);
  }
  const deps = await makeDeps(sessions.manager);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        account: { nick_name: "微信" },
        stat: { total_followers: 11, weekly_reads: 22 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
  try {
    const result = await createIpcHandlers(deps)["platforms:sync"]({
      platforms: ["xiaohongshu", "douyin", "wechat-mp"],
      requestId: "page-drivers",
    });
    assert.ok(result.ok);
    const snapshots = (result.data as { snapshots: AccountMetricSnapshot[] }).snapshots;
    assert.equal(snapshots.length, 3);
    assert.equal(snapshots.find((s) => s.platform === "xiaohongshu")!.accountName, "小红书创作号");
    assert.equal(snapshots.find((s) => s.platform === "douyin")!.viewsLast7d, 150);
    assert.equal(snapshots.find((s) => s.platform === "wechat-mp")!.accountName, "微信");
    assert.deepEqual(
      sessions.evaluateCalls.map((call) => call.platform),
      ["xiaohongshu", "douyin"],
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("platforms:sync falls back to adapter metrics without sessions", async () => {
  const deps = await makeDeps();
  deps.vault.setSecret("platform:douyin:cookie", "sid=abc");

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        user: { nickname: "抖音" },
        stats: { follower_count: 5 },
        metrics: { play_count_7d: 7 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    )) as typeof fetch;
  try {
    const result = await createIpcHandlers(deps)["platforms:sync"]({
      platforms: ["douyin"],
      requestId: "fallback",
    });
    assert.ok(result.ok);
    const snapshots = (result.data as { snapshots: AccountMetricSnapshot[] }).snapshots;
    assert.equal(snapshots[0]!.accountName, "抖音");
    assert.equal(snapshots[0]!.viewsLast7d, 7);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("createDesktopServices uses the page uploader for wechat-mp and falls back to session upload for xiaohongshu", async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "creatorhub-page-uploader-"));
  const assetPath = path.join(dir, "cover.png");
  await fsp.writeFile(assetPath, Buffer.from([1, 2, 3]));

  const evaluateCalls: Array<{ platform: PlatformId; url: string }> = [];
  const contexts = new Map<PlatformId, SessionContext>();
  contexts.set("xiaohongshu", {
    platform: "xiaohongshu",
    partition: "persist:mediadesk-xiaohongshu",
    cookieHeader: "sid=xhs",
    userAgent: "TestAgent/1.0",
    capturedAt: "2026-12-06T00:00:00.000Z",
  });
  const sessions = {
    status(platform: PlatformId): SessionStatusView {
      return {
        platform,
        partition: `persist:mediadesk-${platform}`,
        state: "authenticated",
        challenge: null,
        updatedAt: "2026-12-06T00:00:00.000Z",
      };
    },
    async getContext(platform: PlatformId): Promise<SessionContext> {
      const context = contexts.get(platform);
      if (!context) throw new Error(`missing context for ${platform}`);
      return context;
    },
    async evaluateInPage(
      platform: PlatformId,
      url: string,
      script: string,
    ): Promise<unknown> {
      evaluateCalls.push({ platform, url });
      if (script.includes("filetransfer")) {
        return { cdn_url: "https://mmbiz.qpic.cn/cover.png", content: "file-1" };
      }
      return SAMPLE_HTML;
    },
  } as unknown as SessionCaptureManager;

  const services = createDesktopServices({
    dataDir: dir,
    snapshotFilePath: path.join(dir, "snapshots.json"),
    vaultPassphrase: "test-passphrase",
    sessions,
  });
  try {
    assert.ok(services.mediaUploader);
    const wechat = await services.mediaUploader.upload({
      platform: "wechat-mp",
      src: assetPath,
      alt: "封面",
    });
    assert.equal(wechat.url, "https://mmbiz.qpic.cn/cover.png");
    assert.deepEqual(
      evaluateCalls.map((call) => call.platform),
      ["wechat-mp", "wechat-mp"],
    );

    // Without the session fallback this would throw MediaUploadUnavailableError
    // before ever reading the asset; getting MediaUploadAssetError proves the
    // createSessionMediaUploader fallback ran.
    await assert.rejects(
      services.mediaUploader.upload({
        platform: "xiaohongshu",
        src: "https://cdn.example.com/cover.png",
        alt: "封面",
      }),
      (error: unknown) => {
        assert.ok(error instanceof MediaUploadAssetError);
        assert.equal(error.platform, "xiaohongshu");
        return true;
      },
    );
    assert.deepEqual(
      evaluateCalls.map((call) => call.platform),
      ["wechat-mp", "wechat-mp"],
    );
  } finally {
    await services.runtime.close();
    services.storage.close();
  }
});
