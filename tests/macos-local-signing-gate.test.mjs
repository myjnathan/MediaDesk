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

test("即使提供正式凭据占位，尚未实现的正式签名执行仍明确拒绝而不调用工具", () => {
  const result = spawnSync(process.execPath, [script, "formal", "/nonexistent/MediaDesk.app"], {
    encoding: "utf8",
    env: { ...process.env, MEDIADESK_MAC_SIGN_IDENTITY: "fixture-identity", MEDIADESK_NOTARY_PROFILE: "fixture-profile" },
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /FORMAL_SIGNING_EXECUTION_NOT_IMPLEMENTED/);
  assert.match(result.stderr, /no signing or notarization attempted/);
  assert.equal(/Developer ID Application:/.test(result.stdout + result.stderr), false);
});

test("签名脚本对未知模式或非app目标在调用codesign前返回用法错误", () => {
  for (const args of [["unknown-mode", "/nonexistent/MediaDesk.app"], ["local-adhoc", "/nonexistent/not-an-app"]]) {
    const result = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
    assert.equal(result.status, 64);
    assert.match(result.stderr, /^usage: sign-macos-artifact\.mjs local-adhoc/);
    assert.doesNotMatch(result.stderr, /LOCAL_ADHOC_SIGN_FAILED/);
  }
});
