import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import path from "node:path";

const mode = process.argv[2] ?? "";
const app = process.argv[3] ? path.resolve(process.argv[3]) : "";
if (mode === "formal") {
  const missing = ["MEDIADESK_MAC_SIGN_IDENTITY", "MEDIADESK_NOTARY_PROFILE"].filter(key => !process.env[key]);
  if (missing.length > 0) {
    process.stderr.write(`FORMAL_SIGNING_CREDENTIALS_REQUIRED missing=${missing.join(",")}; no signing or notarization attempted\n`);
    process.exit(2);
  }
  process.stderr.write("FORMAL_SIGNING_EXECUTION_NOT_IMPLEMENTED; no signing or notarization attempted\n");
  process.exit(2);
}
if (mode !== "local-adhoc" || !app.endsWith(".app")) {
  process.stderr.write("usage: sign-macos-artifact.mjs local-adhoc <absolute-or-relative.app> [report.json]\n");
  process.exit(64);
}
if (process.platform !== "darwin") {
  process.stderr.write("LOCAL_ADHOC_REQUIRES_MACOS\n");
  process.exit(65);
}
const sign = spawnSync("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", "--timestamp=none", app], { encoding: "utf8" });
if (sign.status !== 0) {
  process.stderr.write(`LOCAL_ADHOC_SIGN_FAILED ${(sign.stderr ?? "").slice(0, 400)}\n`);
  process.exit(1);
}
const verify = spawnSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=2", app], { encoding: "utf8" });
assert.equal(typeof verify.status, "number");
if (verify.status !== 0) {
  process.stderr.write("LOCAL_ADHOC_VERIFY_FAILED\n");
  process.exit(1);
}
const report = {
  schema: "mediadesk-macos-signing-report/v1", mode: "local-adhoc", acceptance: "local_artifact",
  publishable: false, developerId: false, notarized: false, verification: "codesign --verify --deep --strict",
  note: "仅本机临时使用；不是 Developer ID 可分发签名或 Apple 公证。",
};
const text = `${JSON.stringify(report, null, 2)}\n`;
if (process.argv[4]) await writeFile(process.argv[4], text, { encoding: "utf8", mode: 0o600 });
process.stdout.write(text);
