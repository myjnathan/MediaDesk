import { _electron as electron } from "playwright-core";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = process.argv[2];
if (!output || process.argv.length !== 3) {
  process.stderr.write("用法：node scripts/run-spike-dsh-webview.mjs <脱敏报告输出路径>\n");
  process.exitCode = 2;
} else {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const key of Object.keys(env)) if (key.startsWith("DSH_")) delete env[key];
  let application;
  let timeout;
  try {
    application = await electron.launch({
      args: [path.join(root, "scripts/spike-dsh-webview.cjs"), "--output", path.resolve(output)],
      env, timeout: 15_000,
    });
    const child = application.process();
    const exited = new Promise(resolve => child.once("exit", () => resolve(true)));
    const timedOut = await Promise.race([
      exited.then(() => false),
      new Promise(resolve => { timeout = setTimeout(() => resolve(true), 45_000); }),
    ]);
    if (timedOut) {
      await application.close().catch(() => undefined);
      throw Object.assign(new Error(), { code: "SPIKE_WALL_TIMEOUT" });
    }
    clearTimeout(timeout);
    const report = JSON.parse(await readFile(output, "utf8"));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    process.exitCode = report.ok === true ? 0 : 1;
  } catch (error) {
    if (application) await application.close().catch(() => undefined);
    if (timeout) clearTimeout(timeout);
    process.stderr.write(`C1 探针失败：${typeof error?.code === "string" ? error.code : "REPORT_UNAVAILABLE"}\n`);
    process.exitCode = 1;
  }
}
