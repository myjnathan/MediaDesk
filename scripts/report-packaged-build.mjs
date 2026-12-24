import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const app = path.resolve(process.argv[2] ?? "release/mac-arm64/MediaDesk.app");
const output = process.argv[3];
const resources = path.join(app, "Contents/Resources");
const sha256 = async file => createHash("sha256").update(await readFile(file)).digest("hex");
const plist = (file, key) => execFileSync("/usr/libexec/PlistBuddy", ["-c", `Print :${key}`, file], { encoding: "utf8" }).trim();
const appVersion = plist(path.join(app, "Contents/Info.plist"), "CFBundleShortVersionString");
const sourcePackage = JSON.parse(await readFile("package.json", "utf8"));
assert.equal(appVersion, sourcePackage.version, "packaged app version must match checked-in package version");
const electronVersion = plist(path.join(app, "Contents/Frameworks/Electron Framework.framework/Resources/Info.plist"), "CFBundleVersion");
const frameworkBinary = path.join(app, "Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework");
const architecture = /(arm64|x86_64)/.exec(execFileSync("/usr/bin/file", ["-b", frameworkBinary], { encoding: "utf8" }))?.[1] ?? "unknown";
const runtimeRoot = path.join(resources, "dsh/runtime");
const runtime = JSON.parse(await readFile(path.join(runtimeRoot, "manifest.json"), "utf8"));
const asarPath = path.join(resources, "app.asar");
const extension = path.join(resources, "dsh/web-extension/lib/client.js");
const signing = spawnSync("/usr/bin/codesign", ["-dv", "--verbose=2", app], { encoding: "utf8" });
const signatureText = `${signing.stdout ?? ""}${signing.stderr ?? ""}`;
assert.equal(signing.error, undefined, "codesign inspection must be available");
const signatureType = /Signature=adhoc/.test(signatureText)
  ? (/linker-signed/.test(signatureText) ? "ad-hoc-linker-signed" : "ad-hoc")
  : /Authority=Developer ID Application/.test(signatureText) ? "developer-id" : /Authority=/.test(signatureText) ? "other-authority" : "unsigned";
assert.equal(signatureType === "developer-id", /Authority=Developer ID Application/.test(signatureText));
const report = {
  schema: "mediadesk-packaged-build-manifest/v1",
  acceptance: "local_artifact",
  publishable: false,
  application: { name: "MediaDesk", version: appVersion },
  platform: process.platform, architecture,
  electron: { version: electronVersion },
  node: { version: runtime.nodeVersion },
  dsh: { package: runtime.package, version: runtime.version, runtimePlatform: runtime.platform, runtimeArch: runtime.arch },
  artifacts: {
    appAsar: { bytes: (await readFile(asarPath)).byteLength, sha256: await sha256(asarPath) },
    runtimeManifestSha256: await sha256(path.join(runtimeRoot, "manifest.json")),
    webExtensionClientSha256: await sha256(extension),
  },
  signature: {
    type: signatureType, developerId: signatureType === "developer-id",
    notarization: "not-verified", publishable: false,
    note: signatureType.startsWith("ad-hoc") ? "仅本机 ad-hoc／链接器签名，不是 Developer ID 可分发公证版" : "需独立签名与公证验收",
  },
};
const text = `${JSON.stringify(report, null, 2)}\n`;
if (output) await writeFile(output, text, { encoding: "utf8", mode: 0o600 });
process.stdout.write(text);
