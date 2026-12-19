import test from "node:test";
import assert from "node:assert/strict";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";
import { expectOk } from "./helpers/ipc-base-harness.ts";
import type { StudioPushBatchResponse, StudioPushResponse } from "../apps/desktop/src/shared/ipc-contract.ts";
import { createPageContextDraftTransport } from "../apps/desktop/src/main/page-drivers.ts";

test("opening an editor without a receipt never marks a draft pushed or reuses an old receipt", async () => {
  let accepted = false;
  const h = await makeStudioHarness({ draftTransport: {
    async pushToDraftBox() {
      return accepted ? { remoteDraftId: "confirmed" } : { url: "https://example.org/editor" };
    },
  } });
  const send = async () => expectOk<StudioPushResponse>(await h.handlers["studio:push-drafts"]({
    platform: "douyin", draftId: h.draftId,
  }));
  const before = await h.runtime.getDraft(h.draftId);
  assert.equal((await send()).status, "unknown");
  assert.deepEqual(await h.runtime.getDraft(h.draftId), before);
  accepted = true;
  assert.equal((await send()).remoteDraftId, "confirmed");
  accepted = false;
  const batch = expectOk<StudioPushBatchResponse>(await h.handlers["studio:push-drafts-batch"]({
    draftId: h.draftId, platforms: ["xiaohongshu"],
  }));
  assert.equal(batch.results[0].status, "unknown");
  assert.equal(batch.results[0].remoteDraftId, undefined);
  assert.equal((await h.runtime.getDraft(h.draftId)).platform, "douyin");
});

test("a pre-existing editor id without a save action cannot count as delivery", async () => {
  const transport = createPageContextDraftTransport({
    evaluateInPage: async () => ({ filledTitle: true, savedAsDraft: false, remoteDraftId: "stale" }),
  });
  for (const platform of ["xiaohongshu", "douyin"] as const) {
    await assert.rejects(transport.pushToDraftBox({ platform, draftId: "d", title: "t", markdown: "b" }));
  }
});
