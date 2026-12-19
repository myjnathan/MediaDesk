import assert from "node:assert/strict";
import test from "node:test";
import { makeStudioHarness, PNG_DATA_URL } from "./helpers/ipc-studio-harness.ts";
import { expectError, expectOk } from "./helpers/ipc-base-harness.ts";

test("preview and export embed the same library image and reject a missing second photo before any write", async () => {
  const captures: string[] = [];
  let choices = 0;
  let writes = 0;
  const harness = await makeStudioHarness({
    withMediaLibrary: true,
    captureCardHtml: async (html) => { captures.push(html); return PNG_DATA_URL; },
    chooseDirectory: async () => { choices++; return "/mock-output"; },
    writeFile: async () => { writes++; },
  });
  const asset = await harness.mediaLibrary.importImage({
    bytes: Buffer.from(PNG_DATA_URL.split(",")[1]!, "base64"), fileName: "photo.png",
  });
  const input = { title: "活动", theme: "apple", scale: 1, format: "zip",
    markdown: `## 出发\n\n![北门](${asset.ref})\n图一｜集合处` };
  const preview = harness.handlers["studio:render-card"];
  const deliver = harness.handlers["studio:export-cards"];
  const missing = { ...input, markdown: input.markdown + "\n\n![缺图](file:///private/not-approved.png)" };
  for (const run of [preview, deliver]) {
    const error = expectError(await run(missing));
    assert.match(error.message, /2.*素材库/);
    assert.doesNotMatch(error.message, /private|not-approved/);
  }
  assert.deepEqual([choices, writes, captures.length], [0, 0, 0]);
  expectOk(await preview(input));
  const pages = captures.splice(0);
  assert.ok(pages.some(html => html.includes(PNG_DATA_URL) && html.includes("集合处")));
  assert.ok(!pages.join("").includes(asset.ref));
  expectOk(await deliver(input));
  assert.deepEqual(captures, pages);
  assert.deepEqual([choices, writes], [1, 1]);
});
