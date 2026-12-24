import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

const script = new URL("../scripts/sign-macos-artifact.mjs", import.meta.url).pathname;
test("正式macOS签名缺凭据时不执行签名或公证并明确失败", () => {
  const env = { ...process.env };
  delete env.MEDIADESK_MAC_SIGN_IDENTITY;
  delete env.MEDIADESK_NOTARY_PROFILE;
  const result = spawnSync(process.execPath, [script, "formal", "/nonexistent/MediaDesk.app"], { encoding: "utf8", env });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /FORMAL_SIGNING_CREDENTIALS_REQUIRED/);
  assert.match(result.stderr, /no signing or notarization attempted/);
});
