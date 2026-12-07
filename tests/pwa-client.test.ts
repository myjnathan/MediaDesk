import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPairingRequest,
  normalizePairingBaseUrl,
  parsePairingUri,
} from "../apps/pwa/src/pairing.ts";
import {
  isQuietTime,
  notifyBriefing,
  parseClock,
} from "../apps/pwa/src/notifications.ts";
import {
  MediaDeskRuntime,
} from "../packages/core/src/facade/media-desk-runtime.ts";
import { DraftRewriteError } from "../packages/core/src/facade/remote-rewrite.ts";

const TOKEN = "pwa-shell-pair-token-sentinel-42d91c";

test("parsePairingUri accepts the mediadesk_pair deep link and rejects mutations", () => {
  const card = `mediadesk://pair?v=1&base=${encodeURIComponent("http://192.168.1.20:4780")}&token=${TOKEN}`;
  assert.deepEqual(parsePairingUri(card), {
    baseUrl: "http://192.168.1.20:4780",
    token: TOKEN,
  });

  assert.equal(parsePairingUri(`mediadesk://other?v=1&base=http://a.test&token=${TOKEN}`), null);
  assert.equal(parsePairingUri(`https://pair?v=1&base=http://a.test&token=${TOKEN}`), null);
  assert.equal(parsePairingUri(`mediadesk://pair?v=2&base=http://a.test&token=${TOKEN}`), null);
  assert.equal(parsePairingUri(`mediadesk://pair?v=1&base=http://a.test&token=short`), null);
  assert.equal(
    parsePairingUri(`mediadesk://pair?v=1&base=${encodeURIComponent("ftp://a.test")}&token=${TOKEN}`),
    null,
  );
  assert.equal(parsePairingUri(""), null);
  assert.equal(parsePairingUri("not a uri"), null);
});

test("buildPairingRequest prefers a scanned card and falls back to the page origin", () => {
  const uri = `mediadesk://pair?v=1&base=${encodeURIComponent("http://192.168.1.20:4780")}&token=${TOKEN}`;
  assert.deepEqual(
    buildPairingRequest({ uri, token: "", code: "123456", pageOrigin: "http://other.test" }),
    { baseUrl: "http://192.168.1.20:4780", token: TOKEN, code: "123456" },
  );
  assert.deepEqual(
    buildPairingRequest({ uri: "", token: TOKEN, code: " 654321 ", pageOrigin: "http://127.0.0.1:4780/" }),
    { baseUrl: "http://127.0.0.1:4780", token: TOKEN, code: "654321" },
  );

  assert.equal(
    buildPairingRequest({ uri: "", token: TOKEN, code: "12345", pageOrigin: "http://a.test" }),
    null,
  );
  assert.equal(
    buildPairingRequest({ uri: "", token: "too-short", code: "123456", pageOrigin: "http://a.test" }),
    null,
  );
  assert.equal(
    buildPairingRequest({ uri: "", token: TOKEN, code: "123456", pageOrigin: "file:///tmp/x" }),
    null,
  );
});

test("normalizePairingBaseUrl keeps origin only and refuses credentials", () => {
  assert.equal(normalizePairingBaseUrl("  http://127.0.0.1:4780/path?x=1  "), "http://127.0.0.1:4780");
  assert.equal(normalizePairingBaseUrl("https://media.example.test/"), "https://media.example.test");
  assert.equal(normalizePairingBaseUrl("http://user:pass@a.test"), null);
  assert.equal(normalizePairingBaseUrl("javascript:alert(1)"), null);
  assert.equal(normalizePairingBaseUrl(""), null);
});

test("parseClock and isQuietTime handle wrap-around, boundaries and malformed windows", () => {
  assert.equal(parseClock("08:30"), 510);
  assert.equal(parseClock("8:30"), 510);
  assert.equal(parseClock("24:00"), null);
  assert.equal(parseClock("12:60"), null);
  assert.equal(parseClock("noon"), null);

  const at = (hours: number, minutes = 0): Date =>
    new Date(2026, 11, 7, hours, minutes, 0, 0);
  const overnight = { enabled: true, quietStart: "22:00", quietEnd: "08:00" };

  assert.equal(isQuietTime(at(23), overnight), true);
  assert.equal(isQuietTime(at(2), overnight), true);
  assert.equal(isQuietTime(at(7, 59), overnight), true);
  assert.equal(isQuietTime(at(8), overnight), false);
  assert.equal(isQuietTime(at(15), overnight), false);

  const daytime = { enabled: true, quietStart: "09:00", quietEnd: "17:00" };
  assert.equal(isQuietTime(at(9), daytime), true);
  assert.equal(isQuietTime(at(16, 59), daytime), true);
  assert.equal(isQuietTime(at(17), daytime), false);

  assert.equal(isQuietTime(at(23), { ...overnight, enabled: false }), false);
  assert.equal(
    isQuietTime(at(12), { enabled: true, quietStart: "10:00", quietEnd: "10:00" }),
    true,
  );
  assert.equal(
    isQuietTime(at(12), { enabled: true, quietStart: "bad", quietEnd: "08:00" }),
    true,
  );
});

interface FakeNotificationCall {
  title: string;
  options?: { body?: string; tag?: string };
}

async function withFakeNotification<T>(
  permission: string,
  run: (calls: FakeNotificationCall[]) => Promise<T>,
): Promise<T> {
  const calls: FakeNotificationCall[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "Notification");
  class FakeNotification {
    static permission = permission;
    static async requestPermission(): Promise<string> {
      return permission;
    }
    constructor(title: string, options?: { body?: string; tag?: string }) {
      calls.push({ title, options });
    }
  }
  Object.defineProperty(globalThis, "Notification", {
    configurable: true,
    writable: true,
    value: FakeNotification,
  });
  try {
    return await run(calls);
  } finally {
    if (original) Object.defineProperty(globalThis, "Notification", original);
    else Reflect.deleteProperty(globalThis, "Notification");
  }
}

const ANYTIME = { enabled: false, quietStart: "22:00", quietEnd: "08:00" };

test("notifyBriefing stays silent during quiet hours before touching the API", async () => {
  const outcome = await notifyBriefing(
    "今日简报",
    { enabled: true, quietStart: "22:00", quietEnd: "08:00" },
    new Date(2026, 11, 7, 23, 15),
  );
  assert.equal(outcome, "suppressed_quiet");
});

test("notifyBriefing sends only with permission and reports denied", async () => {
  await withFakeNotification("granted", async (calls) => {
    const outcome = await notifyBriefing("摘要".repeat(100), ANYTIME, new Date(2026, 11, 7, 12));
    assert.equal(outcome, "sent");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.title, "MediaDesk 今日简报");
    assert.equal(calls[0]!.options?.tag, "mediadesk-briefing");
    assert.ok((calls[0]!.options?.body?.length ?? 0) <= 140);
  });

  await withFakeNotification("default", async (calls) => {
    assert.equal(await notifyBriefing("摘要", ANYTIME), "permission_required");
    assert.equal(calls.length, 0);
  });

  await withFakeNotification("denied", async (calls) => {
    assert.equal(await notifyBriefing("摘要", ANYTIME), "denied");
    assert.equal(calls.length, 0);
  });
});

test("runtime.rewriteDraft saves the completion and reports the previous markdown", async () => {
  const runtime = new MediaDeskRuntime({
    now: () => new Date("2026-12-07T08:00:00.000Z"),
    rewriteDraft: async (draft, instruction) => `${draft.markdown}\n\n## ${instruction}`,
  });
  const draft = await runtime.createDraft({ title: "稿", markdown: "# 原稿" });

  const rewritten = await runtime.rewriteDraft(draft.id, "  更口语化  ");
  assert.equal(rewritten.previousMarkdown, "# 原稿");
  assert.equal(rewritten.item.markdown, "# 原稿\n\n## 更口语化");
  assert.equal((await runtime.getDraft(draft.id)).markdown, "# 原稿\n\n## 更口语化");
});

test("runtime.rewriteDraft maps instruction, config, engine and draft errors to codes", async () => {
  const unconfigured = new MediaDeskRuntime();
  const draft = await unconfigured.createDraft({ title: "稿", markdown: "# 原稿" });

  const codeOf = async (run: Promise<unknown>, expected: string): Promise<void> => {
    await assert.rejects(run, (error: unknown) => {
      assert.ok(error instanceof DraftRewriteError);
      assert.equal(error.code, expected);
      return true;
    });
  };

  await codeOf(unconfigured.rewriteDraft(draft.id, "   "), "invalid_instruction");
  await codeOf(unconfigured.rewriteDraft(draft.id, "x".repeat(4001)), "invalid_instruction");
  await codeOf(unconfigured.rewriteDraft(draft.id, "改写"), "rewrite_not_configured");

  const failed = new MediaDeskRuntime({
    rewriteDraft: async () => {
      throw new Error("engine exploded");
    },
  });
  const failedDraft = await failed.createDraft({ markdown: "# 原稿" });
  await codeOf(failed.rewriteDraft(failedDraft.id, "改写"), "rewrite_failed");
  assert.equal((await failed.getDraft(failedDraft.id)).markdown, "# 原稿");

  const empty = new MediaDeskRuntime({ rewriteDraft: async () => "   " });
  const emptyDraft = await empty.createDraft({ markdown: "# 原稿" });
  await codeOf(empty.rewriteDraft(emptyDraft.id, "改写"), "rewrite_failed");

  const configured = new MediaDeskRuntime({ rewriteDraft: async () => "# 新稿" });
  await assert.rejects(configured.rewriteDraft("draft_missing", "改写"), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match((error as { code?: string }).code ?? "", /draft_not_found/);
    return true;
  });
});
