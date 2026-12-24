import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? "node_modules/electron");
const installed = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")).version;
const distVersion = readFileSync(path.join(root, "dist/version"), "utf8").trim();
if (!installed || installed !== distVersion) {
  process.stderr.write(`ELECTRON_DIST_VERSION_MISMATCH installed=${installed ?? "missing"} dist=${distVersion || "missing"}\n`);
  process.exit(1);
}
const executable = process.platform === "darwin"
  ? "dist/Electron.app/Contents/MacOS/Electron"
  : process.platform === "win32" ? "dist/electron.exe" : "dist/electron";
if (!existsSync(path.join(root, executable))) {
  process.stderr.write(`ELECTRON_DIST_EXECUTABLE_MISSING ${executable}\n`);
  process.exit(1);
}
if (process.platform === "darwin") {
  const plist = path.join(root, "dist/Electron.app/Contents/Frameworks/Electron Framework.framework/Resources/Info.plist");
  if (!existsSync(plist)) {
    process.stderr.write("ELECTRON_DIST_FRAMEWORK_MISSING\n");
    process.exit(1);
  }
  const framework = execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleVersion", plist], { encoding: "utf8" }).trim();
  if (framework !== installed) {
    process.stderr.write(`ELECTRON_DIST_FRAMEWORK_MISMATCH installed=${installed} framework=${framework}\n`);
    process.exit(1);
  }
}
process.stdout.write(`Electron 本地分发校验通过：${installed}\n`);
