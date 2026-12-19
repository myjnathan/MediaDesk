import assert from "node:assert/strict";
import test from "node:test";
import { DraftDelivery } from "../packages/core/src/studio/draft-delivery.ts";
import type { DraftPushInput } from "../packages/core/src/studio/draft-first.ts";
import { makeStudioHarness } from "./helpers/ipc-studio-harness.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";
import type { StudioPushBatchResponse } from "../apps/desktop/src/shared/ipc-contract.ts";

test("overlapping single and batch actions never create a second draft", async () => {
  const h = await makeStudioHarness({ sleep: async () => {} });
  const input = { draftId: h.draftId, platforms: ["wechat-mp", "douyin"] };
  const batch = h.handlers["studio:push-drafts-batch"];
  const first = batch(input);
  const repeated = batch({ ...input, platforms: ["douyin", "wechat-mp"] });
  const single = h.handlers["studio:push-drafts"]({ draftId: h.draftId, platform: "douyin" });
  const [a, b, c] = await Promise.all([first, repeated, single]);
  assert.equal(h.pushes.length, 2);
  assert.equal(expectOk<StudioPushBatchResponse>(a).results.length, 2);
  assert.equal(expectError(b).code, "REQUEST_CONFLICT");
  assert.equal(expectError(c).code, "REQUEST_CONFLICT");
});

test("timeouts are not confirmed failures; preparation errors retain the platform slot", async () => {
  const h = await makeStudioHarness({ sleep: async () => {}, transportErrorFor: { douyin: new Error("timeout") } });
  await h.runtime.variantStore!.save({ draftId: h.draftId, platform: "xiaohongshu",
    title: "长".repeat(50), body: "", inheritBody: true });
  const result = expectOk<StudioPushBatchResponse>(await h.handlers["studio:push-drafts-batch"]({
    draftId: h.draftId, platforms: ["douyin", "xiaohongshu", "wechat-mp"],
  }));
  assert.deepEqual(result.results.map(item => item?.status), ["unknown", "guardrail_blocked", "pushed"]);
  assert.deepEqual(h.pushes.map(item => item.platform), ["wechat-mp"]);
});

test("two simulated accounts reuse receipts after restart and retry only a verified missing draft", async () => {
  const sent: DraftPushInput[] = [];
  let delivery: DraftDelivery;
  let offline = true;
  const h = await makeStudioHarness({
    sleep: async () => {},
    draftTransport: {
      async pushToDraftBox(input) {
        const receipt = await delivery.send({ ...input, accountId: "test-" + input.platform }, async () => {
          sent.push(input);
          if (input.platform === "douyin" && offline) throw new Error("network timeout");
          return { remoteDraftId: "draft-" + input.platform };
        });
        if (receipt.status !== "pushed") throw new Error("no confirmed receipt");
        return { remoteDraftId: receipt.remoteDraftId };
      },
    },
  });
  const batch = async () => expectOk<StudioPushBatchResponse>(await h.handlers["studio:push-drafts-batch"]({
    draftId: h.draftId, platforms: ["wechat-mp", "douyin"],
  })).results.map(item => item.status);
  delivery = new DraftDelivery(h.storage);
  assert.deepEqual(await batch(), ["pushed", "unknown"]);
  delivery = new DraftDelivery(h.storage);
  assert.deepEqual(await batch(), ["pushed", "unknown"]);
  assert.equal(sent.length, 2);
  offline = false;
  await delivery.reconcile({ ...sent[1]!, accountId: "test-douyin" }, async () => ({ status: "not_sent" }));
  assert.deepEqual(await batch(), ["pushed", "pushed"]);
  assert.deepEqual(sent.map(item => item.platform), ["wechat-mp", "douyin", "douyin"]);
});
