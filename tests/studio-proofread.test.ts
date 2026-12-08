import assert from "node:assert/strict";
import test from "node:test";
import {
  ProofreadError,
  applyProofreadHunks,
  scanProofread,
} from "../packages/core/src/studio/proofread.ts";
import { ProofreadIgnoreStore } from "../packages/core/src/studio/proofread-store.ts";
import { MemoryStorageDriver } from "../packages/core/src/storage/storage-driver.ts";
import type {
  ProofreadApplyResponse,
  ProofreadIgnoreResponse,
  ProofreadScanResponse,
} from "../apps/desktop/src/shared/ipc-studio-proofread-types.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";

const DRAFT = "# 校对草稿\n\n在次强调，登陆公众号，帐号已就绪。";

function startOf(token: string): number {
  const index = DRAFT.indexOf(token);
  assert.notEqual(index, -1, `fixture is missing ${token}`);
  return index;
}

test("scanProofread finds 在/登陆/帐 with byte-exact spans and rule ids", () => {
  const report = scanProofread(DRAFT);

  assert.equal(report.total, 3);
  assert.equal(DRAFT, "# 校对草稿\n\n在次强调，登陆公众号，帐号已就绪。", "scan must not mutate");

  const zai = report.findings.find((finding) => finding.ruleId === "zai-ci");
  assert.ok(zai);
  assert.equal(zai.start, startOf("在次"));
  assert.equal(zai.end, zai.start + 1);
  assert.equal(zai.before, "在");
  assert.equal(zai.suggestion, "再");

  const login = report.findings.find((finding) => finding.ruleId === "denglu-login");
  assert.ok(login);
  assert.equal(login.start, startOf("登陆"));
  assert.equal(login.end, login.start + 2);
  assert.equal(login.before, "登陆");
  assert.equal(login.suggestion, "登录");

  const account = report.findings.find((finding) => finding.ruleId === "zhang-account");
  assert.ok(account);
  assert.equal(account.start, startOf("帐号"));
  assert.equal(account.end, account.start + 1);
  assert.equal(account.before, "帐");
  assert.equal(account.suggestion, "账");

  assert.deepEqual(report.byRule, {
    "zai-ci": 1,
    "denglu-login": 1,
    "zhang-account": 1,
  });
  assert.deepEqual(
    report.findings.map((finding) => finding.id),
    ["proof-1", "proof-2", "proof-3"],
  );
});

test("scanProofread skips protected spans and whitelisted terms", () => {
  const guarded = [
    "# 标题",
    "",
    "```js",
    "在次强调 登陆公众号 帐号",
    "```",
    "",
    "行内 `在次强调` 与 `登陆公众号`。",
    "链接 https://example.com/帐号 与 ![图](asset://pic-帐号.png)。",
    "[[在次]] 和 <span title=\"在次\">正文</span>。",
  ].join("\n");
  assert.equal(scanProofread(guarded).total, 0);

  const ignored = scanProofread(DRAFT, [{ ruleId: "zai-ci", term: "在" }]);
  assert.equal(ignored.total, 2);
  assert.equal(
    ignored.findings.some((finding) => finding.ruleId === "zai-ci"),
    false,
  );
});

test("applyProofreadHunks rewrites exactly the requested spans", () => {
  const zai = startOf("在次");
  const account = startOf("帐号");
  const next = applyProofreadHunks(DRAFT, [
    { start: account, end: account + 1, before: "帐", suggestion: "账" },
    { start: zai, end: zai + 1, before: "在", suggestion: "再" },
  ]);

  assert.equal(next, "# 校对草稿\n\n再次强调，登陆公众号，账号已就绪。");
  assert.equal(DRAFT, "# 校对草稿\n\n在次强调，登陆公众号，帐号已就绪。", "apply is pure");
});

test("applyProofreadHunks rejects stale, overlapping and out-of-range hunks", () => {
  const zai = startOf("在次");

  assert.throws(
    () => applyProofreadHunks(DRAFT, [
      { start: zai, end: zai + 1, before: "再", suggestion: "在" },
    ]),
    (error) => error instanceof ProofreadError && error.code === "PROOFREAD_STALE",
  );

  assert.throws(
    () => applyProofreadHunks(DRAFT, [
      { start: zai, end: zai + 2, before: "在次", suggestion: "再次" },
      { start: zai + 1, end: zai + 2, before: "次", suggestion: "次" },
    ]),
    (error) => error instanceof ProofreadError && error.code === "PROOFREAD_STALE",
  );

  assert.throws(
    () => applyProofreadHunks(DRAFT, [{ start: -1, end: 0, before: "", suggestion: "x" }]),
    (error) => error instanceof ProofreadError && error.code === "PROOFREAD_INVALID",
  );

  assert.throws(
    () => applyProofreadHunks(DRAFT, [
      { start: DRAFT.length - 1, end: DRAFT.length + 1, before: "。", suggestion: "!" },
    ]),
    (error) => error instanceof ProofreadError && error.code === "PROOFREAD_INVALID",
  );
});

test("ProofreadIgnoreStore persists whitelists per draft only", async () => {
  const store = new ProofreadIgnoreStore({ storage: new MemoryStorageDriver() });

  assert.deepEqual(await store.list("draft-a"), []);
  await store.set("draft-a", { ruleId: "zai-ci", term: "在" }, true);
  await store.set("draft-a", { ruleId: "zai-ci", term: "在" }, true);
  assert.deepEqual(await store.list("draft-a"), [{ ruleId: "zai-ci", term: "在" }]);
  assert.deepEqual(await store.list("draft-b"), []);

  await store.set("draft-b", { ruleId: "zhang-account", term: "帐" }, true);
  assert.deepEqual(await store.list("draft-b"), [{ ruleId: "zhang-account", term: "帐" }]);

  await store.set("draft-a", { ruleId: "zai-ci", term: "在" }, false);
  assert.deepEqual(await store.list("draft-a"), []);
  assert.deepEqual(await store.list("draft-b"), [{ ruleId: "zhang-account", term: "帐" }]);
});

test("studio:proofread-* scans, applies one hunk and ignores per draft without pushing", async () => {
  let scheduleCalls = 0;
  const harness = await makeStudioHarness({
    draftMarkdown: DRAFT,
    draftTitle: "校对草稿",
    scheduleStore: {
      markReadyForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
      markAttentionForDraft: async () => {
        scheduleCalls += 1;
        return {};
      },
    },
  });
  const pushesBefore = harness.pushes.length;

  const scan = expectOk<ProofreadScanResponse>(
    await harness.handlers["studio:proofread-scan"]({
      markdown: DRAFT,
      draftId: harness.draftId,
    }),
  );
  assert.equal(scan.total, 3);
  assert.deepEqual(scan.ignored, []);
  assert.equal(
    expectOk<ProofreadScanResponse>(
      await harness.handlers["studio:proofread-scan"]({ markdown: DRAFT }),
    ).total,
    3,
    "no draftId means no whitelist",
  );

  const zai = scan.findings.find((finding) => finding.ruleId === "zai-ci");
  assert.ok(zai);
  const applied = expectOk<ProofreadApplyResponse>(
    await harness.handlers["studio:proofread-apply"]({
      draftId: harness.draftId,
      markdown: DRAFT,
      hunks: [{ start: zai.start, end: zai.end, before: zai.before, suggestion: zai.suggestion }],
    }),
  );
  assert.equal(applied.applied, 1);
  assert.equal(applied.content, "# 校对草稿\n\n再次强调，登陆公众号，帐号已就绪。");
  assert.equal(applied.report.total, 2);
  assert.deepEqual(
    applied.report.findings.map((finding) => finding.ruleId),
    ["denglu-login", "zhang-account"],
  );
  assert.equal((await harness.runtime.getDraft(harness.draftId)).markdown, applied.content);

  const listed = expectOk<{ versions: { source: string }[] }>(
    await harness.handlers["studio:history-list"]({ draftId: harness.draftId }),
  );
  assert.equal(listed.versions.length, 1);
  assert.equal(listed.versions[0]!.source, "manual-save");

  assert.equal(
    expectError(
      await harness.handlers["studio:proofread-apply"]({
        draftId: harness.draftId,
        markdown: applied.content,
        hunks: [{ start: zai.start, end: zai.end, before: zai.before, suggestion: zai.suggestion }],
      }),
    ).code,
    "REQUEST_CONFLICT",
  );
  assert.equal(
    (await harness.runtime.getDraft(harness.draftId)).markdown,
    applied.content,
    "a stale apply must not save",
  );

  const ignored = expectOk<ProofreadIgnoreResponse>(
    await harness.handlers["studio:proofread-ignore"]({
      draftId: harness.draftId,
      ruleId: "denglu-login",
      term: "登陆",
      ignored: true,
    }),
  );
  assert.deepEqual(ignored.ignored, [{ ruleId: "denglu-login", term: "登陆" }]);

  const rescan = expectOk<ProofreadScanResponse>(
    await harness.handlers["studio:proofread-scan"]({
      markdown: DRAFT,
      draftId: harness.draftId,
    }),
  );
  assert.deepEqual(
    rescan.findings.map((finding) => finding.ruleId),
    ["zai-ci", "zhang-account"],
  );

  const second = await harness.runtime.importMcpDraft({
    serverId: "fixture",
    documentId: "page-2",
  });
  const otherScan = expectOk<ProofreadScanResponse>(
    await harness.handlers["studio:proofread-scan"]({
      markdown: DRAFT,
      draftId: second.id,
    }),
  );
  assert.equal(otherScan.total, 3, "the whitelist is per draft");

  assert.equal(
    expectError(await harness.handlers["studio:proofread-scan"](null)).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:proofread-apply"]({
        draftId: harness.draftId,
        markdown: DRAFT,
        hunks: [],
      }),
    ).code,
    "INVALID_PAYLOAD",
  );
  assert.equal(
    expectError(
      await harness.handlers["studio:proofread-ignore"]({
        draftId: harness.draftId,
        ruleId: "zai-ci",
        term: "在",
      }),
    ).code,
    "INVALID_PAYLOAD",
  );

  assert.equal(harness.pushes.length, pushesBefore, "proofreading must never push");
  assert.equal(scheduleCalls, 0, "proofreading must never touch the schedule store");
});
