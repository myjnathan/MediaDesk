import { readFile } from "node:fs/promises";
import { summarizeQualityRun } from "../apps/desktop/src/main/dsh-quality-eval.ts";

const file = process.argv[2];
if (!file || process.argv.length !== 3) {
  process.stderr.write("用法：node scripts/dsh-quality-report.mjs <observations.json>\n");
  process.exit(2);
}
let observations;
try {
  observations = JSON.parse(await readFile(file, "utf8"));
  if (!Array.isArray(observations)) throw new Error("observations must be a JSON array");
} catch (error) {
  process.stderr.write(`观察文件无效：${error instanceof Error ? error.message : "failed to read JSON"}\n`);
  process.exit(2);
}
const result = summarizeQualityRun(observations);
process.stdout.write(`${JSON.stringify({ schema: "mediadesk-dsh-quality-report/v1", ok: result.ok, issues: result.issues, summary: result.summary }, null, 2)}\n`);
process.exitCode = result.ok ? 0 : 1;
